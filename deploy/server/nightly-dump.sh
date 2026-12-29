#!/usr/bin/env bash
# Dumps production's database, then removes the nightly dumps of more than 7
# days: none goes while the new one is not whole. Run by cafe-nightly-dump.timer.
set -euo pipefail
umask 077

root=${CAFE_ROOT:-/srv/cafe}
kept_days=7
lock_timeout=1800

main() {
  local production="$root/production"
  if [ ! -e "$production/compose.yml" ]; then
    echo "Production was never deployed: nothing to dump."
    exit
  fi

  # The lock of deploy.sh, held until this script ends.
  exec 9>"$root/deploy.lock"
  flock --timeout "$lock_timeout" 9 || {
    echo "A deploy is still running: no dump tonight." >&2
    exit 1
  }

  cd "$production"
  mkdir -p dumps
  file="dumps/nightly-$(date --utc +%Y%m%dT%H%M%SZ).dump"
  trap 'rm -f "$file.partial"' EXIT
  docker compose exec -T db pg_dump --username app --format custom app \
    </dev/null >"$file.partial"
  mv "$file.partial" "$file"
  find dumps -name 'nightly-*.dump' -mmin "+$((kept_days * 24 * 60))" -delete
  echo "Wrote $production/$file."
}

main "$@"
exit
