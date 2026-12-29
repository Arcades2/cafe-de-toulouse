import { expect } from "@playwright/test";
import { query } from "./database";
import { test } from "./fixtures";
import { runCommand } from "./image";

for (const appEnv of ["local", "preproduction"]) {
  test(`seed fills an empty ${appEnv} database once`, async ({
    migratedDatabase,
  }) => {
    const env = { DB_URL: migratedDatabase, APP_ENV: appEnv };

    const first = await runCommand("seed", [], { env });
    expect(first.output).toContain("Sign in as admin@example.com");
    expect(first.code).toBe(0);
    expect(await countUsers(migratedDatabase)).toBe(46);

    const second = await runCommand("seed", [], { env });
    expect(second.code).toBe(1);
    expect(second.output).toContain("already has users");
    expect(await countUsers(migratedDatabase)).toBe(46);
  });
}

for (const appEnv of ["production", "prod", ""]) {
  test(`seed refuses to run when APP_ENV is "${appEnv}"`, async ({
    migratedDatabase,
  }) => {
    const { code, output } = await runCommand("seed", [], {
      env: { DB_URL: migratedDatabase, APP_ENV: appEnv },
    });

    expect(code).toBe(1);
    expect(output).toContain("Refused: APP_ENV");
    expect(await countUsers(migratedDatabase)).toBe(0);
  });
}

async function countUsers(url: string) {
  const [row] = await query<{ count: number }>(
    url,
    'select count(*)::int as count from "user"',
  );
  return row?.count;
}
