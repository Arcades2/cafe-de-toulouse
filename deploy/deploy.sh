#!/usr/bin/env bash
# Deploys a commit: `deploy.sh production <full commit SHA>`.
#
# Runs as root on the server, on its installed copy: deploying a commit never
# replaces this script, only the Compose files, which come from the commit.
# What it does, and the files it keeps: docs/conventions/deploy.md.
#
# Exit codes: 0 deployed, 2 refused (nothing was done), 1 failed.
set -euo pipefail
umask 077

root=${CAFE_ROOT:-/srv/cafe}
name=${CAFE_NAME:-cafe}
image=${CAFE_IMAGE:-ghcr.io/arcades2/cafe-de-toulouse}
repository=${CAFE_REPOSITORY:-https://github.com/Arcades2/cafe-de-toulouse.git}
health_timeout=${CAFE_HEALTH_TIMEOUT:-60}

kept_images=3
kept_dumps=5
pending_exit_code=20 # scripts/commands/migrate.ts

main() {
  [ $# -eq 2 ] || refuse "usage: deploy.sh production <commit>"
  environment=$1
  commit=$2
  [ "$environment" = production ] || refuse "unknown environment"
  [[ "$commit" =~ ^[0-9a-f]{40}$ ]] || refuse "a commit is its full SHA"

  data="$root/$environment"
  staging="$root/staging"
  secrets="$root/secrets/$environment.env"
  app_state="The app was not touched."
  step="Preparing"
  trap report_failure EXIT

  mkdir -p "$root"
  wait_for_turn
  check_commit

  step "Preparing $commit for $environment"
  [ -r "$secrets" ] || fail "$secrets is missing"
  docker network inspect "$name-proxy" >/dev/null 2>&1 ||
    docker network create "$name-proxy" >/dev/null
  mkdir -p "$data/dumps"
  # The app's user in the image, `node`.
  install -d -m 755 -o 1000 -g 1000 "$data/images"
  stage_files

  step "Downloading the images"
  compose "$staging/$environment" pull --quiet --policy missing
  compose "$staging/caddy" pull --quiet --policy missing

  step "Checking Caddy's configuration"
  compose "$staging/caddy" run --rm --no-deps --quiet-pull -T caddy \
    caddy validate --config /etc/caddy/Caddyfile >/dev/null

  step "Looking for pending migrations"
  compose "$staging/$environment" up --detach --wait --no-recreate db
  local pending=0
  migrate "$staging/$environment" --pending || pending=$?
  case $pending in
    0 | "$pending_exit_code") ;;
    *) fail "could not tell whether migrations are pending" ;;
  esac

  step "Stopping the app"
  app_state="The app is stopped."
  compose "$staging/$environment" stop app
  install_files "$environment"
  compose "$data" up --detach --wait db

  if [ "$pending" -eq "$pending_exit_code" ]; then
    step "Dumping the database"
    dump_database

    step "Migrating the database"
    migrate "$data"
  fi

  step "Starting the app"
  app_state="The new version is not healthy."
  compose "$data" up --detach --wait --wait-timeout "$health_timeout" app
  echo "$(date --utc +%Y-%m-%dT%H:%M:%SZ) $commit" >>"$data/history"

  step "Updating Caddy"
  app_state="The new version is running."
  install_files caddy
  compose "$root/caddy" up --detach --wait caddy
  compose "$root/caddy" exec -T caddy \
    caddy reload --config /etc/caddy/Caddyfile

  step "Removing old images and dumps"
  prune_images
  prune_dumps
  rm -rf "$staging"

  trap - EXIT
  echo "Deployed $commit to $environment."
}

refuse() {
  trap - EXIT
  echo "Refused: $1." >&2
  exit 2
}

fail() {
  echo "Error: $1." >&2
  exit 1
}

step() {
  step=$1
  echo "== $step"
}

report_failure() {
  echo "Deploy failed at: $step. $app_state" >&2
  exit 1
}

# Held until the script ends, whatever ends it.
wait_for_turn() {
  exec 9>"$root/deploy.lock"
  if ! flock --nonblock 9; then
    echo "Another deploy is running: waiting for it to end."
    flock 9
  fi
}

check_commit() {
  local repo="$root/repo.git"
  git init --quiet --bare "$repo"
  git -C "$repo" -c gc.auto=0 -c maintenance.auto=false fetch --quiet --no-tags \
    "$repository" +refs/heads/main:refs/heads/main
  git -C "$repo" merge-base --is-ancestor "$commit" refs/heads/main 2>/dev/null ||
    refuse "$commit is not on main"
}

# The commit's Compose files, beside those in use until the app is stopped.
stage_files() {
  rm -rf "$staging"
  mkdir -p "$staging"
  git -C "$root/repo.git" archive "$commit" "deploy/$environment" deploy/caddy |
    tar --extract --directory "$staging" --strip-components 1
  mkdir "$staging/caddy/config"
  mv "$staging/caddy/Caddyfile" "$staging/caddy/config/"

  # The last value of a variable wins.
  {
    cat "$staging/$environment/settings.env"
    echo
    cat "$secrets"
    echo
    echo "COMPOSE_PROJECT_NAME=$name-$environment"
    echo "APP_IMAGE=$image:$commit"
    echo "SECRETS_FILE=$secrets"
    echo "IMAGES_SOURCE=$data/images"
    echo "PROXY_NETWORK=$name-proxy"
  } >"$staging/$environment/.env"
  {
    cat "$staging/$environment/settings.env"
    echo
    echo "COMPOSE_PROJECT_NAME=$name-caddy"
    echo "PROXY_NETWORK=$name-proxy"
  } >"$staging/caddy/.env"
}

install_files() {
  mkdir -p "$root/$1"
  cp -R "$staging/$1/." "$root/$1/"
}

# compose <directory> <arguments>...: the directory is named after its project.
compose() {
  local directory=$1
  shift
  (
    cd "$directory" &&
      docker compose --project-name "$name-$(basename "$directory")" \
        --progress quiet "$@" </dev/null
  )
}

migrate() {
  local directory=$1
  shift
  compose "$directory" run --rm --no-deps -T app \
    node server/commands/migrate.mjs "$@"
}

dump_database() {
  local file
  file="$data/dumps/before-migration-$(date --utc +%Y%m%dT%H%M%SZ)-${commit:0:12}.dump"
  compose "$data" exec -T db pg_dump --username app --format custom app \
    >"$file.partial"
  mv "$file.partial" "$file"
}

# Every environment runs the same image repository: an image stays while one of
# them deployed it lately.
prune_images() {
  local history kept="" tag
  for history in "$root"/*/history; do
    kept+=$(tac "$history" |
      awk -v kept="$kept_images" '!seen[$2]++ && count++ < kept { print $2 }')
    kept+=$'\n'
  done
  for tag in $(docker image ls --format '{{.Tag}}' "$image"); do
    if [[ "$tag" =~ ^[0-9a-f]{40}$ ]] && ! grep --quiet --line-regexp "$tag" <<<"$kept"; then
      docker image rm "$image:$tag" >/dev/null || echo "Could not remove $image:$tag" >&2
    fi
  done
}

prune_dumps() {
  rm -f "$data"/dumps/*.partial
  find "$data/dumps" -name 'before-migration-*.dump' | sort --reverse |
    tail --lines "+$((kept_dumps + 1))" | xargs --no-run-if-empty rm --
}

main "$@"
exit
