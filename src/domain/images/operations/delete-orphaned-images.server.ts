import {
  deleteImageFiles,
  listImageDirectories,
} from "@/domain/images/files.server";
import { listImageIds } from "@/domain/images/reader.server";
import type { Db, Tx } from "@/platform/db/database.server";
import { log } from "@/platform/logger.server";

export async function deleteOrphanedImages(executor: Db | Tx) {
  const old = await listImageDirectories({
    before: new Date(Date.now() - gracePeriodMs),
  });
  const known = new Set(await listImageIds(executor));
  const orphans = old.filter((id) => !known.has(id.toLowerCase()));

  const failed: Array<string> = [];
  await Promise.all(
    orphans.map((id) =>
      deleteImageFiles(id).catch((error: unknown) => {
        log.error("images.orphaned_image_deletion_failed", error, {
          imageId: id,
        });
        failed.push(id);
      }),
    ),
  );
  return { deleted: orphans.filter((id) => !failed.includes(id)), failed };
}

const gracePeriodMs = 24 * 60 * 60 * 1000; // 24 hours
