# Images live on the server's disk, and the app serves them

The café publishes photos sent by its team. Decided in "Comment recevoir, redimensionner et servir les images depuis le disque ?" (#22) and "Spec : les Fondations du Café de Toulouse" (#25).

## The decision

- **Three sizes, made on arrival.** `sharp` turns a JPEG, PNG or WebP into WebP files 480, 960 and 1600 px wide, never enlarged, the right way up and without metadata. All three always exist, so a page never asks which ones do. The original is kept, to make other sizes later, and never served: it holds the metadata, GPS position included.
- **Files on disk**, in `IMAGES_DIR/<id>/`, outside the containers. The path follows from the id; the `images` table holds what a query needs.
- **The app serves them**, at `/images/<id>/<width>.webp`, to anyone, kept for a year by the browser. An image never changes: replacing it creates another one, with another URL.
- **Files first, then the row.** The files are written before the transaction that saves the content, which inserts the row; they are erased after the commit that deletes it. A failure leaves files too many, never a broken image.
- **One content per image.** The alternative text belongs to the Feature that shows it.

## Considered Options

- **Caddy reading the disk.** Rejected: the route would differ between local, tests and production.
- **HEIC.** Rejected: `sharp`'s standard binaries do not read it. Phones are expected to send a JPEG instead, to be checked with the upload screen.
- **A library of photos shared between contents.** Left out for now: with one content per image, deleting the content can delete its image.

## Consequences

- An image deleted from the site may stay in the cache of a browser that has seen it.
- A failed save leaves a folder no row knows, which `delete-orphaned-images` cleans up.
- Backups and pre-production's copy must take the folder with the database.
- A second server would need shared storage.
