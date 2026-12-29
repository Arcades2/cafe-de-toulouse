import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import * as v from "valibot";
import { env } from "@/platform/env.server";
import { type ImageWidth, imageFileSchema } from "./schemas";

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

export function imageDirectory(id: string) {
  return join(env.IMAGES_DIR, id);
}

type ImageFiles = {
  original: Uint8Array;
  sizes: Array<{ width: ImageWidth; webp: Uint8Array }>;
};
