import { expect } from "@playwright/test";
import { databaseUrl, dropDatabase, query, recreateDatabase } from "./database";
import { test as base } from "./fixtures";
import { runCommand } from "./image";

const test = base.extend<{ database: string }>({
  // biome-ignore lint/correctness/noEmptyPattern: Playwright reads a fixture's dependencies from this pattern.
  database: async ({}, use) => {
    const name = `app_e2e_${crypto.randomUUID()}`;
    await recreateDatabase(name);
    const url = databaseUrl(name);
    await runCommand("migrate", [], { env: { DB_URL: url } });
    await use(url);
    await dropDatabase(name);
  },
});

for (const appEnv of ["local", "preproduction"]) {
  test(`seed fills an empty ${appEnv} database once`, async ({ database }) => {
    const env = { DB_URL: database, APP_ENV: appEnv };

    const first = await runCommand("seed", [], { env });
    expect(first.output).toContain("Sign in as admin@example.com");
    expect(first.code).toBe(0);
    expect(await countUsers(database)).toBe(46);

    const second = await runCommand("seed", [], { env });
    expect(second.code).toBe(1);
    expect(second.output).toContain("already has users");
    expect(await countUsers(database)).toBe(46);
  });
}

for (const appEnv of ["production", "prod", ""]) {
  test(`seed refuses to run when APP_ENV is "${appEnv}"`, async ({
    database,
  }) => {
    const { code, output } = await runCommand("seed", [], {
      env: { DB_URL: database, APP_ENV: appEnv },
    });

    expect(code).toBe(1);
    expect(output).toContain("Refused: APP_ENV");
    expect(await countUsers(database)).toBe(0);
  });
}

async function countUsers(url: string) {
  const [row] = await query<{ count: number }>(
    url,
    'select count(*)::int as count from "user"',
  );
  return row?.count;
}
