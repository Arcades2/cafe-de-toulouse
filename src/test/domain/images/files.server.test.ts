import { describe, expect, test } from "vitest";
import { readImageFile } from "@/domain/images/files.server";
import { storeImage } from "@/domain/images/operations/store-image.server";
import { plainImage } from "@/test/image-files";

describe("readImageFile", () => {
  test("reads a size of an image", async () => {
    const { id } = await storeImage(
      new Blob([await plainImage().jpeg().toBuffer()]),
    );

    expect((await readImageFile(id, "480"))?.toString("latin1", 8, 12)).toBe(
      "WEBP",
    );
  });

  test("finds neither the original, nor another width, nor a path", async () => {
    const { id } = await storeImage(
      new Blob([await plainImage().jpeg().toBuffer()]),
    );

    const found = await Promise.all([
      readImageFile(id, "original"),
      readImageFile(id, "481"),
      readImageFile(id, "0480"),
      readImageFile(id, "../480"),
      readImageFile(`../${id}`, "480"),
      readImageFile(`${id}/../${id}`, "480"),
      readImageFile("not-a-uuid", "480"),
      readImageFile(crypto.randomUUID(), "480"),
    ]);

    expect(found).toEqual(found.map(() => null));
  });
});
