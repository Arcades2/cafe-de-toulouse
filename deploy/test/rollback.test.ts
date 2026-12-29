import assert from "node:assert/strict";
import { test } from "node:test";
import { createServer, silent, waitFor } from "./server.ts";

const migration = {
  name: "20300101000000_added",
  sql: "create table added (id int);",
};

test("an old commit is deployed again unless the database is newer", async (t) => {
  const server = await createServer("rollback");
  const old = await server.publish();
  const first = await server.deploy("production", old);
  assert.equal(first.code, 0, first.output);
  const second = await server.deploy("production", await server.publish());
  assert.equal(second.code, 0, second.output);
  await server.joinNetwork();

  await t.test("without migration since, it is deployed", async () => {
    const { code, output } = await server.deploy("production", old);

    assert.equal(code, 0, output);
    assert.equal(await server.deployedImage(), `${server.image}:${old}`);
    assert.equal((await server.request("/health")).status, 200);
  });

  await t.test("with a migration since, it is refused", async () => {
    const migrated = await server.publish({ migration });
    const deployed = await server.deploy("production", migrated);
    assert.equal(deployed.code, 0, deployed.output);
    const before = await server.inspect("app");

    const { code, output } = await server.deploy("production", old);

    assert.equal(code, 2, output);
    assert.match(
      output,
      /Refused: the database has migrations that .* does not know \(20300101000000_added\)/,
    );
    const after = await server.inspect("app");
    assert.equal(after.Id, before.Id);
    assert.equal(after.State.StartedAt, before.State.StartedAt);
    assert.equal((await server.request("/health")).status, 200);
  });

  await t.test(
    "a deploy killed after its migration leaves a database the previous version is not started on",
    async () => {
      const name = "20300102000000_killed";
      const killed = server.startDeploy(
        "production",
        await server.publish({
          command: silent,
          migration: { name, sql: "create table killed (id int);" },
        }),
      );
      await waitFor("the start", () =>
        killed.output().includes("== Starting the app"),
      );
      killed.kill("SIGKILL");
      await killed.finished;

      const { code, output } = await server.deploy(
        "production",
        await server.publish({ command: silent }),
      );

      assert.equal(code, 1, output);
      assert.match(output, new RegExp(`does not know \\(${name}\\)`));
      assert.equal((await server.inspect("app")).State.Running, false);
      const next = await server.deploy("production", await server.publish());
      assert.equal(next.code, 0, next.output);
    },
  );
});
