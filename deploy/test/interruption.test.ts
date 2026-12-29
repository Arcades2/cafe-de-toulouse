import assert from "node:assert/strict";
import { test } from "node:test";
import { createServer, waitFor } from "./server.ts";

const migration = {
  name: "20300101000000_endless",
  sql: "create table added (id int);\n--> statement-breakpoint\ncommit;\n--> statement-breakpoint\nselect pg_sleep(600);",
};

test("a deploy that is interrupted goes back to the previous version", async (t) => {
  const server = await createServer("interruption");
  const previous = await server.publish();
  const { code, output } = await server.deploy("production", previous);
  assert.equal(code, 0, output);
  await server.joinNetwork();

  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
    await t.test(`by ${signal}, even sent twice`, async () => {
      const deploy = server.startDeploy(
        "production",
        await server.publish({ migration }),
      );
      await waitFor("the migration", hasMigrated);

      deploy.kill(signal);
      await waitFor("the recovery", () =>
        deploy.output().includes("== Going back"),
      );
      deploy.kill(signal);

      const deployed = await deploy.finished;
      assert.equal(deployed.code, 1, deployed.output);
      assert.match(
        deployed.output,
        /failed at: Migrating the database \(interrupted\)\. .* is running again/,
      );
      await assertWentBack();
    });
  }

  await t.test("by a connection that drops", async () => {
    const deploy = server.startDeploy(
      "production",
      await server.publish({ migration }),
    );
    await waitFor("the stop", () =>
      deploy.output().includes("== Stopping the app"),
    );

    deploy.hangUp();

    assert.equal((await deploy.finished).code, 1);
    await assertWentBack();
  });

  await t.test("before the app is stopped, it is left alone", async () => {
    const before = await server.inspect("app");
    const deploy = server.startDeploy(
      "production",
      await server.publish({ migration }),
    );
    await waitFor("the check of Caddy", () =>
      deploy.output().includes("== Checking Caddy"),
    );

    deploy.kill("SIGTERM");

    const deployed = await deploy.finished;
    assert.equal(deployed.code, 1, deployed.output);
    assert.match(deployed.output, /\(interrupted\)\. The app was not touched/);
    assert.equal(
      (await server.inspect("app")).State.StartedAt,
      before.State.StartedAt,
    );
  });

  async function hasMigrated() {
    return (
      (await server
        .sql("select to_regclass('added') is not null")
        .catch(() => "f")) === "t"
    );
  }

  async function assertWentBack() {
    assert.equal(await server.deployedImage(), `${server.image}:${previous}`);
    assert.equal((await server.request("/health")).status, 200);
    assert.equal(await hasMigrated(), false);
  }
});
