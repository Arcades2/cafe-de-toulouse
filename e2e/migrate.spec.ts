import { cp, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect } from "@playwright/test";
import { databaseUrl, dropDatabase, query, recreateDatabase } from "./database";
import { test as base } from "./fixtures";
import { imageDirectory, runCommand } from "./image";

const test = base.extend<{ emptyDatabase: string }>({
  // biome-ignore lint/correctness/noEmptyPattern: Playwright reads a fixture's dependencies from this pattern.
  emptyDatabase: async ({}, use) => {
    const name = `app_e2e_${crypto.randomUUID()}`;
    await recreateDatabase(name);
    await use(databaseUrl(name));
    await dropDatabase(name);
  },
});

const pendingExitCode = 20;

test("migrate tells what is pending, then brings an empty database up to date", async ({
  emptyDatabase,
}) => {
  const env = { DB_URL: emptyDatabase };

  const before = await runCommand("migrate", ["--pending"], { env });
  expect(before.code).toBe(pendingExitCode);
  expect(before.output).toContain("20261214124819_core");
  expect(await tables(emptyDatabase)).toEqual([]);

  expect((await runCommand("migrate", [], { env })).code).toBe(0);
  expect(await tables(emptyDatabase)).toContain("user");

  expect((await runCommand("migrate", ["--pending"], { env })).code).toBe(0);
  expect((await runCommand("migrate", [], { env })).code).toBe(0);
});

test("a migration that fails undoes the ones applied with it", async ({
  emptyDatabase,
}) => {
  const env = { DB_URL: emptyDatabase };
  await runCommand("migrate", [], { env });
  const before = await tables(emptyDatabase);
  const cwd = await mkdtemp(join(tmpdir(), "migrate-"));
  await cp(`${imageDirectory}/migrations`, `${cwd}/migrations`, {
    recursive: true,
  });
  await addMigration(cwd, "20990101000000_valid", "create table valid ()");
  await addMigration(
    cwd,
    "20990101000001_broken",
    "insert into absent values (1)",
  );

  const migrated = await runCommand("migrate", [], { env, cwd });

  expect(migrated.code).toBe(1);
  expect(migrated.output).toContain("db.migrate_command_failed");
  expect(await tables(emptyDatabase)).toEqual(before);
  const pending = await runCommand("migrate", ["--pending"], { env, cwd });
  expect(pending.code).toBe(pendingExitCode);
  expect(pending.output).toContain("20990101000000_valid");
  await rm(cwd, { recursive: true });
});

test("migrate --pending does not mistake an unreachable database for an answer", async () => {
  const { code } = await runCommand("migrate", ["--pending"], {
    env: { DB_URL: "postgres://app:app@localhost:1/app" },
  });

  expect(code).toBe(1);
});

test("migrate runs with Sentry on", async ({ emptyDatabase }) => {
  const { code, output } = await runCommand("migrate", ["--pending"], {
    env: {
      DB_URL: emptyDatabase,
      SENTRY_DSN: "https://key@localhost:1/1",
    },
  });

  expect(output).toContain("db.migrations_checked");
  expect(code).toBe(pendingExitCode);
});

test("migrate refuses an option it does not know, and applies nothing", async ({
  emptyDatabase,
}) => {
  const { code } = await runCommand("migrate", ["--pendign"], {
    env: { DB_URL: emptyDatabase },
  });

  expect(code).toBe(1);
  expect(await tables(emptyDatabase)).toEqual([]);
});

async function addMigration(cwd: string, name: string, sql: string) {
  await mkdir(`${cwd}/migrations/${name}`);
  await writeFile(`${cwd}/migrations/${name}/migration.sql`, sql);
}

async function tables(url: string) {
  const rows = await query<{ name: string }>(
    url,
    "select table_name as name from information_schema.tables where table_schema = 'public' order by 1",
  );
  return rows.map(({ name }) => name);
}
