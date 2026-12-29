import { existsSync } from "node:fs";
import { link, mkdir, readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import * as v from "valibot";
import { describe, expect } from "vitest";
import { readImageFile } from "@/domain/images/files.server";
import { createImage } from "@/domain/images/operations/create-image.server";
import { deleteImage } from "@/domain/images/operations/delete-image.server";
import { storeImage } from "@/domain/images/operations/store-image.server";
import { imageTargetSchema } from "@/domain/images/schemas";
import { createBackgroundTasks } from "@/platform/background.server";
import type { Tx } from "@/platform/db/database.server";
import { images } from "@/platform/db/schema/images";
import { createTransactionRunner } from "@/platform/db/transaction.server";
import { env } from "@/platform/env.server";
import { log } from "@/platform/logger.server";
import { collectAfterCommit } from "@/test/after-commit";
import { test } from "@/test/database";
import { plainImage } from "@/test/image-files";

describe("deleteImage", () => {
  test("deletes the row at once and the files after the commit", async ({
    tx,
  }) => {
    const image = await saveImage(tx);
    const other = await saveImage(tx);
    const { afterCommit, commit } = collectAfterCommit();

    await deleteImage(tx, afterCommit, target(image.id));

    expect(await tx.select().from(images)).toEqual([other]);
    expect(await readdir(directoryOf(image))).toHaveLength(4);

    await commit();

    expect(existsSync(directoryOf(image))).toBe(false);
    expect(await readImageFile(image.id, "480")).toBeNull();
    expect(await readdir(directoryOf(other))).toHaveLength(4);
  });

  test("leaves the row and the files when the transaction fails", async ({
    tx,
  }) => {
    const image = await saveImage(tx);
    const background = createBackgroundTasks();
    const runInTransaction = createTransactionRunner(
      (fn) => tx.transaction(fn),
      { background: background.run, log },
    );

    const deleting = runInTransaction(async (savepoint, afterCommit) => {
      await deleteImage(savepoint, afterCommit, target(image.id));
      throw new Error("The content could not be deleted.");
    });

    await expect(deleting).rejects.toThrow("The content could not be deleted.");
    await background.settled({ timeoutMs: 1000 });
    expect(
      await tx.select().from(images).where(eq(images.id, image.id)),
    ).toEqual([image]);
    expect(await readdir(directoryOf(image))).toHaveLength(4);
    expect(await readImageFile(image.id, "480")).not.toBeNull();
  });

  test("deletes the files of an id given in capitals", async ({ tx }) => {
    const image = await saveImage(tx);
    const { afterCommit, commit } = collectAfterCommit();

    await deleteImage(tx, afterCommit, target(image.id.toUpperCase()));
    await commit();

    expect(existsSync(directoryOf(image))).toBe(false);
  });

  test("refuses an unknown image and touches no file", async ({ tx }) => {
    const { id } = await storeImage(await photo());
    const { afterCommit, effects } = collectAfterCommit();

    await expect(
      deleteImage(tx, afterCommit, target(id)),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(effects).toEqual([]);
    expect(await readdir(join(env.IMAGES_DIR, id))).toHaveLength(4);
  });

  test("succeeds when the files are already gone", async ({ tx }) => {
    const [image] = await tx
      .insert(images)
      .values({ width: 1, height: 1, format: "png" })
      .returning();
    const { afterCommit, commit } = collectAfterCommit();

    await deleteImage(tx, afterCommit, target(image?.id ?? ""));

    await expect(commit()).resolves.toBeDefined();
    expect(await tx.select().from(images)).toEqual([]);
  });

  test("leaves a hard-link copy of the files whole", async ({ tx }) => {
    const image = await saveImage(tx);
    const original = await readFile(join(directoryOf(image), "original"));
    const copy = join(env.IMAGES_DIR, "copy");
    await mkdir(copy);
    await link(join(directoryOf(image), "original"), join(copy, "original"));
    const { afterCommit, commit } = collectAfterCommit();

    await deleteImage(tx, afterCommit, target(image.id));
    await commit();

    expect(existsSync(directoryOf(image))).toBe(false);
    expect(await readFile(join(copy, "original"))).toEqual(original);
  });
});

describe("imageTargetSchema", () => {
  test("lets no path through", () => {
    const paths = ["", ".", "..", "outside", "../outside", "/etc"];
    const id = crypto.randomUUID();

    for (const imageId of [...paths, `${id}/..`, `../${id}`, `${id}\n`]) {
      expect(v.is(imageTargetSchema, { imageId })).toBe(false);
    }
    expect(v.is(imageTargetSchema, { imageId: id })).toBe(true);
  });
});

function target(imageId: string) {
  return v.parse(imageTargetSchema, { imageId });
}

async function photo() {
  return new Blob([await plainImage().jpeg().toBuffer()]);
}

async function saveImage(tx: Tx) {
  return createImage(tx, await storeImage(await photo()));
}

function directoryOf({ id }: { id: string }) {
  return join(env.IMAGES_DIR, id);
}
