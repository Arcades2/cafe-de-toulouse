import { parseArgs } from "node:util";
import { deleteOrphanedFiles } from "@/domain/images/operations/delete-orphaned-files.server";
import { backgroundTasks } from "@/platform/background.server";
import { db } from "@/platform/db/client.server";
import { log } from "@/platform/logger.server";

try {
  parseArgs();
  const { deleted, failed } = await deleteOrphanedFiles(db);
  process.stdout.write(deleted.map((id) => `${id}\n`).join(""));
  process.exitCode = failed.length > 0 ? 1 : 0;
} catch (error) {
  log.error("images.delete_orphans_command_failed", error);
  process.exitCode = 1;
}
await backgroundTasks.settled({ timeoutMs: 10_000 });
process.exit();
