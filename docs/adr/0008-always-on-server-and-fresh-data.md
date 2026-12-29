# The app and its database stay on, on one server, and every visit reads fresh data

Supersedes [ADR 0007](0007-cdn-cache-purged-by-every-mutation.md).

ADR 0007 cached public pages because Netlify bills the database for the time it is awake. The café needs a site that answers at any hour, costs little and shows at once what the team has just changed. A database that never sleeps removes the reason for the cache, and with it the purge after every write. Decided in "Cartographier les Fondations" (#13) and "Spec : les Fondations du Café de Toulouse" (#25).

## The decision

- **One server.** The app, Postgres and the images run on one OVHcloud VPS (VPS-1), with Docker Compose, behind Caddy. GitHub Actions builds the app's image; the server never builds.
- **Always on.** Neither the app nor the database sleeps, and the price does not depend on the number of visits: about 80 € a year, tax and daily backup included.
- **No page cache.** Every visit renders from the database, so a change shows on the next request, for everyone. No CDN stands in front of the app, and no write has anything to purge. `runInTransaction` only commits, then runs the `afterCommit` effects (ADR 0004).

Two caches are another matter and stay. The browser's query cache belongs to one visitor's open page, and by default a mutation of that visitor refreshes it (`docs/conventions/queries.md`). The session is read from its signed cookie for up to 5 minutes (`docs/conventions/permissions.md`).

The cache is gone with this ADR; the move from Netlify to the server is delivered by the other tickets of #25.

## Considered Options

Yearly prices, tax included, read in December 2026.

- **Netlify with an always-on database.** Rejected: about 718 €, and the app itself would still have cold starts.
- **Clever Cloud.** Rejected: less upkeep, but about 163 € for production alone.
- **Cloud Run and Cloud SQL.** Rejected: more expensive, with a bill that is hard to cap.
- **Coolify on the VPS.** Rejected: too much memory for a single app.

## Consequences

- The developer maintains the server: updates, access, backups, monitoring.
- One server means no failover: when it is down, so is the site. Rare outages are accepted.
- OVHcloud's backup is daily, kept 7 days in the same data centre: up to 24 hours of entries can be lost.
- Every visit costs a render and its queries. If traffic ever makes that too slow, caching comes back as a new decision, not as a header added to one page.
