import {
  chmod,
  link,
  lutimes,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  symlink,
  utimes,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect } from "vitest";
import { createImage } from "@/domain/images/operations/create-image.server";
import { deleteOrphanedImages } from "@/domain/images/operations/delete-orphaned-images.server";
import { storeImage } from "@/domain/images/operations/store-image.server";
import { createDatabase } from "@/platform/db/database.server";
import { env } from "@/platform/env.server";
import { log } from "@/platform/logger.server";
import { test } from "@/test/database";
import { plainImage } from "@/test/image-files";

beforeEach(async () => {
  const names = await listImagesDirectory();
  await Promise.all(
    names.map((name) => rm(join(env.IMAGES_DIR, name), { recursive: true })),
  );
});

describe("deleteOrphanedImages", () => {
  test("deletes the folder of a failed save, not the one of an image", async ({
    tx,
  }) => {
    const photo = new Blob([await plainImage().jpeg().toBuffer()]);
    const saved = await createImage(tx, await storeImage(photo));
    const orphan = await storeImage(photo);
    await age(saved.id, 25);
    await age(orphan.id, 25);

    const result = await deleteOrphanedImages(tx);

    expect(result).toEqual({ deleted: [orphan.id], failed: [] });
    expect(await listImagesDirectory()).toEqual([saved.id]);
    expect(await readdir(join(env.IMAGES_DIR, saved.id))).toHaveLength(4);
  });

  test("leaves a folder of less than 24 hours", async ({ tx }) => {
    const recent = await createFolder(crypto.randomUUID(), 23.9);
    const old = await createFolder(crypto.randomUUID(), 24.1);

    expect((await deleteOrphanedImages(tx)).deleted).toEqual([old]);
    expect(await listImagesDirectory()).toEqual([recent]);
  });

  test("leaves whatever is not named by a UUID", async ({ tx }) => {
    const id = crypto.randomUUID();
    const names = [
      "lost+found",
      ".hidden",
      `${id}.bak`,
      `copy-${id}`,
      id.replaceAll("-", ""),
    ];
    await Promise.all(names.map((name) => createFolder(name)));
    await mkdir(join(env.IMAGES_DIR, "lost+found", id));
    await age(join("lost+found", id), 48);
    await age("lost+found", 48);

    expect((await deleteOrphanedImages(tx)).deleted).toEqual([]);
    expect(await listImagesDirectory()).toEqual([...names].sort());
    expect(await readdir(join(env.IMAGES_DIR, "lost+found"))).toContain(id);
  });

  test("leaves a file, even named by a UUID", async ({ tx }) => {
    const id = crypto.randomUUID();
    await writeFile(join(env.IMAGES_DIR, id), "content");
    await age(id, 48);

    expect((await deleteOrphanedImages(tx)).deleted).toEqual([]);
    expect(await listImagesDirectory()).toEqual([id]);
  });

  test("leaves a symbolic link and what it points to", async ({ tx }) => {
    const outside = await createOutsideFolder();
    const id = crypto.randomUUID();
    await symlink(outside, join(env.IMAGES_DIR, id));
    await lutimes(join(env.IMAGES_DIR, id), hoursAgo(48), hoursAgo(48));

    expect((await deleteOrphanedImages(tx)).deleted).toEqual([]);
    expect(await listImagesDirectory()).toEqual([id]);
    expect(await readdir(outside)).toEqual(["kept"]);
  });

  test("does not follow a symbolic link inside a folder it deletes", async ({
    tx,
  }) => {
    const outside = await createOutsideFolder();
    const id = await createFolder(crypto.randomUUID());
    await symlink(outside, join(env.IMAGES_DIR, id, "link"));
    await age(id, 48);

    expect((await deleteOrphanedImages(tx)).deleted).toEqual([id]);
    expect(await readdir(outside)).toEqual(["kept"]);
  });

  test("leaves a hard-link copy of the files whole", async ({ tx }) => {
    const id = await createFolder(crypto.randomUUID());
    const copy = join(await createOutsideFolder(), "copy");
    await link(join(env.IMAGES_DIR, id, "original"), copy);

    expect((await deleteOrphanedImages(tx)).deleted).toEqual([id]);
    expect(await readFile(copy, "utf8")).toBe("content");
  });

  test("recognizes the image of a folder named in capitals", async ({ tx }) => {
    const photo = new Blob([await plainImage().jpeg().toBuffer()]);
    const { id } = await createImage(tx, await storeImage(photo));
    const inCapitals = await createFolder(id.toUpperCase());

    expect((await deleteOrphanedImages(tx)).deleted).toEqual([]);
    expect(await listImagesDirectory()).toEqual([id, inCapitals].sort());
  });

  test("deletes nothing when the database cannot be read", async () => {
    const id = await createFolder(crypto.randomUUID());
    const unreachable = createDatabase(
      "postgres://app:app@localhost:1/app",
      log,
    );

    await expect(deleteOrphanedImages(unreachable)).rejects.toThrow();
    expect(await listImagesDirectory()).toEqual([id]);
    expect(await readdir(join(env.IMAGES_DIR, id))).toEqual(["original"]);
  });

  test("goes on after a folder it cannot delete, and tells which", async ({
    tx,
  }) => {
    const stuck = await createFolder(crypto.randomUUID());
    const orphan = await createFolder(crypto.randomUUID());
    await chmod(join(env.IMAGES_DIR, stuck), 0o500);

    const result = await deleteOrphanedImages(tx);

    await chmod(join(env.IMAGES_DIR, stuck), 0o700);
    expect(result).toEqual({ deleted: [orphan], failed: [stuck] });
    expect(await listImagesDirectory()).toEqual([stuck]);
  });
});

async function listImagesDirectory() {
  return (await readdir(env.IMAGES_DIR)).sort();
}

async function createFolder(name: string, hours = 48) {
  await mkdir(join(env.IMAGES_DIR, name));
  await writeFile(join(env.IMAGES_DIR, name, "original"), "content");
  await age(name, hours);
  return name;
}

async function createOutsideFolder() {
  const outside = await mkdtemp(join(tmpdir(), "outside-"));
  await writeFile(join(outside, "kept"), "content");
  await utimes(outside, hoursAgo(48), hoursAgo(48));
  return outside;
}

async function age(name: string, hours: number) {
  await utimes(join(env.IMAGES_DIR, name), hoursAgo(hours), hoursAgo(hours));
}

function hoursAgo(hours: number) {
  return new Date(Date.now() - hours * 60 * 60 * 1000);
}
