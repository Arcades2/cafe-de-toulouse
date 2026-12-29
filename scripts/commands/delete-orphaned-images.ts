import { parseArgs } from "node:util";
import { deleteOrphanedImages } from "@/domain/images/operations/delete-orphaned-images.server";
import { runAndExit } from "@/platform/command.server";
import { db } from "@/platform/db/client.server";

await runAndExit({
  failureEvent: "images.delete_orphaned_images_command_failed",
  run: async () => {
    parseArgs();
    const { deleted, failed } = await deleteOrphanedImages(db);
    process.stdout.write(deleted.map((id) => `${id}\n`).join(""));
    process.exitCode = failed.length > 0 ? 1 : 0;
  },
});
