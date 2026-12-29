#!/usr/bin/env bash
# Runs deploy/test/*.test.ts on this machine's Docker. Everything a run makes
# has a name starting with `$run`, unique to it, and is removed when the run
# ends, fails or is interrupted. Nothing is published on the host.
# Usage: run.sh <production image> [test name, without .test.ts]...
set -euo pipefail

base_image=$1
shift
scenarios=("$@")

run="cafe-test-deploy-$(od -An -N4 -tx4 /dev/urandom | tr -d ' ')"
repo=$(cd "$(dirname "$0")/../.." && pwd)
# Mounted at the same path in the tests' container: the paths the deploy command
# gives to Docker are the host's.
directory=$(mktemp -d "/tmp/$run.XXXXXX")

list_containers() { docker ps --all --quiet --filter "name=^/?$run"; }
list_networks() { docker network ls --quiet --filter "name=^$run"; }
list_volumes() { docker volume ls --quiet --filter "name=^$run"; }
list_images() {
  docker image ls --format '{{.Repository}}:{{.Tag}}' | grep "^$run" || true
}

remove() {
  local names
  names=$("$1")
  shift
  [ -z "$names" ] || xargs "$@" <<<"$names" >/dev/null 2>&1 || true
}

cleanup() {
  local status=$?
  trap '' INT TERM HUP
  trap - EXIT
  # The tests' container goes first: nothing is created after it.
  docker rm --force "$run" >/dev/null 2>&1 || true
  # Again until nothing is left, for what Docker is still creating or removing.
  for _ in {1..30}; do
    remove list_containers docker rm --force --volumes
    remove list_networks docker network rm
    remove list_volumes docker volume rm
    [ -n "$(list_containers; list_networks; list_volumes)" ] || break
    sleep 1
  done
  if [ -n "$(ls -A "$directory")" ]; then
    # Postgres, the app and the tests write as other users.
    docker run --rm --name "$run-cleanup" --volume "$directory:/directory" \
      "$run-tests" find /directory -mindepth 1 -delete || true
  fi
  remove list_images docker image rm --force
  rmdir "$directory" || true
  local left
  left=$(list_containers; list_networks; list_volumes; list_images)
  if [ -n "$left" ] || [ -e "$directory" ]; then
    echo "Left behind by $run: $left $directory" >&2
    status=1
  fi
  exit "$status"
}
trap cleanup EXIT
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM

# Before any scenario: none depends on a registry once it has begun.
grep --no-filename --only-matching --perl-regexp '^\s+image: \K[a-z]\S+' \
  "$repo"/deploy/{production,preproduction,caddy}/compose.yml | sort --unique |
  while read -r image; do
    docker image inspect "$image" >/dev/null 2>&1 || docker pull --quiet "$image" || {
      echo "Could not download $image, which the deploy tests need: no test was run." >&2
      exit 1
    }
  done

docker build --quiet --tag "$run-tests" "$repo/deploy/test" >/dev/null

if [ ${#scenarios[@]} -eq 0 ]; then
  files=()
  for file in "$repo"/deploy/test/*.test.ts; do
    files+=("/repo/deploy/test/$(basename "$file")")
  done
else
  files=("${scenarios[@]/#//repo/deploy/test/}")
  files=("${files[@]/%/.test.ts}")
fi

# In the background, so that a signal is handled at once.
docker run --rm --init --name "$run" \
  --volume /var/run/docker.sock:/var/run/docker.sock \
  --volume "$directory:$directory" \
  --volume "$repo:/repo:ro" \
  --env "TEST_RUN=$run" \
  --env "TEST_DIRECTORY=$directory" \
  --env "TEST_BASE_IMAGE=$base_image" \
  "$run-tests" \
  node --test --test-reporter=spec --test-concurrency=4 \
  --test-force-exit --test-timeout=480000 "${files[@]}" &
wait $!
