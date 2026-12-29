import { eq } from "drizzle-orm";
import { deleteImageFiles } from "@/domain/images/files.server";
import type { ImageTarget } from "@/domain/images/schemas";
import { orNotFound } from "@/lib/or-not-found";
import type { Tx } from "@/platform/db/database.server";
import { images } from "@/platform/db/schema/images";
import type { AfterCommit } from "@/platform/db/transaction.server";

export async function deleteImage(
  tx: Tx,
  afterCommit: AfterCommit,
  { imageId }: ImageTarget,
) {
  const [row] = await tx
    .delete(images)
    .where(eq(images.id, imageId))
    .returning();
  const deleted = orNotFound(row);
  afterCommit(() => deleteImageFiles(deleted.id));
  return deleted;
}
