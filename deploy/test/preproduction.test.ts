import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { readdir, readFile, stat, symlink, writeFile } from "node:fs/promises";
import { createServer as createTcpServer } from "node:net";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import {
  assertNoSecret,
  createServer,
  docker,
  preproduction,
  type Server,
  waitFor,
} from "./server.ts";

const megabyte = 1024 * 1024;
const sharedPassword = "the password the team shares";
const firstRelease = "release/1.0.0";
const secondRelease = "release/1.1.0";

const possibleTokens = [
  "account.access_token",
  "account.access_token_expires_at",
  "account.id_token",
  "account.password",
  "account.refresh_token",
  "account.refresh_token_expires_at",
  "rate_limit.key",
  "session.token",
  "verification.identifier",
  "verification.value",
];

test("pre-production runs beside production, on a copy of its data", async (t) => {
  const server = await createServer("preproduction");
  await deploy(server, "production", await server.publish());
  await server.joinNetwork("mail");
  await signUpAda(server);
  const photo = await server.importPhoto();
  const productionFiles = await describeImages(server, "production");
  const productionRows = await describeRows(server);

  await t.test("a release's first deploy copies the accounts", async () => {
    await deploy(
      server,
      preproduction,
      await server.publish({ branch: firstRelease }),
    );

    assert.equal(
      await server.sql(
        'select email, password from "user" join account on user_id = "user".id',
        preproduction,
      ),
      "ada@example.com|a hash",
    );
  });

  await t.test("but no session and no token", async () => {
    for (const table of ["session", "verification", "rate_limit"]) {
      assert.equal(
        await server.sql(`select count(*) from ${table}`, preproduction),
        "0",
        table,
      );
    }
    assert.equal(
      await server.sql(
        "select coalesce(access_token, refresh_token, id_token) is null from account",
        preproduction,
      ),
      "t",
    );
  });

  await t.test("and every column that may hold a token is known", async () => {
    const columns = await server.sql(
      `select table_name || '.' || column_name from information_schema.columns
      where table_schema = 'public'
      and (column_name ~ 'token|secret|password|key|code|otp|value|identifier'
        or table_name ~ 'session|verification|token')
      and column_name !~ '^(id|user_id|created_at|updated_at|expires_at|ip_address|user_agent|impersonated_by)$'
      order by 1`,
    );

    assert.deepEqual(columns.split("\n"), possibleTokens);
  });

  await t.test("nobody gets in while no password is set", async () => {
    for (const path of ["/", "/health", photo]) {
      const answer = await visit(server, path, sharedPassword);
      assert.equal(answer.status, 401, path);
    }
    const site = await server.request("/health");
    assert.equal(site.status, 200);
  });

  await t.test(
    "the password, once set, comes with production's next deploy",
    async () => {
      const hash = await docker(
        ...["exec", server.findContainer("caddy"), "sh", "-c"],
        `echo '${sharedPassword}' | caddy hash-password`,
      );
      await writeFile(
        join(server.root, "secrets/preproduction-password"),
        `${hash}\n`,
      );
      await deploy(server, "production", await server.publish());

      const denied = await server.request("/", { site: preproduction });
      assert.equal(denied.status, 401);
      assert.match(robotsTag(denied), /noindex/);
      const wrong = await visit(server, "/", "a wrong password");
      assert.equal(wrong.status, 401);
      const page = await visit(server, "/", sharedPassword);
      assert.equal(page.status, 200);
      assert.match(robotsTag(page), /noindex/);
      const copied = await visit(server, photo, sharedPassword);
      assert.equal(copied.status, 200);
      const site = await server.request("/");
      assert.equal(site.status, 200);
    },
  );

  await t.test("memory is limited, and no port is published", async () => {
    const app = await server.inspect("app", preproduction);
    const db = await server.inspect("db", preproduction);

    assert.equal(app.HostConfig.Memory, 512 * megabyte);
    assert.equal(db.HostConfig.Memory, 256 * megabyte);
    for (const { HostConfig } of [app, db]) {
      assert.deepEqual(HostConfig.PortBindings, {});
      assert.deepEqual(HostConfig.LogConfig, {
        Type: "json-file",
        Config: { "max-size": "10m", "max-file": "5" },
      });
    }
  });

  await t.test(
    "a second deploy of the release keeps the data, and sends no email even with a mail server in its secrets",
    async () => {
      const connections: Array<string> = [];
      const mailServer = createTcpServer((socket) => {
        connections.push(String(socket.remoteAddress));
        socket.end();
      });
      await new Promise<void>((resolve) => mailServer.listen(1025, resolve));
      await server.sql(
        `create table kept (word text); insert into kept values ('espresso')`,
        preproduction,
      );
      await server.sql(
        `insert into "user" (id, name, email) values (gen_random_uuid(), 'Bob', 'bob@example.com')`,
      );
      await server.configure(
        {
          BETTER_AUTH_SECRET: "a-secret-that-only-pre-production-uses",
          SMTP_URL: "smtp://mail:1025",
          RESEND_API_KEY: "re_slipped",
          MAIL_FROM: "Cafe <cafe@example.com>",
        },
        preproduction,
      );
      const caddyBefore = await server.inspect("caddy");
      const configBefore = await describeCaddy(server);

      await deploy(
        server,
        preproduction,
        await server.publish({ branch: firstRelease }),
      );

      assert.equal(
        await server.sql("select word from kept", preproduction),
        "espresso",
      );
      assert.equal(
        await server.sql('select count(*) from "user"', preproduction),
        "1",
      );
      const { status } = await server.request(
        "/api/auth/request-password-reset",
        {
          site: preproduction,
          headers: authorization(sharedPassword),
          body: { email: "ada@example.com" },
        },
      );
      assert.equal(status, 200);
      await waitFor("the email to be given up", async () =>
        (
          await docker("logs", server.findContainer("app", preproduction))
        ).includes('"level":"error"'),
      );
      await sleep(500); // for a connection under way to arrive
      mailServer.close();
      assert.deepEqual(connections, []);
      const { Config } = await server.inspect("app", preproduction);
      assert.ok(!Config.Env.includes("RESEND_API_KEY=re_slipped"));
      const caddyAfter = await server.inspect("caddy");
      assert.equal(caddyAfter.Id, caddyBefore.Id);
      assert.equal(caddyAfter.State.StartedAt, caddyBefore.State.StartedAt);
      assert.deepEqual(await describeCaddy(server), configBefore);
      await server.sql(`delete from "user" where name = 'Bob'`);
    },
  );

  await t.test(
    "an image deleted in pre-production stays whole in production",
    async () => {
      const id = photo.split("/")[2] ?? "";
      const file = `images/${id}/480.webp`;
      const [original, copy] = await Promise.all(
        ["production", preproduction].map((environment) =>
          stat(join(server.root, environment, file)),
        ),
      );
      assert.equal(copy?.ino, original?.ino, "the copy is not a hard link");

      await server.runIn(preproduction, "server/commands/delete-image.mjs", id);

      const gone = await visit(server, photo, sharedPassword);
      assert.equal(gone.status, 404);
      const kept = await server.request(photo);
      assert.equal(kept.status, 200);
      assert.deepEqual(
        await describeImages(server, "production"),
        productionFiles,
      );
      assert.equal(await describeRows(server), productionRows);
    },
  );

  await t.test("stopped by hand, it starts again with its data", async () => {
    await compose(server, "stop");
    const { State } = await server.inspect("app", preproduction);
    assert.equal(State.Running, false);

    await compose(server, "up", "--detach", "--wait");

    assert.equal((await visit(server, "/", sharedPassword)).status, 200);
    assert.equal(
      await server.sql("select word from kept", preproduction),
      "espresso",
    );
  });

  await t.test("another release starts from a new copy", async () => {
    await writeFile(
      join(server.root, preproduction, "dumps/before-migration-old.dump"),
      "",
    );

    await deploy(
      server,
      preproduction,
      await server.publish({ branch: secondRelease }),
    );

    assert.equal(
      await server.sql("select to_regclass('kept') is null", preproduction),
      "t",
    );
    assert.equal((await visit(server, photo, sharedPassword)).status, 200);
    assert.deepEqual(
      await readdir(join(server.root, preproduction, "dumps")),
      [],
    );
  });

  await t.test("removed, it leaves nothing, and production whole", async () => {
    const before = await server.inspect("app");

    const removed = await server.deploy("remove", preproduction);

    assert.equal(removed.code, 0, removed.output);
    assertNoSecret(removed.output);
    assert.equal(await listPreproduction(server), "");
    assert.equal(existsSync(join(server.root, preproduction)), false);
    assert.ok(existsSync(join(server.root, "secrets/preproduction.env")));
    const tags = await docker(
      ...["image", "ls", "--format", "{{.Tag}}", server.image],
    );
    assert.equal(tags.split("\n").length, 2);
    const after = await server.inspect("app");
    assert.equal(after.State.StartedAt, before.State.StartedAt);
    assert.equal((await server.request(photo)).status, 200);
    assert.deepEqual(
      await describeImages(server, "production"),
      productionFiles,
    );
    assert.equal(await describeRows(server), productionRows);
  });

  await t.test("removed twice, there is nothing to do", async () => {
    const { code, output } = await server.deploy("remove", preproduction);

    assert.equal(code, 0, output);
  });

  await t.test("a link to production is removed, never followed", async () => {
    await symlink("production", join(server.root, preproduction));

    const { code, output } = await server.deploy("remove", preproduction);

    assert.equal(code, 0, output);
    assert.equal(existsSync(join(server.root, preproduction)), false);
    assert.deepEqual(
      await describeImages(server, "production"),
      productionFiles,
    );
    assert.equal((await server.request("/health")).status, 200);
  });
});

async function deploy(
  server: Server,
  environment: "production" | "preproduction",
  commit: string,
) {
  const { code, output } = await server.deploy(environment, commit);
  assert.equal(code, 0, output);
  assertNoSecret(output);
  assert.equal(
    await server.deployedImage(environment),
    `${server.image}:${commit}`,
  );
}

function signUpAda(server: Server) {
  return server.sql(`
    with ada as (
      insert into "user" (id, name, email, email_verified)
      values (gen_random_uuid(), 'Ada', 'ada@example.com', true) returning id
    ), signed_in as (
      insert into session (id, expires_at, token, updated_at, user_id)
      select gen_random_uuid(), now() + interval '1 day', 'a token', now(), id from ada
    ), verifying as (
      insert into verification (id, identifier, value, expires_at)
      select gen_random_uuid(), 'reset-password:a token', id, now() + interval '1 day' from ada
    ), counted as (
      insert into rate_limit (id, key, count, last_request)
      values (gen_random_uuid(), '192.0.2.1/sign-in', 1, 1)
    )
    insert into account (id, account_id, provider_id, user_id, access_token, refresh_token, id_token, password, updated_at)
    select gen_random_uuid(), 'ada', 'google', id, 'an access token', 'a refresh token', 'an id token', 'a hash', now() from ada
  `);
}

function visit(server: Server, path: string, password: string) {
  return server.request(path, {
    site: preproduction,
    headers: authorization(password),
  });
}

function robotsTag({ headers }: Awaited<ReturnType<typeof visit>>) {
  return String(headers["x-robots-tag"]);
}

function authorization(password: string) {
  const credentials = Buffer.from(`cafe:${password}`).toString("base64");
  return { authorization: `Basic ${credentials}` };
}

async function describeImages(server: Server, environment: string) {
  const directory = join(server.root, environment, "images");
  const entries = await readdir(directory, { recursive: true });
  return Promise.all(
    [".", ...entries.sort()].map(async (name) => {
      const path = join(directory, name);
      const stats = await stat(path);
      const { uid, gid, mode, mtimeMs } = stats;
      const content = stats.isFile()
        ? createHash("sha256")
            .update(await readFile(path))
            .digest("hex")
        : "";
      return [name, uid, gid, mode, mtimeMs, content].join(" ");
    }),
  );
}

async function describeRows(server: Server) {
  const tables = ['"user"', "account", "session", "verification", "images"];
  const rows: Array<string> = [];
  for (const table of tables) {
    rows.push(await server.sql(`select * from ${table} order by 1`));
  }
  return rows.join("\n");
}

async function describeCaddy(server: Server) {
  const directory = join(server.root, "caddy");
  const files = await readdir(directory, { recursive: true });
  const stats = await Promise.all(
    files.sort().map((file) => stat(join(directory, file))),
  );
  return files.map((file, index) => [file, stats[index]?.mtimeMs]);
}

function compose(server: Server, ...args: Array<string>) {
  const directory = join(server.root, preproduction);
  return docker(
    ...["compose", "--project-directory", directory],
    ...["--file", join(directory, "compose.yml"), ...args],
  );
}

async function listPreproduction(server: Server) {
  const filter = [
    ...["--quiet", "--filter"],
    `label=com.docker.compose.project=${server.name}-preproduction`,
  ];
  const lists = await Promise.all([
    docker("ps", "--all", ...filter),
    docker("network", "ls", ...filter),
    docker("volume", "ls", ...filter),
  ]);
  return lists.join("");
}
