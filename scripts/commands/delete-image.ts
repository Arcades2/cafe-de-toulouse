import { parseArgs } from "node:util";
import * as v from "valibot";
import { hasImageFiles } from "@/domain/images/files.server";
import { deleteImage } from "@/domain/images/operations/delete-image.server";
import { imageTargetSchema } from "@/domain/images/schemas";
import { errorCode } from "@/lib/app-error";
import { backgroundTasks } from "@/platform/background.server";
import { CommandRefusal, runAndExit } from "@/platform/command.server";
import { runInTransaction } from "@/platform/db/transaction.server";
import { log } from "@/platform/logger.server";

await runAndExit({
  failureEvent: "images.delete_command_failed",
  run: async () => {
    const target = readTarget();
    const { id } = await runInTransaction((tx, afterCommit) =>
      deleteImage(tx, afterCommit, target),
    ).catch(refuseNotFound);
    await backgroundTasks.settled({ timeoutMs: 10_000 });
    if (await hasImageFiles(id)) {
      throw new Error("The image is deleted, but some of its files remain.");
    }
    log.info("images.image_deleted", { imageId: id });
  },
});

function readTarget() {
  const { positionals } = parseArgs({ allowPositionals: true });
  const [imageId] = positionals;
  const target = v.safeParse(imageTargetSchema, { imageId });
  if (!target.success || positionals.length > 1) {
    throw new CommandRefusal(
      "Expected one argument: the id of an image, a UUID.",
    );
  }
  return target.output;
}

function refuseNotFound(error: unknown): never {
  throw errorCode(error) === "NOT_FOUND"
    ? new CommandRefusal("No image has this id.")
    : error;
}
