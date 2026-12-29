import {
  lstat,
  mkdir,
  readdir,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";
import * as v from "valibot";
import { env } from "@/platform/env.server";
import { type ImageWidth, imageFileSchema, imageIdSchema } from "./schemas";

export async function writeImageFiles(
  id: string,
  { original, sizes }: ImageFiles,
) {
  const directory = imageDirectory(id);
  await mkdir(directory, { recursive: true });
  await Promise.all([
    writeFile(join(directory, "original"), original, { flush: true }),
    ...sizes.map(({ width, webp }) =>
      writeFile(join(directory, `${width}.webp`), webp, { flush: true }),
    ),
  ]);
}

export async function readImageFile(id: string, width: string) {
  if (!v.is(imageFileSchema, { id, width })) {
    return null;
  }
  try {
    return await readFile(join(imageDirectory(id), `${width}.webp`));
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      return null;
    }
    throw error;
  }
}

export async function deleteImageFiles(id: string) {
  await rm(imageDirectory(id), { recursive: true, force: true });
}

export async function hasImageFiles(id: string) {
  const names = await readdir(env.IMAGES_DIR);
  return names.includes(id);
}

export async function listImageDirectories({ before }: { before: Date }) {
  const names = await readdir(env.IMAGES_DIR);
  const ids = names.filter((name) => v.is(imageIdSchema, name));
  const entries = await Promise.all(
    ids.map(async (id) => ({ id, stats: await lstat(imageDirectory(id)) })),
  );
  return entries
    .filter(({ stats }) => stats.isDirectory() && stats.mtime < before)
    .map(({ id }) => id);
}

function imageDirectory(id: string) {
  return join(env.IMAGES_DIR, v.parse(imageIdSchema, id));
}

type ImageFiles = {
  original: Uint8Array;
  sizes: Array<{ width: ImageWidth; webp: Uint8Array }>;
};
