import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { readdir, readFile, utimes, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { createServer, docker, waitFor } from "./server.ts";

const day = 24 * 60 * 60 * 1000;

test("the nightly dump restores what it saw, and old ones go only once it is whole", async (t) => {
  const server = await createServer("nightly");
  const dumps = join(server.root, "production/dumps");

  await t.test(
    "before the first deploy, there is nothing to dump",
    async () => {
      const { code, output } = await dump().finished;

      assert.equal(code, 0, output);
    },
  );

  const deployed = await server.deploy("production", await server.publish());
  assert.equal(deployed.code, 0, deployed.output);
  await server.sql("create table kept (word text)");
  await server.sql("insert into kept values ('before the dump')");
  await addDump("nightly-expired.dump", 8);
  await addDump("nightly-recent.dump", 6);
  await addDump("before-migration-old.dump", 30);

  await t.test(
    "a dump that fails removes nothing and leaves nothing",
    async () => {
      await docker("stop", server.findContainer("db"));

      const { code } = await dump().finished;

      await docker("start", server.findContainer("db"));
      await waitFor("the database", isDatabaseUp);
      assert.notEqual(code, 0);
      assert.deepEqual(await listDumps(), [
        "nightly-expired.dump",
        "nightly-recent.dump",
      ]);
    },
  );

  await t.test("a dump waits for the deploy under way", async () => {
    const deploy = spawn(
      "flock",
      [join(server.root, "deploy.lock"), "sh", "-c", "echo locked; read _"],
      { stdio: ["pipe", "pipe", "inherit"] },
    );
    await new Promise((resolve) => deploy.stdout.once("data", resolve));

    const waiting = dump();
    await new Promise((resolve) => setTimeout(resolve, 2000));
    const during = await listDumps();
    deploy.stdin.end("\n");
    const { code, output } = await waiting.finished;

    assert.deepEqual(during, ["nightly-expired.dump", "nightly-recent.dump"]);
    assert.equal(code, 0, output);
  });

  await t.test("only nightly dumps of more than 7 days are gone", async () => {
    const names = await listDumps();

    assert.equal(names.length, 2);
    assert.ok(names.some(isNewDump));
    assert.ok(names.includes("nightly-recent.dump"));
    assert.ok((await readdir(dumps)).includes("before-migration-old.dump"));
  });

  await t.test("the runbook's commands bring its data back", async () => {
    await server.sql("update kept set word = 'after the dump'");
    const file = (await listDumps()).find(isNewDump) ?? "";

    await restore(join(dumps, file));

    assert.equal(await server.sql("select word from kept"), "before the dump");
  });

  function dump() {
    const finished = new Promise<{ code: unknown; output: string }>(
      (resolve) => {
        execFile(
          join(import.meta.dirname, "../server/nightly-dump.sh"),
          { env: { PATH: process.env.PATH, CAFE_ROOT: server.root } },
          (error, stdout, stderr) =>
            resolve({ code: error?.code ?? 0, output: stdout + stderr }),
        );
      },
    );
    return { finished };
  }

  async function addDump(name: string, ageInDays: number) {
    const file = join(dumps, name);
    const date = new Date(Date.now() - ageInDays * day);
    await writeFile(file, "");
    await utimes(file, date, date);
  }

  async function listDumps() {
    const names = await readdir(dumps);
    return names.filter((name) => name.startsWith("nightly-")).sort();
  }

  function isDatabaseUp() {
    return server.sql("select 1").then(
      () => true,
      () => false,
    );
  }

  async function restore(file: string) {
    const runbook = await readFile(
      join(import.meta.dirname, "../../docs/deployment.md"),
      "utf8",
    );
    const [, commands = ""] =
      /## Restore a dump\n[\s\S]*?```sh\n([\s\S]*?)```/.exec(runbook) ?? [];
    const script = commands
      .replace("/srv/cafe", server.root)
      .replace("<file>", file);
    assert.match(script, /pg_restore/);
    await new Promise<void>((resolve, reject) => {
      execFile("bash", ["-euc", script], (error) =>
        error ? reject(error) : resolve(),
      );
    });
  }
});

function isNewDump(name: string) {
  return /^nightly-\d{8}T\d{6}Z\.dump$/.test(name);
}
