import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { e2eDatabaseUrl } from "./database";
import { runCommand } from "./image";

export const e2eImagesDirectory = "/tmp/e2e-images";

export async function importImage(file: Buffer | string, env = {}) {
  const directory = await mkdtemp(join(tmpdir(), "import-"));
  const path = join(directory, "photo");
  await writeFile(path, file);
  const { code, output } = await runCommand("import-image", [path], {
    env: {
      DB_URL: e2eDatabaseUrl,
      IMAGES_DIR: e2eImagesDirectory,
      ...env,
    },
  });
  await rm(directory, { recursive: true });
  const [, id = ""] = /\/images\/([^/]+)\/480\.webp/.exec(output) ?? [];
  return { code, output, id };
}
