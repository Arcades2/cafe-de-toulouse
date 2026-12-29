import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll } from "vitest";

const directory = mkdtempSync(join(tmpdir(), "images-"));

// biome-ignore lint/style/noProcessEnv: env.server reads it after this file, and must not see the compose's volume.
process.env.IMAGES_DIR = directory;

afterAll(() => {
  rmSync(directory, { recursive: true });
});
