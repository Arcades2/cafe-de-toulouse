import assert from "node:assert/strict";
import { readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { createServer, type Server } from "./server.ts";

const failed = 1;

test("a deploy that fails ends with an error", async (t) => {
  const server = await createServer("failures");
  const first = await server.publish();
  const { code, output } = await server.deploy("production", first);
  assert.equal(code, 0, output);
  await server.joinNetwork();

  await t.test("without an image, the app is left alone", async () => {
    await assertUntouched(server, await server.commit());
  });

  await t.test("with an invalid Caddyfile, the app is left alone", async () => {
    const caddyfile = join(server.origin, "deploy/caddy/Caddyfile");
    await writeFile(caddyfile, "{$PRODUCTION_URL} {\n\tnot_a_directive\n}\n");
    const commit = await server.publish();
    await server.restoreFiles();

    await assertUntouched(server, commit);
  });

  await t.test("with a missing secret, the app is left alone", async () => {
    await server.configure({ BETTER_AUTH_SECRET: "" });
    const commit = await server.publish();

    await assertUntouched(server, commit);
    await server.configure({});
  });

  await t.test(
    "when a migration fails, the database is as before",
    async () => {
      const commit = await server.publish({
        migration: {
          name: "20300101000000_broken",
          sql: "create table half_done (id int);\n--> statement-breakpoint\nselect * from missing_table;",
        },
      });

      const deployed = await server.deploy("production", commit);

      assert.equal(deployed.code, failed, deployed.output);
      assert.match(deployed.output, /failed at: Migrating the database/);
      assert.equal((await server.inspect("app")).State.Running, false);
      assert.equal(
        await server.sql("select to_regclass('half_done') is null"),
        "t",
      );
      const dumps = await readdir(join(server.root, "production/dumps"));
      assert.equal(dumps.length, 2);
    },
  );

  await t.test("when /health stays silent, it gives up", async () => {
    const commit = await server.publish({
      command: [
        "node",
        "--eval",
        "process.on('SIGTERM', () => process.exit()); setInterval(() => {}, 1000)",
      ],
    });

    const deployed = await server.deploy("production", commit);

    assert.equal(deployed.code, failed, deployed.output);
    assert.match(deployed.output, /failed at: Starting the app/);
  });

  await t.test("the next good commit repairs the site", async () => {
    const deployed = await server.deploy("production", await server.publish());

    assert.equal(deployed.code, 0, deployed.output);
    assert.equal((await server.request("/health")).status, 200);
  });
});

async function assertUntouched(server: Server, commit: string) {
  const before = await server.inspect("app");

  const { code, output } = await server.deploy("production", commit);

  assert.equal(code, failed, output);
  assert.match(output, /The app was not touched/);
  const after = await server.inspect("app");
  assert.equal(after.Id, before.Id);
  assert.equal(after.State.StartedAt, before.State.StartedAt);
  assert.equal((await server.request("/health")).status, 200);
}
