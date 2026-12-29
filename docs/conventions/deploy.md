# Deploy

## One command deploys a commit

`deploy/deploy.sh production <full commit SHA>` puts a commit of `main` in
production, and `deploy/deploy.sh preproduction <full commit SHA>` a commit of a
`release/*` branch in pre-production (below). It needs bash, git and Docker, and runs as root. Never deploy with
`docker compose up` by hand.

1. Wait for the deploy under way, if any.
2. Refuse a commit that is not on the environment's branch.
3. Take the commit's Compose files, download its images, check its Caddyfile and
   ask the image whether migrations are pending. Refuse a commit that does not
   know every migration of the database. A download has 10 minutes.
4. Stop the app, which gets 35 s to finish its background tasks.
5. With migrations pending: dump the database, then migrate it, for 10 minutes at
   most. The app's container is removed in between.
6. Start the new version, and wait for `/health` for 60 s at most.
7. Update Caddy (production only), then remove old images and dumps.

It exits with 0 once deployed, 2 when it refused (the app was not touched), and 1
when it failed: the last line names the step and says what state the app is in.
A failure up to step 3 leaves the site as it was, one in steps 4 to 6 goes back
to the previous version (below), and one in step 7 leaves the new version
running. A signal or a closed output counts as a failure of the step under way.

What Docker, the migrations and a version that failed to start print goes to
`<environment>/deploy.log`, on the server, and never to the output.

Why: whatever can fail without the app stopped fails before it is, and a deploy
that no one watches ends in a state its exit code tells. The output ends up in
the public logs of GitHub Actions, and an error can quote a secret or a query.

```sh
deploy/deploy.sh production 736025a…  # 40 characters
```

Check: `make test-deploy` (`docs/conventions/tests.md`).

## A failed deploy goes back to the previous version

The previous version is the last one that was healthy: `production/healthy/`
holds its Compose files and the secrets it ran with. Once the app is stopped, any
failure:

1. stops whatever still runs of the new version, a migration included;
2. puts back the files of the previous version;
3. restores the dump if the migration had started, whatever its exit code: what
   visitors wrote since is lost;
4. starts the previous version and waits for `/health`.

A deploy that was killed while migrating, or whose dump could not be restored,
leaves `production/unfinished-migration`, the path of that dump. Until a deploy
succeeds, a failure then leaves the app stopped: only the developer can tell
whether to restore that dump. Remove the file after restoring it by hand.

When going back fails too, or on a first deploy, the site stays down and the last
line says why. The dump is never deleted by a failure, and the last line names
it.

A power cut or a SIGKILL is not a failure the script can handle. At boot, Docker
starts production's app again (`restart: always`) as it was before the deploy, unless
the migration had begun: the site then stays down until the next deploy.

Why: a migration can commit and then fail, so only the dump is sure to be the
database that version ran on.

Check: `deploy/test/recovery.test.ts`, `deploy/test/interruption.test.ts`,
`deploy/test/major-version.test.ts`, `deploy/test/downloads.test.ts`; nothing
restarts Docker.

## Pre-production is a copy of production, one release at a time

A release is its `release/*` branch. The first deploy of a release copies
production once its images are downloaded, before it looks for pending migrations:
a dump of the database, and hard links to the images. The previous pre-production
is gone from then on, whatever fails next. The next deploys of that release keep the data. Another release replaces
everything with a new copy. A commit on several release branches belongs to the
one in pre-production, else to the one with the fewest commits after it.

- Production is only read. Never write into a file of an image, nor change its
  owner or rights, in the app or in a script: pre-production's is the same file.
  Create and delete only.
- The copy loses every session, verification token, rate limit counter (its key
  holds an address) and the OAuth tokens of `account`. Accounts and their
  password hashes stay. A new column that holds a token is cleared in
  `copy_production` too.
- `preproduction/release`, the branch's name, is written last. Without it there is
  no copy, and the next deploy makes a new one: the app is started only once it is
  there.
- A failure while the data is being replaced leaves pre-production empty; later
  ones go back to the previous version of the same release, as in production.
- No email leaves: the Compose file empties the mail variables, whatever the
  secrets say. The script refuses production's `BETTER_AUTH_SECRET`.
- It needs production in place, and never changes Caddy.

`deploy/deploy.sh remove preproduction` removes its containers, database, images
and dumps, and keeps `secrets/`. It takes no other name, and exits with 0 when
there is nothing to remove, 1 when it must be run again.

Why: a release is tried on real data, and nothing done there reaches production,
its users or their inboxes.

```sh
deploy/deploy.sh preproduction 736025a…  # 40 characters
deploy/deploy.sh remove preproduction
```

Check: `deploy/test/preproduction.test.ts`, which also fails on a column it does
not know that may hold a token, `deploy/test/preproduction-recovery.test.ts`,
`deploy/test/releases.test.ts`.

## Pre-production's password comes with production's deploys

Caddy asks for one password, user `cafe`, on every page of pre-production,
`/health` included. Its bcrypt hash is `secrets/preproduction-password`, on the
server; a deploy of production writes it for Caddy, in
`caddy/config/preproduction-users`. Missing, or not a hash, nobody gets in, and
production is not affected. Certificates need no password: Caddy answers their
challenge first.

Why: the copy holds the accounts of real people, and the repo is public.

Check: `deploy/test/preproduction.test.ts`, `deploy/test/releases.test.ts`.

## An empty production gives a seeded pre-production

With `SEED_WHEN_PRODUCTION_IS_EMPTY=true` (`deploy/preproduction/settings.env`; the
secrets file wins), a deploy of pre-production runs the image's `seed` command
after the migrations. Empty means that the `user` table has no row, in production
and in pre-production both. The command itself runs only when `APP_ENV` is
`preproduction` or `local`.

Why: before the café's first account, a release would have nothing to show.

Check: `deploy/test/releases.test.ts`, `e2e/seed.spec.ts`.

## An old commit is deployed like any other

`deploy/deploy.sh production <old commit>` goes back by hand, as long as no
migration was applied since. Otherwise it refuses before stopping anything: fix
forward with a hotfix.

Why: old code never runs on a newer schema.

Check: `deploy/test/rollback.test.ts`.

## The Compose files come from the commit, the script from the server

`deploy/<environment>/` (the app and Postgres) and `deploy/caddy/` are read from the
commit being deployed. `deploy/deploy.sh` is not: the server runs its installed
copy, which changes only when the server is prepared again. A change that
needs both the script and a Compose file must work with the old script, or the
server is prepared first. Caddy, which every environment shares, is updated by
production alone.

A value that is public and belongs to an environment goes in its
`settings.env`; a secret goes on the server only (below). A new variable of a
Compose file that is neither is written by `stage_files`.

Why: a rollback brings back the limits and the configuration that version ran
with, and a deploy cannot change the script that checks deploys.

```env
# deploy/production/settings.env
PRODUCTION_URL=https://new.lecafedetoulouse.fr
```

## What the server keeps

Under `/srv/cafe`, readable by root only:

| Path                                   | Content                                                                            |
| -------------------------------------- | ---------------------------------------------------------------------------------- |
| `secrets/<environment>.env`            | the environment's secrets, written by hand                                         |
| `secrets/preproduction-password`       | the hash of pre-production's password                                              |
| `production/compose.yml`, `.env`       | what runs now; `.env` and `secrets.env` hold a copy of the secrets                 |
| `production/images/`                   | the uploaded images, `/images` in the app (`IMAGES_DIR`), owned by uid 1000        |
| `production/dumps/`                    | `before-migration-<date>-<commit>.dump`, the last 5; `nightly-<date>.dump`, 7 days |
| `production/history`                   | a line per successful deploy: its date and commit                                  |
| `production/healthy/`                  | the files of the last healthy version, its secrets included                        |
| `production/files`                     | the names of the files a deploy replaces: `compose.yml`, `.env`…                   |
| `production/unfinished-migration`      | only after a migration neither finished nor undone: the dump from before it        |
| `production/deploy.log`                | the details of the last deploy                                                     |
| `preproduction/`                       | the same as `production/`, only while there is a pre-production                    |
| `preproduction/release`                | the branch whose copy is complete                                                  |
| `caddy/`                               | Caddy's `compose.yml` and `config/`                                                |
| `repo.git/`, `staging/`, `deploy.lock` | the deploy's own                                                                   |

The databases are the volumes `cafe-production_db-data` and
`cafe-preproduction_db-data`, Caddy's certificates are
`cafe-caddy_data`. The last 3 images deployed in each environment stay; only tags of the app's own
repository are ever removed.

A secrets file needs `BETTER_AUTH_SECRET` and `POSTGRES_PASSWORD`
(`openssl rand -hex 32`: it goes in a URL), and takes the optional variables of
`src/platform/env.server.ts`. `APP_ENV`, `SITE_URL`, `DB_URL`, `AUTH_SIGN_UP` and
`IMAGES_DIR` are set by the Compose file, which wins.

Why: everything a rebuilt server needs is one directory and one volume.

```sh
cd /srv/cafe/production
docker compose logs app
docker compose exec db psql -U app
```

## Only Caddy publishes ports

Never add `ports` to a service of `deploy/` other than Caddy. The app is reached
by its alias on the network Caddy shares, `production-app` or `preproduction-app`.

Why: Docker's published ports go around the firewall, and the app trusts
`X-Real-IP`, which Caddy alone overwrites.

Check: `deploy/test/ordinary.test.ts`.

## `deploy/setup.sh` prepares the server, and changes nothing twice

`sudo deploy/setup.sh <user> <user's public key file> <deploy public key file>`,
from a copy of `deploy/` on the server, turns a new Debian into one ready for a
deploy, and applies later changes. When and how to run it: `docs/deployment.md`.
Every step compares with what is there before it writes, calls `changed` when it
wrote, and must leave a second run saying `Nothing changed`.

Never close a way in to the server before the key that replaces it has opened a
session, and never reload SSH before `sshd -t` accepts its settings. What goes on
the server is a file of `deploy/server/`, unless it holds the user's name or the
version of Debian.

It is not tested in CI. After a change, run it twice in a throwaway Debian
container with systemd, never on your machine: it changes users, SSH and the
firewall.

Why: the server can be rebuilt from the repo, and a run on a server in use is safe.

| Installed on the server                                                                   | From                                      |
| ----------------------------------------------------------------------------------------- | ----------------------------------------- |
| `/usr/local/lib/cafe/deploy.sh`                                                           | `deploy/deploy.sh`                        |
| `/usr/local/lib/cafe/{remote,nightly-dump}.sh`                                            | `deploy/server/`                          |
| `/etc/systemd/system/cafe-nightly-dump.{service,timer}`                                   | `deploy/server/`                          |
| `/etc/apt/apt.conf.d/52cafe`                                                              | `deploy/server/unattended-upgrades.conf`  |
| `/srv/cafe/secrets/<environment>.env`, once                                               | `deploy/server/<environment>.env.example` |
| `/etc/ssh/sshd_config.d/00-cafe.conf`, `/etc/ssh/cafe-deploy-keys`, `/etc/sudoers.d/cafe` | the script                                |

An example of secrets has names only. A new secret is added to it, and by hand to
the server's file, which the script never replaces.

## GitHub deploys the last commit of a branch, once its CI has passed

In `ci.yml`, a push on `main` or `release/*` goes through `ci`, `publish`, then
`deploy`, which runs `deploy/github.sh deploy`: it asks the server, over SSH, for
the pushed commit. A deploy that is refused or fails turns the run red, and GitHub
sends an email. `redeploy.yml`, by hand, asks for an old commit of `main`.

- The deploy is a job of the pushed commit's own run, never a `workflow_run`: that
  one runs on the default branch, whatever was pushed, so the Environment's limit
  to `main` and `release/*` would mean nothing.
- Every job that talks to the server has the same `concurrency`: group `deploy`,
  `queue: max`, no `cancel-in-progress`. Without `queue: max`, GitHub cancels the
  deploy that waits when a third one comes, production's included.
- CI can finish for a newer commit first. `github.sh deploy` skips a commit that is
  no longer the last of its branch, with a warning on a green run: the newer commit
  has a run of its own. If that one fails, nothing is deployed until it is fixed or
  the older one is asked for with `redeploy.yml`.
- `remove-preproduction` runs only once production's deploy succeeded, and does
  something only if the commit is the merge into `main` of a `release/*` branch of
  this repo. A failure there does not touch the `deploy` job.
- Such a job names the Environment `server` and has
  `if: vars.DEPLOY_ENABLED == 'true'`, or needs one that does. An Environment that
  does not exist is created by the job that names it, without any limit.
- Never print what ssh writes, use `ssh -v` or `set -x`, or fetch the host key while
  running (`ssh-keyscan`). GitHub masks the exact value of a secret, not the address
  behind a host name. An input goes through `env`, never into a script with `${{ }}`.

Why: the logs are public, and whoever holds the key can deploy.

Check: `deploy/test/github.test.ts`, for `github.sh`; the workflows have no check.
Run actionlint on a change. Its 1.7.12 does not know `queue`, and that is its only
error:

```sh
docker run --rm -v "$PWD:/repo:ro" -w /repo rhysd/actionlint:1.7.12
```

## `deploy` can ask for the actions of `remote.sh`, and nothing else

GitHub Actions logs in as `deploy`. Whatever it asks for, sshd runs
`deploy/server/remote.sh`, as root through the one `sudo` rule `deploy` has, with
the request as its only argument. An action is a branch of `main`, whose pattern
matches the whole request and spells out each argument. Never evaluate the
request, split it, or pass on a part no pattern matched.

Why: whoever steals the key can deploy a commit of `main` or of a release, and
remove pre-production, no more.

```sh
if [[ "$request" =~ ^deploy\ (production|preproduction)\ ([0-9a-f]{40})$ ]]; then
  run "$scripts/deploy.sh" "${BASH_REMATCH[1]}" "${BASH_REMATCH[2]}"
```

Check: `deploy/test/remote.test.ts`.

## A dump every night

At 3:00, `nightly-dump.sh` writes `production/dumps/nightly-<date>.dump`, then
removes those of more than 7 days. It holds `deploy.lock`, as a deploy does, and
waits 30 minutes at most for it. A failure removes nothing and is tried again twice.

Why: it is what OVH's daily backup copies, and a half-written or missing dump must
never cost an older one.

Check: `deploy/test/nightly-dump.test.ts`, which also restores one with the
commands of `docs/deployment.md`.
