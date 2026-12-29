#!/usr/bin/env bash
# All that `deploy`, GitHub Actions' user on the server, can run: sshd starts
# this command, as root through sudo, whatever the client asked for. What it
# asked for is the one argument, only ever compared to the actions below.
#
# Exit codes: those of deploy.sh; 2 as well for anything but an action.
set -euo pipefail
export LC_ALL=C

scripts=$(dirname "$(readlink --canonicalize "$0")")

main() {
  local request=${1-}
  # One branch per action, its pattern spelling out every argument it takes.
  if [[ "$request" =~ ^deploy\ (production|preproduction)\ ([0-9a-f]{40})$ ]]; then
    run "$scripts/deploy.sh" "${BASH_REMATCH[1]}" "${BASH_REMATCH[2]}"
  elif [[ "$request" =~ ^remove\ preproduction$ ]]; then
    run "$scripts/deploy.sh" remove preproduction
  else
    echo "Refused: unknown action." >&2
    exit 2
  fi
}

# Runs to its end even if the client leaves: the command writes to a file, which
# the client follows, and the journal gets a copy once it ends.
run() {
  local log command status=0
  trap '' HUP
  log=$(mktemp)
  setsid "$@" >"$log" 2>&1 </dev/null &
  command=$!
  tail --lines=+1 --follow --pid="$command" "$log" || true
  wait "$command" || status=$?
  logger --tag cafe-remote --file "$log" || true
  rm "$log"
  exit "$status"
}

main "$@"
exit
