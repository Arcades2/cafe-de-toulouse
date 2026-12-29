import { parseArgs } from "node:util";
import { sql } from "drizzle-orm";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";
import { env } from "@/platform/env.server";
import { log } from "@/platform/logger.server";

const { values: options } = parseArgs({
  options: { pending: { type: "boolean", default: false } },
});
const migrationsFolder = "migrations";
const pendingExitCode = 20; // apart from 1, a failure, and from Node's and Docker's own codes

const client = new pg.Client({ connectionString: env.DB_URL });
try {
  await client.connect();
  const db = drizzle({ client });
  const pending = await listPendingMigrations(db);
  if (options.pending) {
    log.info("db.migrations_checked", { pending });
    process.exitCode = pending.length > 0 ? pendingExitCode : 0;
  } else {
    await migrate(db, { migrationsFolder });
    log.info("db.migrations_applied", { applied: pending });
  }
} catch (error) {
  log.error("db.migration_failed", error);
  process.exitCode = 1;
} finally {
  await client.end();
}

async function listPendingMigrations(db: NodePgDatabase) {
  const applied = await listAppliedMigrations(db);
  return readMigrationFiles({ migrationsFolder })
    .map(({ name }) => name)
    .filter((name) => !applied.has(name));
}

async function listAppliedMigrations(db: NodePgDatabase) {
  const { rows: tables } = await db.execute<{ exists: boolean }>(
    sql`select to_regclass('drizzle.__drizzle_migrations') is not null as exists`,
  );
  if (!tables[0]?.exists) {
    return new Set<string>();
  }
  const { rows } = await db.execute<{ name: string }>(
    sql`select name from drizzle.__drizzle_migrations`,
  );
  return new Set(rows.map(({ name }) => name));
}
