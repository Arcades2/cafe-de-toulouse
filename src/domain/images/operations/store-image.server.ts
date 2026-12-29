import sharp from "sharp";
import { writeImageFiles } from "@/domain/images/files.server";
import { type ImageWidth, imageWidths } from "@/domain/images/schemas";
import { AppError } from "@/lib/app-error";
import { createOneAtATime } from "@/lib/one-at-a-time";
import { generateId } from "@/platform/db/id";
import { imageFormats } from "@/platform/db/schema/images";
import { log } from "@/platform/logger.server";

sharp.block({ operation: ["VipsForeignLoad"] });
sharp.unblock({
  operation: [
    "VipsForeignLoadJpegBuffer",
    "VipsForeignLoadPngBuffer",
    "VipsForeignLoadWebpBuffer",
  ],
});

export async function storeImage(file: Blob) {
  if (file.size > maxBytes) {
    throw new AppError("images_error_too_heavy");
  }
  const original = Buffer.from(await file.arrayBuffer());
  const { width, height, format } =
    await readHeader(original).catch(refuseUnreadable);
  if (width * height > maxPixels) {
    throw new AppError("images_error_too_large");
  }
  const sizes = await Promise.all(
    imageWidths.map((size) => oneAtATime(() => resize(original, size))),
  ).catch(refuseUnreadable);

  const id = generateId();
  await writeImageFiles(id, { original, sizes });
  return { id, width, height, format };
}

export type StoredImage = Awaited<ReturnType<typeof storeImage>>;

const maxBytes = 15 * 1024 * 1024;
const maxPixels = 50_000_000;
const maxWebpHeight = 16_383; // the most a WebP file can hold

const oneAtATime = createOneAtATime();

async function readHeader(original: Buffer) {
  const metadata = await sharp(original, {
    limitInputPixels: false,
  }).metadata();
  const format = imageFormats.find((known) => known === metadata.format);
  if (format === undefined) {
    throw new Error(`Unsupported format: ${metadata.format}`);
  }
  return { ...metadata.autoOrient, format };
}

async function resize(original: Buffer, width: ImageWidth) {
  const webp = await sharp(original, {
    autoOrient: true,
    failOn: "error",
    limitInputPixels: maxPixels,
  })
    .resize({
      width,
      height: maxWebpHeight,
      fit: "inside",
      withoutEnlargement: true,
    })
    .webp()
    .toBuffer();
  return { width, webp };
}

function refuseUnreadable(error: unknown): never {
  log.warn("images.file_unreadable", {
    reason: error instanceof Error ? error.message : typeof error,
  });
  throw new AppError("images_error_unsupported_format");
}
