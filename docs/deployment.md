# Runbook: the server

What `deploy/setup.sh` and the deploys do not do by themselves. How a deploy
works, and what the server keeps: `docs/conventions/deploy.md`.

This repo is public: never write the server's address, a user name, a key or a
password in it. `<…>` is yours to fill in.

## Order the server

At OVHcloud, in the account kept for the café: a VPS-1 without commitment, on the
latest stable Debian, with the daily backup option and your public SSH key. Then
point the two subdomains (`PRODUCTION_URL` and `PREPRODUCTION_URL`, in the
`settings.env` of `deploy/production/` and `deploy/preproduction/`) to its address:
Caddy asks for their certificates at the first deploy of production.

## First access

OVH gives the address and a first user, `debian`. From the repo, on your machine:

```sh
git fetch
ssh-keygen -t ed25519 -N "" -C deploy -f <deploy key>  # GitHub's key, not yours
scp <your key>.pub debian@<address>:user.pub
scp <deploy key>.pub debian@<address>:deploy.pub
git archive origin/main deploy | ssh debian@<address> tar -x
ssh -t debian@<address> sudo deploy/setup.sh <your user> user.pub deploy.pub
```

The script prepares everything, then asks you to open a session with your key,
from another terminal, before it closes every other way in. If it stops there, SSH
is as it was: fix the key and run it again. Afterwards only `<your user>` and
`deploy` can log in, and `sudo` asks no password.

Run the same commands again, as `<your user>`, to apply a change of `deploy/setup.sh`,
`deploy/deploy.sh` or `deploy/server/`: a deploy never does. The keys given
replace the ones before. It ends on `Nothing changed` when there was nothing to
do.

Security updates of Debian install themselves, and the server reboots at 4:00
when one needs it. Docker's are yours, every few months, since a new version can
break the site and always restarts it:

```sh
sudo apt-get update && sudo apt-get upgrade
```

## Secrets

```sh
sudo nano /srv/cafe/secrets/production.env
sudo nano /srv/cafe/secrets/preproduction.env
```

The files say what each variable is. Copy them to your password manager: nothing
else has it, and a rebuilt server needs the same values. A change takes effect at
the next deploy, except `POSTGRES_PASSWORD`, which Postgres reads only when it
creates its database: change it there first
(`docker compose exec db psql -U app -c '\password'`), then deploy. If that deploy
fails, the previous version comes back with the old password: change it back.

The first deploy, or any deploy by hand:

```sh
sudo /usr/local/lib/cafe/deploy.sh production <full commit SHA of main>
```

## GitHub

Until this is done, the `deploy` jobs are skipped and CI stays green. In the
repo's Settings, **in this order**:

1. **Environments** > New environment, named `server`:
   - Deployment branches and tags: **Selected branches and tags**, then two rules of
     type Branch, `main` and `release/*`;
   - untick **Allow administrators to bypass configured protection rules**;
   - no required reviewer and no wait timer: a deploy would wait for them.
2. In that Environment, three **Environment secrets**, never repository ones, which
   every branch could read:

   | Secret            | Value                                                                   |
   | ----------------- | ----------------------------------------------------------------------- |
   | `DEPLOY_HOST`     | the server's IP address, alone                                          |
   | `DEPLOY_HOST_KEY` | the line of `/etc/ssh/ssh_host_ed25519_key.pub`, read on the server     |
   | `DEPLOY_SSH_KEY`  | the whole file `<deploy key>`, made at the first access, without `.pub` |

   Read the host key in the session you already trust, not with `ssh-keyscan`. Then
   delete `<deploy key>` from your machine and keep its `.pub`, which `setup.sh` takes
   again. To replace the key, run `setup.sh` with a new one, then change the secret.
3. Once `ci` has published a first image, from `main` or a release, make the package
   public: your profile > **Packages** > `cafe-de-toulouse` > Package settings > Change
   visibility. GitHub creates it private, and the server downloads it without an
   account.
4. After the first merge into `main`, deploy that commit by hand (above).
   Pre-production needs production first.
5. **Secrets and variables** > Actions > Variables > New repository variable:
   `DEPLOY_ENABLED`, value `true`. It must be the repo's, not the Environment's. From
   then on each push on `main` and `release/*` is deployed. Any other value stops that.
6. In your own GitHub settings, **Notifications** > Actions: email, for failed
   workflows only. The email goes to whoever pushed or merged.

Never create `DEPLOY_ENABLED` before the Environment: the first job would create it
itself, open to every branch. Delete and create it again if that happened.

When a deploy fails, its last lines say why. Run it again with **Re-run failed
jobs**. A warning `Not deployed` on a green run means a newer commit took its place.
If only `remove-preproduction` failed, production is deployed: run that job again,
unless another release is already in pre-production, which it would remove.
After a warning on the merge of a release, remove pre-production by hand (below).

## First admin

Public sign-up is closed. Once production runs:

```sh
sudo -i
cd /srv/cafe/production
docker compose run --rm app node server/commands/create-admin.mjs <email> "<name>"
```

It asks for the password twice, without showing it, and refuses an address that
already has an account. The address counts as verified.

## Pre-production

A push on `release/*` starts it at `PREPRODUCTION_URL`, with a copy of production's
data. Production must have been deployed once. Everything below is in `sudo -i`.

**Its password**, one for the whole team, with the user `cafe`. Make it long, since
nothing limits the attempts. Only its hash is stored:

```sh
cd /srv/cafe/caddy
read -rsp "Password: " password
docker compose exec -T caddy caddy hash-password <<<"$password" \
  >/srv/cafe/secrets/preproduction-password
unset password
```

Caddy takes it at the next deploy of production; to have it now, deploy again the
commit that runs, the last line of `/srv/cafe/production/history`. Until then nobody
can open pre-production. The site itself has its own accounts, copied from
production; while production has none, sign in as `admin@example.com`, `admin
password`.

**Stop it**, to free memory, and start it again, data kept:

```sh
cd /srv/cafe/preproduction
docker compose stop
docker compose up --detach --wait
```

A deploy starts it too.

**Start again from a new copy**: remove it, then deploy the release's commit.
What was entered in pre-production is lost. This is also the way out when a
migration already applied there was changed.

```sh
tail -n 1 /srv/cafe/preproduction/history  # the commit, to note first
/usr/local/lib/cafe/deploy.sh remove preproduction
/usr/local/lib/cafe/deploy.sh preproduction <full commit SHA of the release>
```

**Remove it**, once the release is live: `deploy.sh remove preproduction` alone. It
deletes its database, images and dumps, never production's. If it fails, run it again.

## Restore a dump

`/srv/cafe/production/dumps/` holds a dump per night (`nightly-…`, 7 days) and one
per migration (`before-migration-…`, the last 5). Restoring loses everything written since:
first take a dump of the present, `sudo /usr/local/lib/cafe/nightly-dump.sh`.

Then, in `sudo -i`, with no deploy under way:

```sh
cd /srv/cafe/production
docker compose stop app
docker compose exec -T db dropdb -U app --force app
docker compose exec -T db createdb -U app app
docker compose exec -T db pg_restore -U app -d app --exit-on-error < <file>
docker compose run --rm --no-deps -T app node server/commands/migrate.mjs
docker compose up --detach --wait app
rm -f unfinished-migration  # left by a deploy that could not go back
```

`migrate` brings an older dump up to the version that runs. To return to an older
version as well, stop before `migrate` and deploy its commit.

**Images**: restore the database first, always. Only then may you run
`delete-orphaned-images`: it deletes the photos the database does not know, so
on an empty or older database it deletes real ones. Photos deleted since the dump
are not in it: they come from the server's backup.

Restoring OVH's daily backup is **not written yet**: it depends on what that
backup holds, which is still to be tried (#38).

## Rebuild the server

1. Order a server and prepare it (above). Fill the secrets from your password manager.
2. Point the subdomain to it, then deploy the commit of `main` that ran.
3. Copy the latest dump and `/srv/cafe/production/images/` from the old server or
   its backup, keeping owners and dates (`rsync -a`, as root).
4. Restore the dump. Do not run `delete-orphaned-images` before.
5. Check the site: sign in, look at a photo. In GitHub, change `DEPLOY_HOST`,
   `DEPLOY_HOST_KEY`, and `DEPLOY_SSH_KEY` if the key is new.

## Return to an older version

A deploy that fails goes back to the previous version by itself. Its last line
says what runs, and names the dump if there is one; the details are in
`/srv/cafe/production/deploy.log`. When it says `Going back failed`, the site is
down: deploy a good commit, or restore that dump.

To undo a bug found later, deploy the older commit of `main`: in GitHub, Actions >
**redeploy** > Run workflow, on `main`, with the full SHA of a commit that `ci`
deployed from `main`. The next merge into `main` deploys the newer code again. It is
refused, and nothing stops, if a migration was applied since: an old version on a
newer schema breaks. Then fix it with a hotfix.
Restoring the dump taken before the migration is the last resort: it loses what
was written since.

## Move to a new major version of Postgres

The data of a major version cannot be read by the next one, which starts on an
empty database beside it, in the same volume. Not tried yet: try it in
pre-production first.

1. Change the image in `docker-compose.yml`, `deploy/production/compose.yml` and
   `deploy/preproduction/compose.yml`, in one PR.
2. Just before its merge into `main`, stop the app and dump, in `sudo -i`:
   `cd /srv/cafe/production && docker compose stop app && /usr/local/lib/cafe/nightly-dump.sh`.
3. Merge. Once deployed, the site answers with an empty database: restore the dump
   at once.
4. Weeks later, delete the old version's folder of the volume `cafe-production_db-data`.

## When something is wrong

```sh
systemctl list-timers cafe-nightly-dump.timer
journalctl -u cafe-nightly-dump      # the nightly dumps
journalctl -t cafe-remote            # the deploys GitHub asked for
sudo ufw status                      # 22, 80 and 443 only
cd /srv/cafe/production && docker compose logs app   # in sudo -i
```
