#!/usr/bin/env bash
# Prepares a Debian server for deploys, or applies this version of deploy/ to
# one already prepared: `setup.sh <user> <user's public key> <deploy public key>`,
# the keys as files. Runs as root on the server. The user is the developer's,
# with sudo; the second key is GitHub Actions'. What the script does not cover:
# docs/deployment.md.
#
# Every step looks at what is there first: run again, it changes only what
# differs, and says so. SSH comes last, once the developer's key has opened a
# session: until then, access to the server is as it was.
set -euo pipefail
umask 022
export LC_ALL=C DEBIAN_FRONTEND=noninteractive

source=$(dirname "$(readlink --canonicalize "$0")")
installed=/usr/local/lib/cafe
root=/srv/cafe
swap=/swapfile
sshd_file=/etc/ssh/sshd_config.d/00-cafe.conf
deploy_keys=/etc/ssh/cafe-deploy-keys
login_timeout=600
changes=0

main() {
  [ $# -eq 3 ] || stop "usage: setup.sh <user> <user's public key file> <deploy public key file>"
  user=$1
  check_server
  check_user
  user_key=$(read_key "$2")
  deploy_key=$(read_key "$3")
  [ "$(fingerprint "$user_key")" != "$(fingerprint "$deploy_key")" ] ||
    stop "the user and deploy need a key each: GitHub must not hold yours"
  work=$(mktemp -d)
  trap 'rm -rf "$work"' EXIT

  step "Packages"
  install_packages
  step "Time zone and updates"
  set_time_zone
  install_file 644 /etc/apt/apt.conf.d/52cafe "$source/server/unattended-upgrades.conf"
  step "Swap"
  add_swap
  step "Firewall"
  set_firewall
  step "Users"
  create_users
  step "Deploy command, secrets and nightly dump"
  install_deploy
  step "SSH"
  secure_ssh

  if [ "$changes" -eq 0 ]; then
    echo "The server is ready. Nothing changed."
  else
    echo "The server is ready. Changes: $changes."
  fi
}

stop() {
  echo "Stopped: $1." >&2
  exit 1
}

step() { echo "== $1"; }

changed() {
  changes=$((changes + 1))
  echo "Changed: $1"
}

check_server() {
  [ "$(id --user)" -eq 0 ] || stop "run it as root, with sudo"
  grep --quiet '^ID=debian$' /etc/os-release || stop "this server does not run Debian"
  [ -d /run/systemd/system ] || stop "systemd does not run here"
}

check_user() {
  local id
  [[ "$user" =~ ^[a-z][a-z0-9_-]{0,31}$ ]] || stop "the user's name takes lowercase letters, digits, - and _"
  [ "$user" != deploy ] || stop "deploy is GitHub Actions' user: choose another name"
  if id=$(id --user "$user" 2>/dev/null); then
    [ "$id" -ge 1000 ] || stop "$user is a user of the system: choose another name"
  fi
}

# One public key and nothing else: no private key, no option before it.
read_key() {
  local key
  [ -r "$1" ] || stop "cannot read the public key $1"
  key=$(tr --delete '\r' <"$1")
  [[ "$key" =~ ^(ssh-ed25519|ssh-rsa|ecdsa-sha2-nistp(256|384|521)|sk-[a-z0-9-]+@openssh\.com)\ [A-Za-z0-9+/=]+(\ [^$'\n']*)?$ ]] ||
    stop "$1 is not a file with one public key"
  fingerprint "$key" >/dev/null || stop "$1 holds a damaged public key"
  echo "$key"
}

fingerprint() {
  local line
  line=$(ssh-keygen -l -f - <<<"$1" 2>/dev/null) || return 1
  cut --delimiter ' ' --fields 2 <<<"$line"
}

# install_file <mode> <destination> [source, or standard input]: root owns it.
install_file() {
  local mode=$1 destination=$2 content=${3:-$work/content}
  [ $# -eq 3 ] || cat >"$content"
  if ! cmp --quiet "$content" "$destination" ||
    [ "$(stat --format '%a %U:%G' "$destination")" != "$mode root:root" ]; then
    install -D --mode "$mode" --owner root --group root "$content" "$destination"
    changed "$destination"
  fi
}

install_packages() {
  local before
  apt-get update --quiet=2
  install_missing ca-certificates curl git sudo ufw unattended-upgrades openssh-server

  # Docker's own repository: the versions the deploy tests run on.
  if [ ! -e /etc/apt/keyrings/docker.asc ]; then
    curl --fail --silent --show-error --location \
      --output "$work/docker.asc" https://download.docker.com/linux/debian/gpg
    install_file 644 /etc/apt/keyrings/docker.asc "$work/docker.asc"
  fi
  before=$changes
  install_file 644 /etc/apt/sources.list.d/docker.sources <<EOF
Types: deb
URIs: https://download.docker.com/linux/debian
Suites: $(. /etc/os-release && echo "$VERSION_CODENAME")
Components: stable
Architectures: $(dpkg --print-architecture)
Signed-By: /etc/apt/keyrings/docker.asc
EOF
  [ "$changes" -eq "$before" ] || apt-get update --quiet=2
  install_missing docker-ce docker-ce-cli containerd.io docker-compose-plugin
  enable_unit docker.service
}

install_missing() {
  local package missing=()
  for package in "$@"; do
    [ "$(dpkg-query --show --showformat '${db:Status-Status}' "$package" 2>/dev/null)" = installed ] ||
      missing+=("$package")
  done
  if [ ${#missing[@]} -gt 0 ]; then
    # A new server may still be installing its own updates.
    apt-get install --option DPkg::Lock::Timeout=600 --quiet=2 --yes \
      --no-install-recommends "${missing[@]}" >/dev/null
    changed "installed ${missing[*]}"
  fi
}

enable_unit() {
  if ! systemctl is-enabled --quiet "$1" || ! systemctl is-active --quiet "$1"; then
    systemctl enable --quiet --now "$1"
    changed "started $1"
  fi
}

# The café's: the hours of the dump and of the reboot are local.
set_time_zone() {
  local zone=Europe/Paris
  if [ "$(readlink --canonicalize /etc/localtime)" != "/usr/share/zoneinfo/$zone" ]; then
    timedatectl set-timezone "$zone"
    changed "time zone $zone"
  fi
}

add_swap() {
  if ! grep --quiet --line-regexp "$swap" <<<"$(swapon --show=NAME --noheadings)"; then
    rm -f "$swap"
    (umask 077 && fallocate --length 2G "$swap")
    mkswap --quiet "$swap"
    swapon "$swap"
    changed "2 GB of swap"
  fi
  if ! grep --quiet "^$swap " /etc/fstab; then
    echo "$swap none swap sw 0 0" >>/etc/fstab
    changed "/etc/fstab"
  fi
}

# Docker's published ports go around ufw: only Caddy publishes any (80, 443).
set_firewall() {
  local port
  for port in 22/tcp 80/tcp 443/tcp; do
    if ! grep --quiet --line-regexp "ufw allow $port" <<<"$(ufw show added)"; then
      ufw allow "$port" >/dev/null
      changed "firewall: $port open"
    fi
  done
  if ! grep --quiet '^Default: deny (incoming)' <<<"$(ufw status verbose)"; then
    ufw default deny incoming >/dev/null
    ufw --force enable >/dev/null
    changed "firewall: on, the other ports closed"
  fi
}

create_users() {
  if ! id "$user" >/dev/null 2>&1; then
    useradd --create-home --shell /bin/bash "$user"
    changed "user $user"
  fi
  # sshd runs the forced command through this shell. No password, no group.
  if ! id deploy >/dev/null 2>&1; then
    useradd --system --user-group --home-dir / --no-create-home --shell /bin/sh deploy
    changed "user deploy"
  fi
  [ "$(id --groups --name deploy)" = deploy ] || stop "deploy must belong to no other group"

  cat >"$work/sudoers" <<EOF
$user ALL=(ALL:ALL) NOPASSWD: ALL
deploy ALL=(root) NOPASSWD: $installed/remote.sh
EOF
  visudo --check --quiet --file "$work/sudoers" || stop "the sudo rules are not valid"
  install_file 440 /etc/sudoers.d/cafe "$work/sudoers"
}

install_deploy() {
  local example file before
  install_directory "$root"
  install_directory "$root/secrets"
  install_file 755 "$installed/deploy.sh" "$source/deploy.sh"
  install_file 755 "$installed/remote.sh" "$source/server/remote.sh"
  install_file 755 "$installed/nightly-dump.sh" "$source/server/nightly-dump.sh"

  # Filled by hand, so never replaced; only its rights are.
  for example in "$source"/server/*.env.example; do
    file="$root/secrets/$(basename "$example" .example)"
    if [ ! -e "$file" ]; then
      install_file 600 "$file" "$example"
    elif [ "$(stat --format '%a %U:%G' "$file")" != "600 root:root" ]; then
      chown root:root "$file"
      chmod 600 "$file"
      changed "rights of $file"
    fi
  done

  before=$changes
  for file in cafe-nightly-dump.service cafe-nightly-dump.timer; do
    install_file 644 "/etc/systemd/system/$file" "$source/server/$file"
  done
  if [ "$changes" -ne "$before" ]; then
    systemctl daemon-reload
    ! systemctl is-active --quiet cafe-nightly-dump.timer ||
      systemctl restart cafe-nightly-dump.timer
  fi
  enable_unit cafe-nightly-dump.timer
}

install_directory() {
  if [ "$(stat --format '%a %U:%G' "$1" 2>/dev/null)" != "700 root:root" ]; then
    install --directory --mode 700 --owner root --group root "$1"
    changed "$1"
  fi
}

secure_ssh() {
  local home keys
  home=$(getent passwd "$user" | cut --delimiter : --fields 6)
  keys="$home/.ssh/authorized_keys"
  install_file 644 "$deploy_keys" <<<"$deploy_key"

  sshd_settings >"$work/sshd"
  if [ "$(cat "$keys" 2>/dev/null)" != "$user_key" ] || ! cmp --quiet "$work/sshd" "$sshd_file"; then
    # Beside the keys already there, which stay until this one has proven good.
    install --directory --mode 700 --owner "$user" --group "$user" "$home/.ssh"
    if ! grep --quiet --line-regexp --fixed-strings "$user_key" "$keys" 2>/dev/null; then
      [ ! -s "$keys" ] || [ -z "$(tail --bytes 1 "$keys")" ] || echo >>"$keys"
      echo "$user_key" >>"$keys"
    fi
    chown "$user:$user" "$keys"
    chmod 600 "$keys"
    wait_for_login

    apply_sshd
    echo "$user_key" >"$keys"
    changed "SSH: $user and deploy only, by key"
  fi
}

# The first value sshd reads wins, and this file is read first.
sshd_settings() {
  cat <<EOF
# Written by deploy/setup.sh.
PermitRootLogin no
PubkeyAuthentication yes
PasswordAuthentication no
KbdInteractiveAuthentication no
AllowUsers $user deploy

# GitHub Actions: one command, whatever the client asks for.
Match User deploy
  AuthorizedKeysFile $deploy_keys
  ForceCommand sudo --non-interactive $installed/remote.sh "\$SSH_ORIGINAL_COMMAND"
  DisableForwarding yes
  PermitTTY no
  PermitUserRC no
EOF
}

# The proof that the key works, whoever wrote it down: sshd's own log.
wait_for_login() {
  local print deadline=$((SECONDS + login_timeout))
  print=$(fingerprint "$user_key")
  logged_in "$print" && return
  echo "Now open a session from your machine, in another terminal, with your key:"
  echo "  ssh $user@<this server>"
  echo "Waiting for it before closing the other ways in ($((login_timeout / 60)) minutes at most)."
  until logged_in "$print"; do
    [ "$SECONDS" -lt "$deadline" ] ||
      stop "$user never logged in with this key. SSH is as it was: check the key, then run this again"
    sleep 1
  done
}

logged_in() {
  local logins
  logins=$(journalctl _UID=0 --identifier sshd --identifier sshd-session --output cat --no-pager |
    grep "^Accepted publickey for $user from ") || return 1
  grep --quiet --fixed-strings --word-regexp "$1" <<<"$logins"
}

apply_sshd() {
  local settings previous=
  [ ! -e "$sshd_file" ] || previous=$(cat "$sshd_file")
  install -D --mode 644 "$work/sshd" "$sshd_file"
  if ! /usr/sbin/sshd -t || ! settings=$(sshd_effective) || [ "$settings" != "$(expected_sshd)" ]; then
    if [ -n "$previous" ]; then echo "$previous" >"$sshd_file"; else rm "$sshd_file"; fi
    stop "sshd refuses these settings, or another file of /etc/ssh overrides them. SSH is as it was"
  fi
  systemctl reload ssh.service
}

sshd_effective() {
  /usr/sbin/sshd -T -C "user=$user,host=localhost,addr=127.0.0.1" |
    grep --extended-regexp '^(permitrootlogin|pubkeyauthentication|passwordauthentication|kbdinteractiveauthentication|allowusers) ' |
    sort
}

expected_sshd() {
  sort <<EOF
permitrootlogin no
pubkeyauthentication yes
passwordauthentication no
kbdinteractiveauthentication no
allowusers $user
allowusers deploy
EOF
}

main "$@"
exit
