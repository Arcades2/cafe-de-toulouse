#!/usr/bin/env bash
# What GitHub Actions runs to deploy: it asks the server, over SSH, for one of
# the actions of deploy/server/remote.sh. Never prints the server's address,
# which is all that ssh's own errors are about.
#
#   github.sh deploy                deploys the pushed commit, if still the last
#                                   of its branch; writes the output `deployed`
#   github.sh redeploy              deploys $COMMIT, an old commit of main
#   github.sh remove-preproduction  removes pre-production, if the pushed commit
#                                   is the merge of a release
#
# Reads DEPLOY_HOST, DEPLOY_HOST_KEY and DEPLOY_SSH_KEY; the last action also
# reads GITHUB_TOKEN. The other variables are the runner's own.
#
# Exit codes: 0 done, or nothing to do; else the server's: 2 refused, 1 failed.
set -euo pipefail
export LC_ALL=C

work=""
connection=""

main() {
  case "$#:${1-}" in
    1:deploy) deploy_pushed_commit ;;
    1:redeploy) redeploy ;;
    1:remove-preproduction) remove_preproduction ;;
    *) fail "usage: github.sh deploy|redeploy|remove-preproduction" ;;
  esac
}

# Deploys wait for each other, but CI does not finish in the order of the pushes.
# Whatever was deployed was pushed before: the last commit of its branch cannot
# be older than what runs.
deploy_pushed_commit() {
  local environment last branch=${GITHUB_REF#refs/heads/}
  case $GITHUB_REF in
    refs/heads/main) environment=production ;;
    refs/heads/release/*) environment=preproduction ;;
    *) fail "only main and release/* are deployed" ;;
  esac
  last=$(git ls-remote "$GITHUB_SERVER_URL/$GITHUB_REPOSITORY" "$GITHUB_REF") ||
    fail "could not read the last commit of $branch"
  last=$(awk -v ref="$GITHUB_REF" '$2 == ref { print $1 }' <<<"$last")
  if [ -z "$last" ]; then
    echo "::warning title=Not deployed::$branch no longer exists."
    return
  fi
  if [ "$last" != "$GITHUB_SHA" ]; then
    echo "::warning title=Not deployed::$GITHUB_SHA is no longer the last commit of $branch. $last is deployed instead once its own CI succeeds, and nothing is if it fails. Pre-production is not removed if this commit was the merge of a release."
    return
  fi
  ask "deploy $environment $GITHUB_SHA"
  echo "deployed=true" >>"$GITHUB_OUTPUT"
}

redeploy() {
  [[ "${COMMIT-}" =~ ^[0-9a-f]{40}$ ]] ||
    fail "the commit must be its full SHA, 40 characters"
  ask "deploy production $COMMIT"
}

remove_preproduction() {
  local pulls is_release
  pulls=$(curl --fail --silent --show-error --retry 3 --max-time 30 --header @- \
    "$GITHUB_API_URL/repos/$GITHUB_REPOSITORY/commits/$GITHUB_SHA/pulls" \
    <<<"Authorization: Bearer $GITHUB_TOKEN") ||
    fail "could not tell whether this commit is the merge of a release: pre-production was not removed"
  # A fork can have a branch of any name.
  is_release=$(jq --arg commit "$GITHUB_SHA" --arg repository "$GITHUB_REPOSITORY" '
    any(.[]; .merged_at != null
      and .merge_commit_sha == $commit
      and .base.ref == "main"
      and .head.repo.full_name == $repository
      and (.head.ref | startswith("release/")))' <<<"$pulls") ||
    fail "GitHub's answer about this commit makes no sense: pre-production was not removed"
  if [ "$is_release" != true ]; then
    echo "This commit is not the merge of a release: pre-production stays as it is."
    return
  fi
  ask "remove preproduction"
}

# Runs one action on the server, whose output is safe to show: remote.sh sends
# all of it to stdout. What comes on stderr is not: ssh and sudo name the server.
ask() {
  local status=0
  check_settings
  trap clean_up EXIT
  trap 'exit 130' INT
  trap 'exit 143' HUP TERM
  umask 077
  work=$(mktemp --directory "${RUNNER_TEMP:-/tmp}/deploy.XXXXXX")
  printf '%s\n' "${DEPLOY_SSH_KEY//$'\r'/}" >"$work/key"
  printf 'server %s\n' "$host_key" >"$work/known_hosts"

  # In the background, so that a signal is handled at once.
  ssh -F /dev/null -E "$work/ssh.log" -T -l deploy -i "$work/key" \
    -o BatchMode=yes \
    -o IdentitiesOnly=yes \
    -o IdentityAgent=none \
    -o PreferredAuthentications=publickey \
    -o StrictHostKeyChecking=yes \
    -o HostKeyAlias=server \
    -o HostKeyAlgorithms=ssh-ed25519 \
    -o UserKnownHostsFile="$work/known_hosts" \
    -o GlobalKnownHostsFile=/dev/null \
    -o UpdateHostKeys=no \
    -o ConnectTimeout=20 \
    -o ServerAliveInterval=30 \
    -o ServerAliveCountMax=4 \
    -o LogLevel=ERROR \
    "$DEPLOY_HOST" "$1" </dev/null 2>"$work/errors" &
  connection=$!
  wait "$connection" || status=$?
  connection=""

  case $status in
    0) ;;
    2) fail "the server refused: $(refusal)" 2 ;;
    255) fail "$(connection_error)" ;;
    *) fail "the server could not do it: $(failure)" ;;
  esac
}

check_settings() {
  local name
  for name in DEPLOY_HOST DEPLOY_HOST_KEY DEPLOY_SSH_KEY; do
    [ -n "${!name-}" ] ||
      fail "the secret $name of the Environment is missing (docs/deployment.md)"
  done
  [[ "$DEPLOY_HOST" =~ ^[A-Za-z0-9][A-Za-z0-9.:-]*$ ]] ||
    fail "the secret DEPLOY_HOST must be an address or a host name alone"
  # The comment at the end of the server's file is its host name: left out.
  [[ "$DEPLOY_HOST_KEY" =~ ^(ssh-ed25519 [A-Za-z0-9+/]+=*)([[:space:]].*)?$ ]] ||
    fail "the secret DEPLOY_HOST_KEY must be the content of the server's ssh_host_ed25519_key.pub"
  host_key=${BASH_REMATCH[1]}
}

refusal() {
  if grep --quiet --line-regexp --fixed-strings "Refused: unknown action." "$work/errors"; then
    echo "its remote.sh does not know this action. Run deploy/setup.sh on it again."
  else
    echo "nothing was changed, the reason is above."
  fi
}

failure() {
  if [ -s "$work/errors" ]; then
    echo "an error came that may name it, so it is not shown. On the server: journalctl."
  else
    echo "the step and the state of the app are above."
  fi
}

# Says what ssh's errors mean without quoting them.
connection_error() {
  if logged "Host key verification failed"; then
    echo "the server's identity is not the one in DEPLOY_HOST_KEY. Nothing was sent. If the server was not rebuilt, someone may be in between."
  elif logged "Permission denied"; then
    echo "the server refused the key, or DEPLOY_SSH_KEY is not a whole private key. Nothing was asked."
  elif logged "Could not resolve hostname" || logged "connect to host" || logged "during banner exchange"; then
    echo "the server cannot be reached. Nothing was asked."
  else
    echo "the connection was lost. What was asked may still run to its end on the server: journalctl -t cafe-remote."
  fi
}

logged() {
  grep --quiet --fixed-strings "$1" "$work/ssh.log"
}

fail() {
  echo "::error title=Deploy::$1"
  exit "${2-1}"
}

clean_up() {
  [ -z "$connection" ] || kill "$connection" 2>/dev/null || true
  [ -z "$work" ] || rm -rf "$work"
}

main "$@"
exit
