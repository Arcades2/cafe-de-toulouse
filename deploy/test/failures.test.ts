import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { assertNoSecret, createServer, type Server } from "./server.ts";

const failed = 1;

test("a deploy that fails before stopping the app leaves it alone", async (t) => {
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

  await t.test("a secret that cannot be read is not shown", async () => {
    await server.configure({ "BROKEN LINE": "a-password-only" });
    const commit = await server.publish();

    await assertUntouched(server, commit);
    await server.configure({});
  });

  await t.test("the next good commit is deployed", async () => {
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
  assertNoSecret(output);
  const after = await server.inspect("app");
  assert.equal(after.Id, before.Id);
  assert.equal(after.State.StartedAt, before.State.StartedAt);
  assert.equal((await server.request("/health")).status, 200);
}
