import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { describe, expect } from "vitest";
import { createImage } from "@/domain/images/operations/create-image.server";
import { storeImage } from "@/domain/images/operations/store-image.server";
import { images } from "@/platform/db/schema/images";
import { env } from "@/platform/env.server";
import { test } from "@/test/database";
import { sidewaysPhoto } from "@/test/image-files";

describe("createImage", () => {
  test("records the image as it is shown, its format and its date", async ({
    tx,
  }) => {
    const stored = await storeImage(await sidewaysPhoto());

    await createImage(tx, stored);

    expect(await tx.select().from(images)).toEqual([
      {
        id: stored.id,
        width: 1000,
        height: 2000,
        format: "jpeg",
        createdAt: expect.any(Date),
      },
    ]);
  });

  test("leaves no row when the transaction fails, only files", async ({
    tx,
  }) => {
    const stored = await storeImage(await sidewaysPhoto());

    const saving = tx.transaction(async (savepoint) => {
      await createImage(savepoint, stored);
      throw new Error("The content could not be saved.");
    });

    await expect(saving).rejects.toThrow("The content could not be saved.");
    expect(
      await tx.select().from(images).where(eq(images.id, stored.id)),
    ).toEqual([]);
    expect(await readdir(join(env.IMAGES_DIR, stored.id))).toHaveLength(4);
  });
});
