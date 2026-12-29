import assert from "node:assert/strict";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { createServer, docker, runRunbook } from "./server.ts";

const migration = {
  name: "20300101000000_added",
  sql: "create table added (id int);",
};
const newMajor = "99";

test("a new major version of Postgres never costs the data", async (t) => {
  const server = await createServer("major");
  const compose = join(server.origin, "deploy/production/compose.yml");
  const previous = await server.publish();
  const first = await server.deploy("production", previous);
  assert.equal(first.code, 0, first.output);
  await server.sql(
    "create table kept (word text); insert into kept values ('espresso')",
  );
  const [image, newImage] = await createNewPostgres();
  await replaceImage(compose);

  for (const [name, version] of Object.entries({
    "without migration": {},
    "with a migration": { migration },
  })) {
    await t.test(`${name}, its deploy goes back to the old one`, async () => {
      const { code, output } = await server.deploy(
        "production",
        await server.publish(version),
      );

      assert.equal(code, 1, output);
      assert.match(output, /failed at: Stopping the app\./);
      assert.ok(output.includes(`${previous}, is running again`), output);
      assert.equal((await server.inspect("db")).Config.Image, image);
      assert.equal(await server.sql("select word from kept"), "espresso");
    });
  }

  await t.test("the runbook's commands move the data to it", async () => {
    const production = join(server.root, "production");
    await runRunbook(server, "Move to a new major version", {
      "/usr/local/lib/cafe/": join(import.meta.dirname, "../server/"),
      "/18/": `/${await server.readPostgresMajor()}/`,
      "nano compose.yml": `sed -i 's#${image}#${newImage}#' compose.yml`,
    });
    const dumps = await readdir(join(production, "dumps"));
    const dump = dumps.find((name) => name.startsWith("nightly-")) ?? "";
    await runRunbook(server, "Restore a dump", {
      "<file>": join(production, "dumps", dump),
    });

    assert.equal(await server.describeApp(), "running");
    assert.equal(await server.readPostgresMajor(), newMajor);
    assert.equal(await server.sql("select word from kept"), "espresso");
  });

  await t.test("the next deploy keeps the data", async () => {
    const { code, output } = await server.deploy(
      "production",
      await server.publish(),
    );

    assert.equal(code, 0, output);
    assert.equal(await server.readPostgresMajor(), newMajor);
    assert.equal(await server.sql("select word from kept"), "espresso");
    assert.equal(await server.sql("select count(*) from added"), "0");
  });

  async function createNewPostgres() {
    const { Config } = await server.inspect("db");
    const created = `${server.name}.invalid/postgres:${newMajor}`;
    const container = `${server.name}-build-postgres`;
    await docker("create", "--name", container, Config.Image);
    await docker(
      ...["commit", "--change", `ENV PG_MAJOR=${newMajor}`],
      ...["--change", `ENV PGDATA=/var/lib/postgresql/${newMajor}/docker`],
      ...[container, created],
    );
    await docker("rm", "--volumes", container);
    return [Config.Image, created] as const;
  }

  async function replaceImage(file: string) {
    const content = await readFile(file, "utf8");
    assert.ok(content.includes(image));
    await writeFile(file, content.replace(image, newImage));
  }
});
