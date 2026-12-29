import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import type { Tx } from "@/platform/db/database.server";

export const e2eDatabase = "app_e2e";
export const e2eDatabaseUrl = databaseUrl(e2eDatabase);

export function databaseUrl(database: string) {
  // biome-ignore lint/style/noProcessEnv: where the compose runs Postgres, read by tests only.
  const url = new URL(process.env.DB_URL ?? "");
  url.pathname = `/${database}`;
  return url.toString();
}

export async function recreateDatabase(database: string) {
  await dropDatabase(database);
  await query(databaseUrl("postgres"), `create database "${database}"`);
}

export async function dropDatabase(database: string) {
  await query(
    databaseUrl("postgres"),
    `drop database if exists "${database}" with (force)`,
  );
}

export async function query<Row extends pg.QueryResultRow>(
  connectionString: string,
  statement: string,
) {
  const client = new pg.Client({ connectionString });
  await client.connect();
  try {
    const { rows } = await client.query<Row>(statement);
    return rows;
  } finally {
    await client.end();
  }
}

export async function inE2eTransaction<Result>(
  write: (tx: Tx) => Promise<Result>,
) {
  const pool = new pg.Pool({ connectionString: e2eDatabaseUrl });
  try {
    return await drizzle({ client: pool }).transaction(write);
  } finally {
    await pool.end();
  }
}
