import assert from "node:assert/strict";
import { test } from "node:test";
import { assertNoSecret, createServer, silent } from "./server.ts";

test("the first deploy that fails says that there is nothing to go back to", async () => {
  const server = await createServer("first");
  const commit = await server.publish({ command: silent });

  const deployed = await server.deploy("production", commit);

  assert.equal(deployed.code, 1, deployed.output);
  assert.match(deployed.output, /failed at: Starting the app\./);
  assert.match(deployed.output, /there is no previous version to go back to/);
  assertNoSecret(deployed.output);
  assert.equal((await server.inspect("app")).State.Running, false);
  assert.equal(
    await server.sql("select to_regclass('drizzle.__drizzle_migrations')"),
    "",
  );
  const next = await server.deploy("production", await server.publish());
  assert.equal(next.code, 0, next.output);
});
