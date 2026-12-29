import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readdir, readFile, rm, truncate, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import {
  assertNoSecret,
  createServer,
  docker,
  type Server,
  silent,
  waitFor,
} from "./server.ts";

const failed = 1;
const broken = "20300101000000_broken";
const added =
  "create table added (id int);\n--> statement-breakpoint\ndelete from kept;";

const silentAndMigrating = [
  "node",
  "--eval",
  `process.on("SIGTERM", () => process.exit());
  console.log("a line of the app");
  const { spawn } = require("node:child_process");
  const migrate = () =>
    spawn("node", ["server/commands/migrate.mjs"]).on("exit", migrate);
  migrate();`,
];

test("a deploy that fails goes back to the previous version", async (t) => {
  const server = await createServer("recovery", {
    CAFE_MIGRATION_TIMEOUT: "8",
  });
  const previous = await server.publish();
  const { code, output } = await server.deploy("production", previous);
  assert.equal(code, 0, output);
  await server.joinNetwork();
  await server.sql(
    "create table kept (word text); insert into kept values ('espresso')",
  );

  const migrations = {
    "that fails": `${added}\n--> statement-breakpoint\nselect * from missing_table;`,
    "that commits, then fails": `${added}\n--> statement-breakpoint\ncommit;\n--> statement-breakpoint\nselect * from missing_table;`,
    "that never ends": `${added}\n--> statement-breakpoint\nselect pg_sleep(600);`,
  };
  for (const [name, sql] of Object.entries(migrations)) {
    await t.test(`after a migration ${name}`, async () => {
      const commit = await server.publish({ migration: { name: broken, sql } });

      const deployed = await server.deploy("production", commit);

      assert.match(deployed.output, /failed at: Migrating the database\./);
      await assertWentBack(server, previous, deployed);
      await server.removeMigration(broken);
    });
  }

  await t.test(
    "when /health stays silent after a migration, with its own Compose files",
    async () => {
      const compose = join(server.origin, "deploy/production/compose.yml");
      const content = await readFile(compose, "utf8");
      await writeFile(compose, content.replace("768m", "640m"));
      await writeFile(
        join(server.origin, "deploy/production/compose.override.yml"),
        "services:\n  app:\n    labels: [failed]\n",
      );
      await server.configure({ BETTER_AUTH_SECRET: "b".repeat(32) });
      const commit = await server.publish({
        command: silentAndMigrating,
        migration: { name: broken, sql: added },
      });

      const deployed = await server.deploy("production", commit);

      assert.match(deployed.output, /failed at: Starting the app\./);
      await assertWentBack(server, previous, deployed);
      const { HostConfig, Config } = await server.inspect("app");
      assert.equal(HostConfig.Memory, 768 * 1024 * 1024);
      assert.equal(Config.Labels.failed, undefined);
      assert.ok(
        Config.Env.includes(
          "BETTER_AUTH_SECRET=a-secret-that-only-the-deploy-tests-use",
        ),
      );
      const log = await readFile(
        join(server.root, "production/deploy.log"),
        "utf8",
      );
      assert.match(log, /a line of the app/);
      await server.configure({});
      await server.restoreFiles();
      await rm(join(server.origin, "deploy/production/compose.override.yml"));
      await server.removeMigration(broken);
    },
  );

  await t.test("when /health stays silent without migration", async () => {
    await server.sql("insert into kept values ('ristretto')");
    const dumps = await listDumps(server);

    const deployed = await server.deploy(
      "production",
      await server.publish({ command: silent }),
    );

    await server.sql("delete from kept where word = 'ristretto'");
    await assertWentBack(server, previous, deployed);
    assert.deepEqual(await listDumps(server), dumps);
  });

  await t.test("when the dump fails", async () => {
    await server.sql("create table unreadable as select 1 as id; checkpoint");
    const file = await server.sql("select pg_relation_filepath('unreadable')");
    const data = await server.sql("show data_directory");
    await docker("exec", server.findContainer("db"), "rm", `${data}/${file}`);
    const commit = await server.publish({
      migration: { name: broken, sql: added },
    });
    const dumps = await listDumps(server);

    const deployed = await server.deploy("production", commit);

    assert.match(deployed.output, /failed at: Dumping the database\./);
    await assertWentBack(server, previous, deployed);
    assert.deepEqual(await listDumps(server), dumps);
    await server.sql("drop table unreadable");
    await server.removeMigration(broken);
  });

  await t.test(
    "unless the dump is damaged: nothing is deleted, and it says so",
    async () => {
      const commit = await server.publish({
        command: silent,
        migration: { name: broken, sql: added },
      });
      const deploy = server.startDeploy("production", commit);
      await waitFor("the new version", () =>
        deploy.output().includes("== Starting the app"),
      );
      const dump = (await listDumps(server)).at(-1) ?? "";
      assert.match(dump, new RegExp(commit.slice(0, 12)));
      await truncate(join(server.root, "production/dumps", dump), 5000);

      const deployed = await deploy.finished;

      assert.equal(deployed.code, failed, deployed.output);
      assert.match(
        deployed.output,
        /Going back failed at: Restoring the database\. The app is stopped\./,
      );
      assert.ok(deployed.output.includes(dump), deployed.output);
      assertNoSecret(deployed.output);
      assert.ok((await listDumps(server)).includes(dump));
      assert.equal((await server.inspect("app")).State.Running, false);
      assert.equal(await server.sql("select count(*) from added"), "0");
    },
  );

  await t.test("the next good commit repairs the site", async () => {
    const deployed = await server.deploy("production", await server.publish());

    assert.equal(deployed.code, 0, deployed.output);
    assert.equal((await server.request("/health")).status, 200);
  });
});

test("the first deploy that fails says that there is nothing to go back to", async () => {
  const server = await createServer("first");
  const commit = await server.publish({ command: silent });

  const deployed = await server.deploy("production", commit);

  assert.equal(deployed.code, failed, deployed.output);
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

async function assertWentBack(
  server: Server,
  previous: string,
  { code, output }: { code: number | null; output: string },
) {
  assert.equal(code, failed, output);
  const last = output.trim().split("\n").at(-1) ?? "";
  assert.ok(last.includes(`${previous}, is running again`), output);
  assertNoSecret(output);
  assert.equal(await server.deployedImage(), `${server.image}:${previous}`);
  assert.equal(
    await docker(
      ...["ps", "--all", "--quiet", "--filter", `name=${server.name}`],
      ...["--filter", "label=com.docker.compose.oneoff=True"],
    ),
    "",
  );
  assert.equal((await server.request("/health")).status, 200);
  assert.equal(await server.sql("select word from kept"), "espresso");
  assert.equal(await server.sql("select to_regclass('added') is null"), "t");
  assert.equal(
    await server.sql(
      `select count(*) from drizzle.__drizzle_migrations where name = '${broken}'`,
    ),
    "0",
  );
  assert.equal(
    await server.sql(
      "select string_agg(datname, ',') from pg_database where datname like 'app%'",
    ),
    "app",
  );
  assert.equal(
    existsSync(join(server.root, "production/compose.override.yml")),
    false,
  );
}

async function listDumps(server: Server) {
  const files = await readdir(join(server.root, "production/dumps"));
  return files.sort();
}
