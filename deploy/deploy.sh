#!/usr/bin/env bash
# Deploys a commit: `deploy.sh production|preproduction <full commit SHA>`, or
# removes pre-production, data included: `deploy.sh remove preproduction`.
#
# Runs as root on the server, on its installed copy: deploying a commit never
# replaces this script, only the Compose files, which come from the commit.
# What it does, and the files it keeps: docs/conventions/deploy.md.
#
# Exit codes: 0 deployed or removed, 2 refused (the app was not touched), 1
# failed. A failure once the app is stopped goes back to the previous version.
set -euo pipefail
umask 077

root=${CAFE_ROOT:-/srv/cafe}
name=${CAFE_NAME:-cafe}
image=${CAFE_IMAGE:-ghcr.io/arcades2/cafe-de-toulouse}
repository=${CAFE_REPOSITORY:-https://github.com/Arcades2/cafe-de-toulouse.git}
health_timeout=${CAFE_HEALTH_TIMEOUT:-60}
migration_timeout=${CAFE_MIGRATION_TIMEOUT:-600}
download_timeout=${CAFE_DOWNLOAD_TIMEOUT:-600}

kept_images=3
kept_dumps=5
pending_exit_code=20 # scripts/commands/migrate.ts

main() {
  if [ "${1-}" = remove ]; then
    [ $# -eq 2 ] && [ "$2" = preproduction ] ||
      refuse "only pre-production can be removed: deploy.sh remove preproduction"
    remove_preproduction
    return
  fi
  [ $# -eq 2 ] || refuse "usage: deploy.sh production|preproduction <commit>"
  environment=$1
  commit=$2
  [[ "$environment" =~ ^(production|preproduction)$ ]] || refuse "unknown environment"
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
  is_copying=false
  is_replacing=false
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
  if [ "$environment" = preproduction ]; then
    [ -d "$root/production/healthy" ] ||
      refuse "production is not deployed, and pre-production is a copy of it"
    choose_release
  fi

  step "Preparing $commit for $environment"
  [ -r "$secrets" ] || fail "$secrets is missing"
  if [ "$environment" = preproduction ]; then
    check_auth_secret
    # Left by a deploy that was killed.
    rm -rf "$root/preproduction/copy"
  fi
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
  pull "$staging/$environment"

  if [ "$environment" = production ]; then
    stage_caddy
    pull "$staging/caddy"
    step "Checking Caddy's configuration"
    compose "$staging/caddy" run --rm --no-deps --quiet-pull -T caddy \
      caddy validate --config /etc/caddy/Caddyfile >/dev/null
  elif [ "$release" != "$copied_release" ]; then
    copy_production
  fi

  step "Looking for pending migrations"
  compose "$staging/$environment" up --detach --wait --no-recreate db
  local pending=0
  check_migrations "$staging/$environment"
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
    # Docker starts it again at boot, even stopped: never on a newer schema.
    compose "$data" rm --force app >>"$log"
    [ -n "$earlier_dump" ] || echo "$dump" >"$unfinished_migration"
    is_migration_started=true
    migrate "$data"
  fi
  [ "$environment" = production ] || seed_if_empty

  step "Starting the app"
  is_new_version_started=true
  compose "$data" up --detach --wait --wait-timeout "$health_timeout" app
  record_success

  if [ "$environment" = production ]; then
    step "Updating Caddy"
    mkdir -p "$root/caddy"
    cp -R "$staging/caddy/." "$root/caddy/"
    compose "$root/caddy" up --detach --wait caddy
    compose "$root/caddy" exec -T caddy \
      caddy reload --config /etc/caddy/Caddyfile
  elif [ ! -s "$root/caddy/config/preproduction-users" ]; then
    echo "Nobody can open pre-production: it takes its password from production's next deploy."
  fi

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
  if $is_replacing; then
    empty_preproduction || app_state="Pre-production is stopped, its copy unfinished: the next deploy starts it again."
  fi
  ! $is_copying || rm -rf "$root/preproduction/copy"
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
# command that started it, then the app, which finishes its background tasks. A
# new version that failed is removed, for Docker not to start it again at boot.
stop_app() {
  local of_app
  of_app=(--filter "label=com.docker.compose.project=$name-$environment"
    --filter "label=com.docker.compose.service=app")
  until_none "docker container rm --force" docker container ls --all --quiet \
    "${of_app[@]}" --filter label=com.docker.compose.oneoff=True || return 1
  if $is_new_version_started; then
    docker container ls --quiet "${of_app[@]}" 2>>"$log" |
      xargs --no-run-if-empty --max-args 1 docker logs --tail 200 >>"$log" 2>&1
  fi
  until_none "docker stop" docker container ls --quiet "${of_app[@]}" || return 1
  ! $is_new_version_started ||
    until_none "docker container rm" docker container ls --all --quiet "${of_app[@]}"
}

# until_none <command> <command that lists>...: runs the first on what the second
# lists, until it lists nothing, for 60 s at most. Only that counts: a stopped
# container can still be listed for a moment, and removing what is already being
# removed is an error.
until_none() {
  local act=$1 found deadline=$((SECONDS + 60))
  shift
  while true; do
    if found=$("$@" 2>>"$log"); then
      [ -n "$found" ] || return 0
      # Unquoted: a command and its options.
      xargs $act <<<"$found" >>"$log" 2>&1 || true
    fi
    [ "$SECONDS" -lt "$deadline" ] || break
    sleep 0.5
  done
  echo "Still there after \`$act\`: ${found:-Docker does not answer}" >&2
  return 1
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
  interruptible timeout --kill-after 10 "$download_timeout" \
    git -C "$repo" -c gc.auto=0 -c maintenance.auto=false fetch --quiet --no-tags \
    --prune "$repository" +refs/heads/main:refs/heads/main \
    '+refs/heads/release/*:refs/heads/release/*' ||
    fail "could not fetch the repo ($download_timeout s at most)"
  if [ "$environment" = production ]; then
    git -C "$repo" merge-base --is-ancestor "$commit" refs/heads/main 2>/dev/null ||
      refuse "$commit is not on main"
  else
    releases=$(git -C "$repo" for-each-ref --contains "$commit" \
      --format '%(refname:lstrip=2)' refs/heads/release/ 2>/dev/null) || releases=""
    [ -n "$releases" ] || refuse "$commit is not on a release/* branch"
  fi
}

# A release is its branch. A commit can be on several: it belongs to the one
# already in pre-production, else to the one with the fewest commits after it.
choose_release() {
  local branch ahead fewest=""
  copied_release=""
  [ ! -f "$data/release" ] || copied_release=$(<"$data/release")
  release=$copied_release
  if [ -z "$release" ] || ! grep --quiet --line-regexp --fixed-strings "$release" <<<"$releases"; then
    while read -r branch; do
      ahead=$(git -C "$root/repo.git" rev-list --count "$commit..refs/heads/$branch")
      if [ -z "$fewest" ] || [ "$ahead" -lt "$fewest" ]; then
        fewest=$ahead
        release=$branch
      fi
    done <<<"$releases"
  fi
}

# A cookie signed by production must open nothing in pre-production.
check_auth_secret() {
  local own file
  own=$(read_setting "$secrets" BETTER_AUTH_SECRET)
  for file in "$root/secrets/production.env" "$root/production/healthy/secrets.env"; do
    [ -n "$own" ] && [ "$own" != "$(read_setting "$file" BETTER_AUTH_SECRET)" ] ||
      fail "pre-production needs a BETTER_AUTH_SECRET of its own, in $secrets"
  done
}

# Read from production, never written to it: a dump, and hard links to the images.
copy_production() {
  local copy="$root/preproduction/copy"
  step "Copying production's data for $release"
  is_copying=true
  check_migrations "$root/production"
  install -d -m 755 -o 1000 -g 1000 "$copy" "$copy/images"
  compose "$root/production" exec -T db pg_dump --username app --format custom app \
    >"$copy/app.dump"
  cp --archive --link "$root/production/images/." "$copy/images/" 2>>"$log"

  step "Replacing pre-production's data"
  app_state="Pre-production is empty: the next deploy copies production's data again."
  is_replacing=true
  empty_preproduction
  earlier_dump=""
  mkdir "$data/dumps"
  compose "$staging/preproduction" up --detach --wait db
  input="$copy/app.dump" compose "$staging/preproduction" exec -T db pg_restore \
    --username app --dbname app --exit-on-error >>"$log"
  # What opens a session or acts for a user elsewhere. Passwords stay: accounts do.
  query "$staging/preproduction" app \
    "truncate session, verification, rate_limit" \
    "update account set access_token = null, refresh_token = null, id_token = null"
  mv "$copy/images" "$data/images"
  # Last: without this file, there is no copy.
  echo "$release" >"$data/release.partial"
  mv "$data/release.partial" "$data/release"
  is_replacing=false
  rm -rf "$copy"
  is_copying=false
  app_state="The app is stopped: there is no previous version to go back to."
}

# All of pre-production but a copy being made and the log. Its name is written
# out, never taken from a variable: the one environment this script can delete.
empty_preproduction() {
  local directory="$root/preproduction" kind
  local mine="label=com.docker.compose.project=$name-preproduction"
  # First: what is left if this is cut short must not pass for a copy.
  rm -f "$directory/release" || return 1
  until_none "docker container rm --force --volumes" \
    docker container ls --all --quiet --filter "$mine" || return 1
  for kind in network volume; do
    until_none "docker $kind rm" docker "$kind" ls --quiet --filter "$mine" || return 1
  done
  [ ! -d "$directory" ] ||
    find "$directory" -mindepth 1 -maxdepth 1 ! -name copy ! -name deploy.log \
      -exec rm -rf {} +
}

remove_preproduction() {
  log=/dev/null
  mkdir -p "$root"
  trap 'echo "Removal failed. What is left of pre-production is not a copy any more: run it again." >&2; exit 1' EXIT
  wait_for_turn
  step "Removing pre-production"
  empty_preproduction
  rm -rf "$root/preproduction"
  prune_images
  trap - EXIT
  echo "Removed pre-production."
}

# Only while neither production nor pre-production has an account.
seed_if_empty() {
  local directory has_accounts
  [ "$(read_setting "$data/.env" SEED_WHEN_PRODUCTION_IS_EMPTY)" = true ] || return 0
  for directory in "$data" "$root/production"; do
    has_accounts=$(query "$directory" app 'select exists (select from "user")')
    [ "$has_accounts" = f ] || return 0
  done
  step "Seeding the database"
  compose "$data" run --rm --no-deps -T app node server/commands/seed.mjs >>"$log"
}

# The commit's Compose files, beside those in use until the app is stopped.
stage_files() {
  rm -rf "$staging"
  mkdir -p "$staging"
  git -C "$root/repo.git" archive "$commit" "deploy/$environment" |
    tar --extract --directory "$staging" --strip-components 1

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
}

# Production's commit configures both sites.
stage_caddy() {
  local settings=deploy/preproduction/settings.env password="$root/secrets/preproduction-password"
  git -C "$root/repo.git" archive "$commit" deploy/caddy |
    tar --extract --directory "$staging" --strip-components 1
  mkdir "$staging/caddy/config"
  mv "$staging/caddy/Caddyfile" "$staging/caddy/config/"
  # A file without a user lets nobody in. What is not a hash would stop Caddy.
  if [ -r "$password" ] && [[ "$(<"$password")" =~ ^\$2[aby]\$[0-9]{2}\$[./A-Za-z0-9]{53}$ ]]; then
    echo "cafe $(<"$password")" >"$staging/caddy/config/preproduction-users"
  else
    echo "Pre-production has no password, or not a hash: nobody will be able to open it."
    : >"$staging/caddy/config/preproduction-users"
  fi
  {
    cat "$staging/production/settings.env"
    echo
    git -C "$root/repo.git" show "$commit:$settings"
    echo
    echo "COMPOSE_PROJECT_NAME=$name-caddy"
    echo "PROXY_NETWORK=$name-proxy"
  } >"$staging/caddy/.env"
}

# read_setting <file> <name>: the last value wins, quotes left out.
read_setting() {
  sed -n "s/^$2=//p" "$1" | tail --lines 1 | tr --delete "\"' \r"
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

pull() {
  time_limit=$download_timeout compose "$1" pull --quiet --policy missing ||
    fail "could not download the images ($download_timeout s at most)"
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

# Refuses the commit when the database of a directory is newer than it.
check_migrations() {
  local unknown
  unknown=$(unknown_migrations "$1")
  [ -z "$unknown" ] ||
    refuse "the database has migrations that $commit does not know (${unknown//$'\n'/, })"
}

# The migrations of a directory's database that the staged version does not have.
unknown_migrations() {
  local exists applied known
  exists=$(query "$1" app \
    "select to_regclass('drizzle.__drizzle_migrations') is not null") || return 1
  [ "$exists" = t ] || return 0
  applied=$(query "$1" app \
    "select coalesce(name, hash) from drizzle.__drizzle_migrations") || return 1
  known=$(compose "$staging/$environment" run --rm --no-deps -T app ls migrations) || return 1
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
    [ -f "$history" ] || continue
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
