import type { Db, Tx } from "@/platform/db/database.server";
import { images } from "@/platform/db/schema/images";

export async function listImageIds(executor: Db | Tx) {
  const rows = await executor.select({ id: images.id }).from(images);
  return rows.map(({ id }) => id);
}
