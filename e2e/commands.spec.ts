import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { expect } from "@playwright/test";
import { test } from "./fixtures";
import { runCommand } from "./image";
import { e2eImagesDirectory } from "./imported-images";

const unreachableDatabase = "postgres://app:app@localhost:1/app";
const passwords = "a long password\na long password\n";

for (const { name, args, input, event } of [
  {
    name: "create-admin",
    args: ["ada@example.com", "Ada"],
    input: passwords,
    event: "auth.create_admin_command_failed",
  },
  { name: "seed", args: [], event: "db.seed_command_failed" },
  { name: "migrate", args: [], event: "db.migrate_command_failed" },
  {
    name: "delete-image",
    args: [crypto.randomUUID()],
    event: "images.delete_command_failed",
  },
  {
    name: "delete-orphaned-images",
    args: [],
    event: "images.delete_orphaned_images_command_failed",
  },
]) {
  test(`${name} ends once its failure has reached Sentry`, async () => {
    const reports: Array<string> = [];
    const sentry = createServer(async (request, response) => {
      const chunks = await request.toArray();
      reports.push(Buffer.concat(chunks).toString());
      response.end("{}");
    }).listen(0, "127.0.0.1");
    await once(sentry, "listening");
    const { port } = sentry.address() as AddressInfo;

    const { code, output } = await runCommand(name, args, {
      env: {
        DB_URL: unreachableDatabase.replace("localhost", "db"),
        IMAGES_DIR: e2eImagesDirectory,
        SENTRY_DSN: `http://key@127.0.0.1:${port}/1`,
      },
      input,
    });

    sentry.close();
    expect(code).toBe(1);
    expect(output).toContain(event);
    expect(reports.join("\n")).toContain(event);
  });
}

for (const { name, args, reason } of [
  { name: "create-admin", args: [], reason: "Expected two arguments" },
  { name: "delete-image", args: [], reason: "Expected one argument" },
  { name: "delete-orphaned-images", args: ["--dry"], reason: "--dry" },
  { name: "import-image", args: [], reason: "Expected one argument" },
  { name: "migrate", args: ["--pendign"], reason: "--pendign" },
  { name: "seed", args: ["--force"], reason: "--force" },
]) {
  test(`${name} says what is wrong with its arguments, and logs no error`, async () => {
    const { code, output } = await runCommand(name, args, {
      env: { DB_URL: unreachableDatabase },
    });

    expect(code).toBe(1);
    expect(output).toContain(reason);
    expect(output).not.toContain("command_failed");
  });
}
