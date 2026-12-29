import { readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import pg from "pg";

const url = new URL(process.env.DB_URL ?? "");
if (url.hostname !== "db") {
  throw new Error(
    `Refusing to reset a database outside compose: ${url.hostname}`,
  );
}
const imagesDirectory = process.env.IMAGES_DIR;
if (!imagesDirectory) {
  throw new Error("IMAGES_DIR is not set.");
}
const database = url.pathname.slice(1);

url.pathname = "/postgres";
const client = new pg.Client({ connectionString: url.toString() });
await client.connect();
try {
  await client.query(`drop database if exists "${database}" with (force)`);
  await client.query(`create database "${database}"`);
} finally {
  await client.end();
}

const images = await readdir(imagesDirectory);
await Promise.all(
  images.map((image) => rm(join(imagesDirectory, image), { recursive: true })),
);
