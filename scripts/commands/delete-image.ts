import { parseArgs } from "node:util";
import * as v from "valibot";
import { hasImageFiles } from "@/domain/images/files.server";
import { deleteImage } from "@/domain/images/operations/delete-image.server";
import { imageTargetSchema } from "@/domain/images/schemas";
import { errorCode } from "@/lib/app-error";
import { backgroundTasks } from "@/platform/background.server";
import { runInTransaction } from "@/platform/db/transaction.server";
import { log } from "@/platform/logger.server";

try {
  const target = readTarget();
  const { id } = await runInTransaction((tx, afterCommit) =>
    deleteImage(tx, afterCommit, target),
  );
  await backgroundTasks.settled({ timeoutMs: 10_000 });
  if (await hasImageFiles(id)) {
    throw new Error("The image is deleted, but some of its files remain.");
  }
  log.info("images.image_deleted", { imageId: id });
} catch (error) {
  if (errorCode(error) === "NOT_FOUND") {
    process.stderr.write("No image has this id.\n");
  } else {
    log.error("images.delete_command_failed", error);
  }
  process.exitCode = 1;
}
await backgroundTasks.settled({ timeoutMs: 10_000 });
process.exit();

function readTarget() {
  const { positionals } = parseArgs({ allowPositionals: true });
  const [imageId] = positionals;
  const target = v.safeParse(imageTargetSchema, { imageId });
  if (!target.success || positionals.length > 1) {
    throw new Error("Expected one argument: the id of an image, a UUID.");
  }
  return target.output;
}
