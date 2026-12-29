# Deploy decisions

Why the code does what its names cannot say, by file.

- `deploy/deploy.sh`:
  - Pending migrations are looked for while the previous app still runs: an
    unreachable database or a missing variable then stops nothing, and a deploy
    without migration is shorter.
  - `up --no-recreate db` first, `up db` once the app is stopped: a new Postgres
    image restarts the database, which must not happen under a running app.
  - The lock is held by the script's open file, so it ends with the script,
    however it ends. Git's background maintenance is off: it would inherit it.
  - An image already on the server is not pulled again: a commit's tag never
    changes, and going back to one must not depend on the registry.
  - It writes the `.env` rather than pass `--env-file`, so that a plain
    `docker compose` in the directory does the right thing.
  - The dump is restored into a second database, which then takes the name of the
    first in one transaction: a damaged dump costs nothing, and no table of the
    failed migration is left. This needs room for the database twice.
  - The restore does not depend on what the migration did: comparing the list of
    migrations would miss one that committed, then failed.
  - `healthy/` is written once a version is healthy, rather than read back from
    git: the secrets may be what broke the deploy, and a deploy that was killed
    leaves its own files in `production/`.
  - Commands run in the background and in their own session: bash handles a
    signal only between two commands, and Ctrl-C would reach Docker as well.
    Going back ignores signals.
  - A failure after `/health` answered does not go back: visitors may have
    written to the new version, and it works.
  - Pre-production's data is replaced only once production's is dumped and linked,
    and once production's migrations are known to the release: what can fail on
    production's side leaves the previous release running. Then a new volume,
    rather than a database cleaned in place, leaves nothing of the old one.
  - The copy's tokens are cleared by naming their tables, so a renamed one fails
    the deploy; `pg_dump --exclude-table-data` would ignore it.
  - The images are linked after the dump: one deleted in between, a matter of
    seconds, is missing from the copy, and only there. `cp --link` fails on another
    disk rather than copy.
  - `empty_preproduction` spells the environment out, and finds what it removes by
    the exact label Compose puts on it: no argument or variable leads it elsewhere.
    `find` does not follow a link.
  - Pre-production does not go back to the previous release: its data is gone, and
    that release is usually in production.
  - Nothing here looks at Postgres's major version: its image does not start on a
    volume that holds the data of another one, before anything is dumped or migrated,
    and the deploy goes back.
  - The app's container is removed before a migration, and a new version that
    failed once stopped: production's app starts again at boot, even stopped, and
    must not do so on a schema that is not its own.
  - What Docker must stop or remove is listed again until nothing is left
    (`until_none`). `docker stop` can return before `docker ps` forgets the container,
    and Docker answers with an error for what something else is already removing:
    taken for failures, they would leave the site down with nothing wrong.
  - A download has 10 minutes: a connection that hangs would hold the lock, and
    every later deploy with it.
  - Accepted limit: a photo deleted on a new version that then goes back, dump
    restored, has its row again, but not its files. Delete it again.
- `deploy/preproduction/compose.yml`: a file apart from production's, for the two
  to change on their own.
- `deploy/caddy/compose.yml`: the Caddyfile's directory is mounted, and Caddy
  reloads it: recreating Caddy would drop the very requests it holds. A server
  can add a `compose.override.yml` beside the file; the tests do, to publish no
  port.
- `deploy/caddy/Caddyfile`: `lb_try_duration` covers the app's 35 s to stop, a
  short migration and the start. Caddy retries only what never reached the app,
  so a form is never sent twice. `keepalive off`: under a burst, Caddy opens
  connections it does not use at once, and Node's `server.close` waits for them
  until the app's 30 s are over. A connection on the same machine costs nothing.
  The users of pre-production are a file apart, which can be empty: Caddy then
  refuses everyone, where a missing variable would refuse the whole configuration,
  production's site included. The header `X-Robots-Tag` is also on the 401.
- `deploy/production/compose.yml`: `restart: always` starts the app at boot even if
  a deploy had stopped it when the power went, which `unless-stopped` does not.
  Pre-production keeps the latter: it is stopped by hand, to free memory. The background tasks have 30 s
  (`src/platform/shutdown-timeout.ts`), Docker kills after `stop_grace_period`,
  which must stay above. `IMAGES_DIR` is `/images`, a path the image does not
  have, rather than its `/data/images`: without the mount an import fails, where
  the photo would be lost at the next deploy.
- `deploy/test/run.sh`: the tests run in a container, as root like the deploy on
  the server, but the containers they start are the host's: hence a directory
  mounted at the same path on both sides. Cleaning is done from the host, so it
  also happens when that container is killed.
- `deploy/test/server.ts`: a scenario removes its containers and networks when it
  ends, since Docker has about 30 networks for the whole machine. A version is
  made with `docker commit`, which leaves no build cache behind. The image's registry is under `.invalid`, a domain that
  never exists: a missing image fails without reaching anything real.
- `deploy/setup.sh`:
  - The proof that the developer's key works is a login in sshd's log, not a
    look at the file: only that covers the private key, the rights of the home
    directory and the shell. The session the script runs in stays open.
  - The settings of SSH are read back (`sshd -T`): another file of
    `sshd_config.d` could win over them, and `sshd -t` would not say so.
  - `sudo` asks the developer no password: the account has none, and one more
    secret would protect nothing the key does not.
  - `deploy` keeps `/bin/sh`, through which sshd runs the forced command. Its key
    is in `/etc/ssh`, owned by root, so nothing `deploy` runs could change it.
  - Docker comes from Docker's repository, for the versions the deploy tests run
    on. It has no security-only updates, so it is left out of the automatic ones.
- `deploy/server/remote.sh`: a deploy writes to a file that the client follows.
  Were it to write to the connection, a client that leaves would kill it at its
  next line, with the app stopped.
- `deploy/github.sh`:
  - What ssh and the server write on stderr is kept in files and explained, never
    quoted: ssh resolves a host name to an address GitHub does not mask, and `sudo`
    can name the server. `remote.sh` sends all of a deploy's output to stdout.
  - `HostKeyAlias` ties the expected key to a fixed name, so the address is in no
    file and in no comparison.
  - A lost connection fails the job although the deploy goes on: nobody knows how
    it ended.
- `.github/workflows/ci.yml`:
  - `deployment: false`: GitHub would record the commit of a skipped deploy as
    deployed, and for `redeploy.yml` the last commit of `main` instead of the old one.
  - Removing pre-production is a job apart, so another deploy can run in between.
    One release at a time makes that harmless.
- `deploy/server/cafe-nightly-dump.service`: tried again because a dump missed while
  the server was off starts at boot, maybe before Postgres.
