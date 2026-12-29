import assert from "node:assert/strict";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { createServer, readVariable } from "./server.ts";

const path = readVariable("PATH");
const directory = join(readVariable("TEST_DIRECTORY"), "stuck-commands");

test("a download that hangs ends the deploy, and leaves the turn to the next one", async (t) => {
  await mkdir(directory);
  const server = await createServer("downloads", {
    PATH: `${directory}:${path}`,
    CAFE_DOWNLOAD_TIMEOUT: "3",
  });
  const commit = await server.publish();

  await t.test("of the commits", async () => {
    await assertGivesUp("git", "fetch", /failed at: Preparing\./);
  });

  await t.test("of the images", async () => {
    await assertGivesUp(
      "docker",
      "pull",
      /failed at: Downloading the images\./,
    );
  });

  await t.test("the next deploy works", async () => {
    const { code, output } = await server.deploy("production", commit);

    assert.equal(code, 0, output);
    assert.doesNotMatch(output, /Another deploy is running/);
  });

  async function assertGivesUp(command: string, action: string, step: RegExp) {
    const file = join(directory, command);
    await writeFile(
      file,
      `#!/bin/sh\ncase " $* " in *" ${action} "*) sleep 60 ;; esac\nPATH="${path}" exec ${command} "$@"\n`,
      { mode: 0o755 },
    );
    const startedAt = performance.now();

    const { code, output } = await server.deploy("production", commit);

    assert.equal(code, 1, output);
    assert.match(output, /3 s at most/);
    assert.match(output, step);
    assert.match(output, /The app was not touched/);
    assert.ok(performance.now() - startedAt < 30_000);
    await rm(file);
  }
});
