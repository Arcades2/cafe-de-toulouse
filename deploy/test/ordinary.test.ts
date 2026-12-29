import assert from "node:assert/strict";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { createServer, docker, type Server } from "./server.ts";

const megabyte = 1024 * 1024;
const createPhoto = `
  const sharp = require("node:module").createRequire("/app/server/")("sharp");
  sharp({ create: { width: 600, height: 400, channels: 3, background: "red" } })
    .png().toFile("/tmp/photo.png");
`;

test("production is deployed, then updated", async (t) => {
  const server = await createServer("ordinary");
  const dumps = join(server.root, "production/dumps");

  await t.test("the first deploy starts it behind Caddy", async () => {
    const commit = await server.publish();

    await deploy(server, commit);
    await server.joinNetwork();

    const health = await server.request("/health");
    assert.equal(health.status, 200);
    assert.equal(health.text, "ok");
    const page = await server.request("/");
    assert.equal(page.status, 200);
    assert.equal(page.headers["x-robots-tag"], "noindex");
  });

  await t.test("memory and logs are limited", async () => {
    const [app, db, caddy] = await Promise.all([
      server.inspect("app"),
      server.inspect("db"),
      server.inspect("caddy"),
    ]);

    assert.equal(app.HostConfig.Memory, 768 * megabyte);
    assert.equal(db.HostConfig.Memory, 512 * megabyte);
    assert.equal(caddy.HostConfig.Memory, 128 * megabyte);
    for (const { HostConfig } of [app, db, caddy]) {
      assert.deepEqual(HostConfig.LogConfig, {
        Type: "json-file",
        Config: { "max-size": "10m", "max-file": "5" },
      });
    }
  });

  await t.test("only Caddy publishes ports", async () => {
    const [app, db] = await Promise.all([
      server.inspect("app"),
      server.inspect("db"),
    ]);

    assert.deepEqual(app.HostConfig.PortBindings, {});
    assert.deepEqual(db.HostConfig.PortBindings, {});
    assert.deepEqual(await publishedPorts(server, "production"), []);
    assert.deepEqual(await publishedPorts(server, "caddy"), ["80", "443"]);
  });

  await t.test("a client cannot choose its address", async () => {
    const statuses: Array<number | undefined> = [];
    for (const lastByte of [1, 2, 3, 4]) {
      const { status } = await server.request("/api/auth/sign-in/email", {
        headers: { "x-real-ip": `192.0.2.${lastByte}` },
        body: { email: "nobody@example.com", password: "wrong password" },
      });
      statuses.push(status);
    }

    assert.deepEqual(statuses, [401, 401, 401, 429]);
  });

  await t.test(
    "a deploy without migration keeps the data, takes no dump and fails no request",
    async () => {
      const dumpsBefore = await readdir(dumps);
      await server.sql(
        "create table kept (word text); insert into kept values ('espresso')",
      );
      const photo = await importPhoto(server);
      const imported = await server.request(photo);
      assert.equal(imported.status, 200);
      const caddyBefore = await server.inspect("caddy");
      const commit = await server.publish();
      await visitTogether(server);
      const visits = visitUntilStopped(server);
      const startedAt = performance.now();

      await deploy(server, commit);

      const deploySeconds = (performance.now() - startedAt) / 1000;
      assert.ok(deploySeconds < 30, `the deploy took ${deploySeconds} s`); // what the app allows a connection left open
      const answers = await visits.stop();
      assert.deepEqual(
        answers.filter(({ result }) => result !== 200),
        [],
      );
      assert.ok(
        Math.max(...answers.map(({ seconds }) => seconds)) > 0.5,
        "no request waited for the app",
      );
      assert.equal(await server.sql("select word from kept"), "espresso");
      const kept = await server.request(photo);
      assert.equal(kept.status, 200);
      assert.equal(kept.text, imported.text);
      assert.deepEqual(await readdir(dumps), dumpsBefore);
      assert.equal((await server.inspect("caddy")).Id, caddyBefore.Id);
    },
  );

  await t.test(
    "a deploy with a migration dumps the database first",
    async () => {
      for (const day of [1, 2, 3, 4, 5]) {
        await writeFile(
          join(
            dumps,
            `before-migration-2020010${day}T000000Z-000000000000.dump`,
          ),
          "",
        );
      }
      const commit = await server.publish({
        migration: {
          name: "20300101000000_rename",
          sql: 'alter table "kept" rename column "word" to "drink";',
        },
      });

      await deploy(server, commit);

      assert.equal(await server.sql("select drink from kept"), "espresso");
      const files = (await readdir(dumps)).sort();
      assert.equal(files.length, 5);
      assert.equal(
        files[0],
        "before-migration-20200103T000000Z-000000000000.dump",
      );
      const newest = files.at(-1) ?? "";
      assert.match(newest, new RegExp(commit.slice(0, 12)));
      await restore(server, join(dumps, newest), "restored");
      assert.equal(
        await docker(
          ...["exec", server.findContainer("db")],
          ...["psql", "-U", "app", "-d", "restored", "-tAc"],
          "select word from kept",
        ),
        "espresso",
      );
    },
  );

  await t.test("the Compose files follow the commit", async () => {
    const file = join(server.origin, "deploy/production/compose.yml");
    const caddyfile = join(server.origin, "deploy/caddy/Caddyfile");
    await replaceIn(file, "mem_limit: 768m", "mem_limit: 640m");
    await replaceIn(caddyfile, "noindex", "nofollow");
    const caddyBefore = await server.inspect("caddy");

    await deploy(server, await server.publish());

    const app = await server.inspect("app");
    assert.equal(app.HostConfig.Memory, 640 * megabyte);
    const page = await server.request("/");
    assert.equal(page.headers["x-robots-tag"], "nofollow");
    assert.equal((await server.inspect("caddy")).Id, caddyBefore.Id);
  });

  await t.test("only the last 3 images of the app are kept", async () => {
    const other = `${server.name}.invalid/other:${"0".repeat(40)}`;
    await docker("tag", `${server.image}:${await server.publish()}`, other);
    const previous = (await server.deployedImage()).split(":").at(-1) ?? "";
    const commits: Array<string> = [];

    for (const _deploy of [1, 2]) {
      const commit = await server.publish();
      await deploy(server, commit);
      commits.push(commit);
    }

    const tags = await docker(
      ...["image", "ls", "--format", "{{.Tag}}", server.image],
    );
    assert.deepEqual(tags.split("\n").sort(), [previous, ...commits].sort());
    assert.notEqual(await docker("image", "ls", "--quiet", other), "");
  });
});

async function deploy(server: Server, commit: string) {
  const { code, output } = await server.deploy("production", commit);
  assert.equal(code, 0, output);
  assert.equal(await server.deployedImage(), `${server.image}:${commit}`);
}

async function importPhoto(server: Server) {
  await server.runInApp("--eval", createPhoto);
  const urls = await server.runInApp(
    "server/commands/import-image.mjs",
    "/tmp/photo.png",
  );
  return new URL(urls.split("\n")[0] ?? "").pathname;
}

function visitTogether(server: Server) {
  return Promise.all(Array.from({ length: 100 }, () => server.request("/")));
}

function visitUntilStopped(server: Server) {
  let isStopped = false;
  const visit = async () => {
    const startedAt = performance.now();
    const result = await server.request("/health").then(
      ({ status }) => status,
      (error: Error) => error.message,
    );
    return { result, seconds: (performance.now() - startedAt) / 1000 };
  };
  const visits: Array<ReturnType<typeof visit>> = [];
  const visiting = (async () => {
    while (!isStopped) {
      visits.push(visit());
      await sleep(50);
    }
  })();
  return {
    stop: async () => {
      isStopped = true;
      await visiting;
      return Promise.all(visits);
    },
  };
}

async function publishedPorts(server: Server, project: "production" | "caddy") {
  const config = JSON.parse(
    await docker(
      ...["compose", "--project-directory", join(server.root, project)],
      ...["--file", join(server.root, project, "compose.yml")],
      ...["config", "--format", "json"],
    ),
  ) as { services: Record<string, { ports?: Array<{ published: string }> }> };
  return Object.values(config.services).flatMap(({ ports = [] }) =>
    ports.map(({ published }) => published),
  );
}

async function restore(server: Server, dump: string, database: string) {
  const db = server.findContainer("db");
  await docker("cp", dump, `${db}:/tmp/restored.dump`);
  await docker("exec", db, "createdb", "-U", "app", database);
  await docker(
    ...["exec", db, "pg_restore", "-U", "app", "--exit-on-error"],
    ...["-d", database, "/tmp/restored.dump"],
  );
}

async function replaceIn(file: string, text: string, replacement: string) {
  const content = await readFile(file, "utf8");
  assert.ok(content.includes(text));
  await writeFile(file, content.replace(text, replacement));
}
