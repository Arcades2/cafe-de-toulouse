import { openAsBlob } from "node:fs";
import { parseArgs } from "node:util";
import { createImage } from "@/domain/images/operations/create-image.server";
import { storeImage } from "@/domain/images/operations/store-image.server";
import { imagePath, imageWidths } from "@/domain/images/schemas";
import { AppError, errorMessage } from "@/lib/app-error";
import { CommandRefusal, runAndExit } from "@/platform/command.server";
import { runInTransaction } from "@/platform/db/transaction.server";
import { siteUrl } from "@/platform/site-url.server";

await runAndExit({
  failureEvent: "images.import_command_failed",
  run: async () => {
    const id = await importImage(readPath()).catch(refuseAppError);
    const urls = imageWidths.map((width) => siteUrl(imagePath(id, width)));
    process.stdout.write(`${urls.join("\n")}\n`);
  },
});

function readPath() {
  const { positionals } = parseArgs({ allowPositionals: true });
  const [path] = positionals;
  if (path === undefined || positionals.length > 1) {
    throw new CommandRefusal("Expected one argument: the image file.");
  }
  return path;
}

async function importImage(path: string) {
  const stored = await storeImage(await openAsBlob(path));
  await runInTransaction((tx) => createImage(tx, stored));
  return stored.id;
}

function refuseAppError(error: unknown): never {
  throw error instanceof AppError
    ? new CommandRefusal(errorMessage(error))
    : error;
}
