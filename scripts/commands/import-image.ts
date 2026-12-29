import { openAsBlob } from "node:fs";
import { parseArgs } from "node:util";
import { createImage } from "@/domain/images/operations/create-image.server";
import { storeImage } from "@/domain/images/operations/store-image.server";
import { imagePath, imageWidths } from "@/domain/images/schemas";
import { AppError, errorMessage } from "@/lib/app-error";
import { backgroundTasks } from "@/platform/background.server";
import { runInTransaction } from "@/platform/db/transaction.server";
import { log } from "@/platform/logger.server";
import { siteUrl } from "@/platform/site-url.server";

try {
  const stored = await storeImage(await openAsBlob(readPath()));
  await runInTransaction((tx) => createImage(tx, stored));
  const urls = imageWidths.map((width) => siteUrl(imagePath(stored.id, width)));
  process.stdout.write(`${urls.join("\n")}\n`);
} catch (error) {
  if (error instanceof AppError) {
    process.stderr.write(`${errorMessage(error)}\n`);
  } else {
    log.error("images.import_command_failed", error);
  }
  process.exitCode = 1;
}
await backgroundTasks.settled({ timeoutMs: 10_000 });
process.exit();

function readPath() {
  const { positionals } = parseArgs({ allowPositionals: true });
  const [path] = positionals;
  if (path === undefined || positionals.length > 1) {
    throw new Error("Expected one argument: the image file.");
  }
  return path;
}
