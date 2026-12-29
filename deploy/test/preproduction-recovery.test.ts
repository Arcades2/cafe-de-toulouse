import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import {
  assertNoSecret,
  createServer,
  docker,
  preproduction,
  silent,
  waitFor,
} from "./server.ts";

const firstRelease = "release/1.0.0";
const secondRelease = "release/1.1.0";
const broken = {
  name: "20300101000000_broken",
  sql: "create table added (id int);\n--> statement-breakpoint\ndelete from kept;\n--> statement-breakpoint\nselect * from missing_table;",
};
const newer = {
  name: "20300102000000_newer",
  sql: "create table newer (id int);",
};

test("a pre-production deploy that fails leaves a state it names, and production alone", async (t) => {
  const server = await createServer("unfinished-copy");
  const production = await server.publish();
  const started = await server.deploy("production", production);
  assert.equal(started.code, 0, started.output);
  await server.sql(
    `create table big as select n, repeat('café', 20) as words from generate_series(1, 600000) as n;
    insert into verification (id, identifier, value, expires_at)
    values (gen_random_uuid(), 'reset-password', 'a token', now())`,
  );
  const before = await server.inspect("app");
  let previous = "";

  await t.test("with production's secret, nothing starts", async () => {
    await server.configure({}, preproduction);

    const { code, output } = await server.deploy(
      preproduction,
      await server.publish({ branch: firstRelease }),
    );

    assert.equal(code, 1, output);
    assert.match(output, /needs a BETTER_AUTH_SECRET of its own/);
    assertNoSecret(output);
    assert.equal(await listContainers(), "");
    await server.configure(
      { BETTER_AUTH_SECRET: "a-secret-that-only-pre-production-uses" },
      preproduction,
    );
  });

  await t.test("interrupted while copying, nothing is left", async () => {
    const deploy = await startUntilCopying(firstRelease);

    deploy.kill("SIGTERM");

    const { code, output } = await deploy.finished;
    assert.equal(code, 1, output);
    assert.match(output, /\(interrupted\)\. Pre-production is empty/);
    assertNoSecret(output);
    assert.equal(await listContainers(), "");
    assert.equal(await listVolumes(), "");
    assert.equal(existsSync(inPreproduction("copy")), false);
    assert.equal(existsSync(inPreproduction("release")), false);
  });

  await t.test(
    "killed while copying, nothing is served and the next deploy copies again",
    async () => {
      const deploy = await startUntilCopying(firstRelease);

      deploy.kill("SIGKILL");
      await deploy.finished;

      assert.equal(existsSync(inPreproduction("release")), false);
      assert.equal(existsSync(inPreproduction("compose.yml")), false);
      assert.doesNotMatch(await listContainers(), /-app-/);

      const failed = await server.deploy(
        preproduction,
        await server.publish({ branch: firstRelease, command: silent }),
      );

      assert.equal(failed.code, 1, failed.output);
      assert.match(failed.output, /failed at: Starting the app\./);
      assert.match(failed.output, /there is no previous version to go back to/);
      assertNoSecret(failed.output);
      const { State } = await server.inspect("app", preproduction);
      assert.equal(State.Running, false);
      assert.equal(existsSync(inPreproduction("copy")), false);
      assert.equal(
        await server.sql("select count(*) from verification", preproduction),
        "0",
      );
      assert.equal(
        await server.sql("select count(*) from big", preproduction),
        "600000",
      );
    },
  );

  await t.test("after a failed first deploy, the next one starts", async () => {
    await server.sql(
      "create table kept (word text); insert into kept values ('espresso')",
      preproduction,
    );
    previous = await server.publish({ branch: firstRelease });

    const { code, output } = await server.deploy(preproduction, previous);

    assert.equal(code, 0, output);
    assert.equal(
      await server.sql("select word from kept", preproduction),
      "espresso",
    );
  });

  await t.test("a failed migration goes back, dump restored", async () => {
    const commit = await server.publish({
      branch: firstRelease,
      migration: broken,
    });

    const { code, output } = await server.deploy(preproduction, commit);

    assert.equal(code, 1, output);
    assert.match(output, /failed at: Migrating the database\./);
    assert.ok(output.includes(`${previous}, is running again`), output);
    assertNoSecret(output);
    await assertPreviousRuns();
    const after = await server.inspect("app");
    assert.equal(after.State.StartedAt, before.State.StartedAt);
    await server.removeMigration(broken.name);
  });

  await t.test(
    "a release older than production's database is refused, the one that runs untouched",
    async () => {
      const migrated = await server.publish({ migration: newer });
      const deployed = await server.deploy("production", migrated);
      assert.equal(deployed.code, 0, deployed.output);
      await server.removeMigration(newer.name);

      const { code, output } = await server.deploy(
        preproduction,
        await server.publish({ branch: secondRelease }),
      );

      assert.equal(code, 2, output);
      assert.match(output, /does not know \(20300102000000_newer\)/);
      await assertPreviousRuns();
    },
  );

  await t.test("production's data never changed", async () => {
    assert.equal(await server.sql("select count(*) from big"), "600000");
    assert.equal(await server.sql("select value from verification"), "a token");
  });

  async function startUntilCopying(branch: string) {
    const deploy = server.startDeploy(
      preproduction,
      await server.publish({ branch }),
    );
    await waitFor("the copy", () =>
      server
        .sql("select to_regclass('verification') is not null", preproduction)
        .then(
          (exists) => exists === "t",
          () => false,
        ),
    );
    return deploy;
  }

  async function assertPreviousRuns() {
    const { Config, State } = await server.inspect("app", preproduction);
    assert.equal(Config.Image, `${server.image}:${previous}`);
    assert.equal(State.Running, true);
    assert.equal(
      await server.sql("select word from kept", preproduction),
      "espresso",
    );
    assert.equal(
      await server.sql("select to_regclass('added') is null", preproduction),
      "t",
    );
  }

  function inPreproduction(file: string) {
    return join(server.root, preproduction, file);
  }

  function listContainers() {
    return docker(
      ...["ps", "--all", "--format", "{{.Names}}", "--filter"],
      `label=com.docker.compose.project=${server.name}-preproduction`,
    );
  }

  function listVolumes() {
    return docker(
      ...["volume", "ls", "--quiet", "--filter"],
      `label=com.docker.compose.project=${server.name}-preproduction`,
    );
  }
});
