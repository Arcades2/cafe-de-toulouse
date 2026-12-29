import { orNotFound } from "@/lib/or-not-found";
import type { Tx } from "@/platform/db/database.server";
import { images } from "@/platform/db/schema/images";
import type { StoredImage } from "./store-image.server";

export async function createImage(tx: Tx, image: StoredImage) {
  const [created] = await tx.insert(images).values(image).returning();
  return orNotFound(created);
}
