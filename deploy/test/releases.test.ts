import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { createServer, docker, preproduction } from "./server.ts";

const secret = "a-secret-that-only-pre-production-uses";
const seededAccounts = "46";

test("each release starts from what production holds, or from the seed", async (t) => {
  const server = await createServer("releases");
  await writeFile(
    join(server.root, "secrets/preproduction-password"),
    "not a hash } respond",
  );
  await deploy("production", await server.publish());
  await server.joinNetwork();
  const kept = `${server.name}.invalid/kept`;
  const early = await publish("release/2.0.0");
  await server.createBranch("release/1.9.0", early);
  const late = await publish("release/1.9.0");

  await t.test("while production is empty, it is seeded once", async () => {
    await deploy(preproduction, early);

    assert.equal(await countAccounts(), seededAccounts);
    assert.equal(await server.sql('select count(*) from "user"'), "0");
    await server.sql(
      `delete from "user" where role = 'user'; create table kept ()`,
      preproduction,
    );
    await deploy(preproduction, early);
    assert.equal(await countAccounts(), "1");
  });

  await t.test(
    "a password that is not a hash lets nobody in, and production is open",
    async () => {
      const denied = await server.request("/", {
        site: preproduction,
        headers: { authorization: `Basic ${btoa("cafe:not a hash")}` },
      });
      assert.equal(denied.status, 401);
      assert.equal((await server.request("/health")).status, 200);
    },
  );

  await t.test(
    "a commit of two releases belongs to the closest, then to the one that runs",
    async () => {
      const seedOff = {
        BETTER_AUTH_SECRET: secret,
        SEED_WHEN_PRODUCTION_IS_EMPTY: "false",
      };
      await server.configure(seedOff, preproduction);

      const other = await deploy(preproduction, late);
      assert.match(other, /Copying production's data for release\/1\.9\.0/);
      assert.equal(await isKept(), false);
      await server.sql("create table kept ()", preproduction);
      const same = await deploy(preproduction, early);
      assert.doesNotMatch(same, /Copying/);
      assert.equal(await isKept(), true);
    },
  );

  await t.test("without its variable, there is no seed", async () => {
    assert.equal(await countAccounts(), "0");
  });

  await t.test("nor once production has an account", async () => {
    await server.configure({ BETTER_AUTH_SECRET: secret }, preproduction);
    await server.sql(
      `insert into "user" (id, name, email) values (gen_random_uuid(), 'Ada', 'ada@example.com')`,
    );

    await deploy(preproduction, late);
    assert.equal(await countAccounts(), "0");

    await deploy(preproduction, await publish("release/2.1.0"));
    assert.equal(await countAccounts(), "1");
  });

  async function publish(branch: string) {
    const commit = await server.publish({ branch });
    await docker("tag", `${server.image}:${commit}`, `${kept}:${commit}`);
    return commit;
  }

  async function deploy(environment: string, commit: string) {
    if (environment === preproduction) {
      await docker("tag", `${kept}:${commit}`, `${server.image}:${commit}`);
    }
    const { code, output } = await server.deploy(environment, commit);
    assert.equal(code, 0, output);
    return output;
  }

  function countAccounts() {
    return server.sql('select count(*) from "user"', preproduction);
  }

  async function isKept() {
    const missing = await server.sql(
      "select to_regclass('kept') is null",
      preproduction,
    );
    return missing === "f";
  }
});
