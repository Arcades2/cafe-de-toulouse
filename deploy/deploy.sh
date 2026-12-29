#!/usr/bin/env bash
# Deploys a commit: `deploy.sh production <full commit SHA>`.
#
# Runs as root on the server, on its installed copy: deploying a commit never
# replaces this script, only the Compose files, which come from the commit.
# What it does, and the files it keeps: docs/conventions/deploy.md.
#
# Exit codes: 0 deployed, 2 refused (the app was not touched), 1 failed. A
# failure once the app is stopped goes back to the previous version.
set -euo pipefail
umask 077

root=${CAFE_ROOT:-/srv/cafe}
name=${CAFE_NAME:-cafe}
image=${CAFE_IMAGE:-ghcr.io/arcades2/cafe-de-toulouse}
repository=${CAFE_REPOSITORY:-https://github.com/Arcades2/cafe-de-toulouse.git}
health_timeout=${CAFE_HEALTH_TIMEOUT:-60}
migration_timeout=${CAFE_MIGRATION_TIMEOUT:-600}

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
  healthy="$data/healthy"
  secrets="$root/secrets/$environment.env"
  log=/dev/null
  dump=""
  unfinished_migration="$data/unfinished-migration"
  earlier_dump=""
  interruption=""
  must_go_back=false
  is_new_version_started=false
  is_migration_started=false
  app_state="The app was not touched."
  step="Preparing"
  exec {output}>&1 {errors}>&2
  trap end_failed_deploy EXIT
  catch_signals

  mkdir -p "$root"
  wait_for_turn
  check_commit

  step "Preparing $commit for $environment"
  [ -r "$secrets" ] || fail "$secrets is missing"
  mkdir -p "$data/dumps"
  log="$data/deploy.log"
  : >"$log"
  [ ! -f "$unfinished_migration" ] || earlier_dump=$(<"$unfinished_migration")
  docker network inspect "$name-proxy" >/dev/null 2>&1 ||
    docker network create "$name-proxy" >>"$log" 2>&1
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
  local unknown pending=0
  unknown=$(unknown_migrations "$staging/$environment")
  [ -z "$unknown" ] ||
    refuse "the database has migrations that $commit does not know (${unknown//$'\n'/, })"
  migrate "$staging/$environment" --pending || pending=$?
  case $pending in
    0 | "$pending_exit_code") ;;
    *) fail "could not tell whether migrations are pending" ;;
  esac

  step "Stopping the app"
  must_go_back=true
  compose "$staging/$environment" stop app
  install_files "$staging/$environment"
  compose "$data" up --detach --wait db

  if [ "$pending" -eq "$pending_exit_code" ]; then
    step "Dumping the database"
    dump_database

    step "Migrating the database"
    [ -n "$earlier_dump" ] || echo "$dump" >"$unfinished_migration"
    is_migration_started=true
    migrate "$data"
  fi

  step "Starting the app"
  is_new_version_started=true
  compose "$data" up --detach --wait --wait-timeout "$health_timeout" app
  record_success

  step "Updating Caddy"
  mkdir -p "$root/caddy"
  cp -R "$staging/caddy/." "$root/caddy/"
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

catch_signals() {
  trap 'interruption=" (interrupted)"; exit 1' HUP INT TERM PIPE
}

ignore_signals() {
  trap '' HUP INT TERM PIPE
}

end_failed_deploy() {
  ignore_signals
  set +e
  # A signal can come while a command writes to the log.
  exec 1>&"$output" 2>&"$errors"
  local failed_step="$step$interruption"
  stop_child
  if $must_go_back; then
    go_back || app_state="Going back failed at: $step. $app_state"
    if $is_migration_started; then
      app_state+=" The database from before the migration is in $dump."
    fi
  fi
  [ "$log" = /dev/null ] || echo "Details, on the server: $log" >&2
  echo "Deploy failed at: $failed_step. $app_state" >&2
  exit 1
}

# Runs with errexit off: each command says what its failure means.
go_back() {
  local previous=""
  [ ! -d "$healthy" ] || previous=$(deployed_commit "$healthy")
  app_state="The app may be stopped or unhealthy."

  step "Going back: making sure the app is stopped"
  stop_app || return 1
  app_state="The app is stopped."
  rm -f "$data"/dumps/*.partial

  if [ -n "$previous" ]; then
    step "Taking back the files of $previous"
    install_files "$healthy" || return 1
  fi

  if $is_migration_started; then
    step "Restoring the database"
    compose "$data" up --detach --wait db || return 1
    restore_dump || return 1
    [ -n "$earlier_dump" ] || rm -f "$unfinished_migration"
  fi

  if [ -z "$previous" ]; then
    app_state="The app is stopped: there is no previous version to go back to."
    return 0
  fi

  step "Starting $previous again"
  if [ -n "$earlier_dump" ]; then
    app_state="The app is stopped: an earlier deploy did not finish migrating the database. The one from before it is in $earlier_dump."
    return 1
  fi
  app_state="The previous version is not healthy."
  compose "$data" up --detach --wait --wait-timeout "$health_timeout" app ||
    return 1
  app_state="The previous version, $previous, is running again."
}

# Whatever could still write to the database: a migration left alone by the
# command that started it, then the app, which finishes its background tasks.
stop_app() {
  local of_app containers
  of_app=(--filter "label=com.docker.compose.project=$name-$environment"
    --filter "label=com.docker.compose.service=app")
  containers=$(docker ps --all --quiet "${of_app[@]}" \
    --filter label=com.docker.compose.oneoff=True 2>>"$log") || return 1
  # One started with --rm may be on its way out: only what is left counts.
  xargs --no-run-if-empty docker rm --force <<<"$containers" >>"$log" 2>&1
  containers=$(docker ps --quiet "${of_app[@]}" 2>>"$log") || return 1
  if $is_new_version_started; then
    xargs --no-run-if-empty --max-args 1 docker logs --tail 200 \
      <<<"$containers" >>"$log" 2>&1
  fi
  xargs --no-run-if-empty docker stop <<<"$containers" >>"$log" 2>&1
  containers=$(docker ps --quiet "${of_app[@]}" 2>>"$log") || return 1
  [ -z "$containers" ]
}

# The dump is restored beside the database, which it replaces at once and only
# when complete.
restore_dump() {
  query "$data" postgres \
    "drop database if exists app_restored with (force)" \
    "drop database if exists app_replaced with (force)" \
    "create database app_restored template template0" || return 1
  input=$dump compose "$data" exec -T db pg_restore --username app \
    --dbname app_restored --exit-on-error >>"$log" || return 1
  query "$data" postgres \
    "select pg_terminate_backend(pid, 5000) from pg_stat_activity where datname = 'app'" \
    "alter database app rename to app_replaced; alter database app_restored rename to app" \
    >>"$log" || return 1
  query "$data" postgres "drop database app_replaced with (force)" ||
    echo "Could not remove the database app_replaced." >&2
}

record_success() {
  ignore_signals
  must_go_back=false
  app_state="The new version is running."
  rm -rf "$healthy.new"
  cp -R "$staging/$environment" "$healthy.new"
  echo "$(date --utc +%Y-%m-%dT%H:%M:%SZ) $commit" >>"$data/history"
  rm -rf "$healthy"
  mv "$healthy.new" "$healthy"
  rm -f "$unfinished_migration"
  catch_signals
}

# Held until the script ends, whatever ends it.
wait_for_turn() {
  exec 9>"$root/deploy.lock"
  if ! flock --nonblock 9; then
    echo "Another deploy is running: waiting for it to end."
    interruptible flock 9
  fi
}

check_commit() {
  local repo="$root/repo.git"
  git init --quiet --bare "$repo"
  interruptible git -C "$repo" -c gc.auto=0 -c maintenance.auto=false fetch --quiet --no-tags \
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

  # A copy, for the version to come back with the secrets it ran with.
  cp "$secrets" "$staging/$environment/secrets.env"
  # The last value of a variable wins.
  {
    cat "$staging/$environment/settings.env"
    echo
    cat "$secrets"
    echo
    echo "COMPOSE_PROJECT_NAME=$name-$environment"
    echo "APP_IMAGE=$image:$commit"
    echo "SECRETS_FILE=secrets.env"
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

deployed_commit() {
  sed -n 's/^APP_IMAGE=.*://p' "$1/.env" | tail --lines 1
}

# Puts a version's files in place of the version's before, whose names are in
# `files`: the environment's directory holds more than them.
install_files() {
  local file outgoing=""
  [ ! -f "$data/files" ] || outgoing=$(<"$data/files")
  find "$1" -mindepth 1 -maxdepth 1 -printf '%f\n' >"$data/files" || return 1
  while read -r file; do
    [ -z "$file" ] || rm -rf "${data:?}/$file" || return 1
  done <<<"$outgoing"
  cp -R "$1/." "$data/"
}

# compose <directory> <arguments>...: the directory is named after its project.
# Its errors go to the log, not to the output: they can quote a secret. `input`
# and `time_limit` (seconds) can be set for a call.
compose() {
  local directory=$1
  shift
  interruptible timeout --kill-after 10 "${time_limit:-0}" \
    env --chdir "$directory" \
    docker compose --project-name "$name-$(basename "$directory")" \
    --progress quiet "$@" <"${input:-/dev/null}" 2>>"$log"
}

# In the background, for a signal to be handled at once, and in a session of its
# own, for Ctrl-C to reach this script alone.
interruptible() {
  local status=0
  setsid "$@" <&0 &
  wait "$!" || status=$?
  return "$status"
}

stop_child() {
  local child
  child=$(jobs -pr)
  [ -n "$child" ] || return 0
  kill -TERM "$child" 2>/dev/null
  for _ in {1..50}; do
    [ -n "$(jobs -pr)" ] || return 0
    sleep 0.1
  done
  kill -KILL -- "-$child" "$child" 2>/dev/null
}

migrate() {
  local directory=$1
  shift
  time_limit=$migration_timeout compose "$directory" run --rm --no-deps -T app \
    node server/commands/migrate.mjs "$@" >>"$log"
}

# query <directory> <database> <statement>...: each one is its own transaction.
query() {
  local directory=$1 database=$2
  shift 2
  compose "$directory" exec -T db psql --no-psqlrc --quiet --tuples-only \
    --no-align --set ON_ERROR_STOP=1 --username app --dbname "$database" \
    "${@/#/--command=}"
}

# The migrations of the database that the version of a directory does not have.
unknown_migrations() {
  local exists applied known
  exists=$(query "$1" app \
    "select to_regclass('drizzle.__drizzle_migrations') is not null") || return 1
  [ "$exists" = t ] || return 0
  applied=$(query "$1" app \
    "select coalesce(name, hash) from drizzle.__drizzle_migrations") || return 1
  known=$(compose "$1" run --rm --no-deps -T app ls migrations) || return 1
  LC_ALL=C comm -23 <(LC_ALL=C sort <<<"$applied") <(LC_ALL=C sort <<<"$known")
}

dump_database() {
  local file
  file="$data/dumps/before-migration-$(date --utc +%Y%m%dT%H%M%SZ)-${commit:0:12}.dump"
  compose "$data" exec -T db pg_dump --username app --format custom app \
    >"$file.partial"
  mv "$file.partial" "$file"
  dump=$file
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
      docker image rm "$image:$tag" >>"$log" 2>&1 || echo "Could not remove $image:$tag" >&2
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
