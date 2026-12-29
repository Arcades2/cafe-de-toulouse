import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import sharp, { type Sharp } from "sharp";
import { describe, expect, test, vi } from "vitest";
import {
  type StoredImage,
  storeImage,
} from "@/domain/images/operations/store-image.server";
import { env } from "@/platform/env.server";
import {
  plainImage,
  pngWithoutPixels,
  sidewaysPhoto,
} from "@/test/image-files";

describe("storeImage", () => {
  test.each(["jpeg", "png", "webp"] as const)(
    "recognizes a %s by its content",
    async (format) => {
      const image = await storeImage(
        new Blob([await plainImage().toFormat(format).toBuffer()], {
          type: "text/plain",
        }),
      );

      expect(image).toMatchObject({ width: 2000, height: 1000, format });
    },
  );

  test("writes three WebP sizes and keeps the original as it came", async () => {
    const sent = await plainImage().jpeg().toBuffer();

    const image = await storeImage(new Blob([sent]));

    expect((await readdir(directoryOf(image))).sort()).toEqual([
      "1600.webp",
      "480.webp",
      "960.webp",
      "original",
    ]);
    expect(await describeSize(image, 480)).toEqual(["webp", 480, 240]);
    expect(await describeSize(image, 960)).toEqual(["webp", 960, 480]);
    expect(await describeSize(image, 1600)).toEqual(["webp", 1600, 800]);
    expect(await readStored(image, "original")).toEqual(sent);
  });

  test("never enlarges a small image, and still writes the three files", async () => {
    const image = await storeImage(
      new Blob([
        await plainImage({ width: 600, height: 300 }).png().toBuffer(),
      ]),
    );

    expect(await describeSize(image, 480)).toEqual(["webp", 480, 240]);
    expect(await describeSize(image, 960)).toEqual(["webp", 600, 300]);
    expect(await describeSize(image, 1600)).toEqual(["webp", 600, 300]);
  });

  test("shrinks a very tall image to the height WebP can hold", async () => {
    const image = await storeImage(
      new Blob([
        await plainImage({ width: 160, height: 20_000 }).png().toBuffer(),
      ]),
    );

    expect(image).toMatchObject({ width: 160, height: 20_000 });
    expect(await describeSize(image, 1600)).toEqual(["webp", 131, 16_383]);
  });

  test("shows a sideways photo the right way up", async () => {
    const image = await storeImage(await sidewaysPhoto());

    expect(image).toMatchObject({ width: 1000, height: 2000 });
    expect(await describeSize(image, 480)).toEqual(["webp", 480, 960]);
    const { data } = await sharp(await readStored(image, "480.webp"))
      .raw()
      .toBuffer({ resolveWithObject: true });
    const [topRed = 0, , topBlue = 0] = data;
    const [bottomRed = 0, , bottomBlue = 0] = data.subarray(-3);
    expect(topRed).toBeGreaterThan(topBlue);
    expect(bottomBlue).toBeGreaterThan(bottomRed);
  });

  test("leaves no EXIF, GPS, XMP or color profile in the three sizes", async () => {
    const photo = await sidewaysPhoto();
    const sent = Buffer.from(await photo.arrayBuffer());
    expect(await sharp(sent).metadata()).toMatchObject({
      exif: expect.any(Buffer),
      xmp: expect.any(Buffer),
      icc: expect.any(Buffer),
    });
    expect(sent.includes("Private camera")).toBe(true);

    const image = await storeImage(photo);

    const sizes = await Promise.all(
      ["480.webp", "960.webp", "1600.webp"].map((file) =>
        readStored(image, file),
      ),
    );
    for (const size of sizes) {
      expect(riffChunks(size)).toEqual(["VP8 "]);
      expect(size.includes("Private")).toBe(false);
    }
  });

  test("accepts a JPEG whose defect does not touch its pixels", async () => {
    const jpeg = await plainImage().jpeg().toBuffer();
    const frame = jpeg.indexOf(Buffer.from("ffc0", "hex"));
    const photo = new Blob([
      jpeg.subarray(0, frame),
      Buffer.from([1, 2, 3]),
      jpeg.subarray(frame),
    ]);

    await expect(storeImage(photo)).resolves.toMatchObject({ format: "jpeg" });
  });

  test("refuses a file of more than 15 MB without reading it", async () => {
    const heavy = new Blob([Buffer.alloc(15 * 1024 * 1024 + 1)]);

    await expect(storeImage(heavy)).rejects.toMatchObject({
      code: "images_error_too_heavy",
    });
  });

  test("accepts a file of exactly 15 MB", async () => {
    const jpeg = await plainImage().jpeg().toBuffer();
    const padding = Buffer.alloc(15 * 1024 * 1024 - jpeg.length);

    await expect(storeImage(new Blob([jpeg, padding]))).resolves.toMatchObject({
      format: "jpeg",
    });
  });

  test("accepts 50 megapixels and refuses more", async () => {
    const atTheLimit = plainImage({ width: 10_000, height: 5000 });
    const overIt = plainImage({ width: 10_000, height: 5001 });

    await expect(
      storeImage(new Blob([await atTheLimit.jpeg().toBuffer()])),
    ).resolves.toMatchObject({ width: 10_000, height: 5000 });
    await expect(
      storeImage(new Blob([await overIt.jpeg().toBuffer()])),
    ).rejects.toMatchObject({ code: "images_error_too_large" });
  });

  test("refuses a decompression bomb on its header, before it decodes it", async () => {
    const bomb = pngWithoutPixels({ width: 50_000, height: 50_000 });
    const sameWithSmallHeader = pngWithoutPixels({ width: 500, height: 500 });

    await expect(storeImage(bomb)).rejects.toMatchObject({
      code: "images_error_too_large",
    });
    await expect(storeImage(sameWithSmallHeader)).rejects.toMatchObject({
      code: "images_error_unsupported_format",
    });
  });

  test("refuses any other format, whatever the file claims to be", async () => {
    const others = [
      await plainImage().gif().toBuffer(),
      await plainImage().tiff().toBuffer(),
      await plainImage({ width: 64, height: 64 }).avif().toBuffer(),
      Buffer.from(
        '<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>',
      ),
      Buffer.from("%PDF-1.7"),
      Buffer.alloc(0),
    ];

    const refusals = await Promise.allSettled(
      others.map((bytes) =>
        storeImage(new Blob([bytes], { type: "image/jpeg" })),
      ),
    );

    expect(
      refusals.map((refusal) =>
        refusal.status === "rejected" ? refusal.reason.code : refusal.value,
      ),
    ).toEqual(others.map(() => "images_error_unsupported_format"));
  });

  test("refuses a truncated image and leaves no file of it", async () => {
    const before = await readdir(env.IMAGES_DIR);
    const jpeg = await plainImage().jpeg().toBuffer();

    await expect(
      storeImage(new Blob([jpeg.subarray(0, jpeg.length / 2)])),
    ).rejects.toMatchObject({ code: "images_error_unsupported_format" });
    expect(await readdir(env.IMAGES_DIR)).toEqual(before);
  });

  test("resizes one image at a time", async () => {
    const files = await Promise.all(
      [1, 2, 3, 4].map(() => plainImage().jpeg().toBuffer()),
    );
    const { toBuffer } = sharp.prototype;
    let running = 0;
    let mostAtOnce = 0;
    const spy = vi
      .spyOn(sharp.prototype, "toBuffer")
      .mockImplementation(async function (this: Sharp) {
        running += 1;
        mostAtOnce = Math.max(mostAtOnce, running);
        try {
          return await toBuffer.call(this);
        } finally {
          running -= 1;
        }
      });

    await Promise.all(files.map((file) => storeImage(new Blob([file]))));

    spy.mockRestore();
    expect(mostAtOnce).toBe(1);
  });
});

function directoryOf({ id }: StoredImage) {
  return join(env.IMAGES_DIR, id);
}

function readStored(image: StoredImage, file: string) {
  return readFile(join(directoryOf(image), file));
}

async function describeSize(image: StoredImage, width: number) {
  const size = await sharp(await readStored(image, `${width}.webp`)).metadata();
  return [size.format, size.width, size.height];
}

function riffChunks(webp: Buffer, offset = 12): Array<string> {
  if (offset >= webp.length) {
    return [];
  }
  const length = webp.readUInt32LE(offset + 4);
  return [
    webp.toString("latin1", offset, offset + 4),
    ...riffChunks(webp, offset + 8 + length + (length % 2)),
  ];
}
