import { parseArgs } from "node:util";
import { sql } from "drizzle-orm";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";
import { runAndExit } from "@/platform/command.server";
import type { Db } from "@/platform/db/database.server";
import { env } from "@/platform/env.server";
import { log } from "@/platform/logger.server";

const migrationsFolder = "migrations";
const pendingExitCode = 20; // apart from 1, a failure, and from Node's and Docker's own codes

await runAndExit({
  failureEvent: "db.migrate_command_failed",
  run: async () => {
    const { values: options } = parseArgs({
      options: { pending: { type: "boolean", default: false } },
    });
    const client = new pg.Client({ connectionString: env.DB_URL });
    try {
      await client.connect();
      await migrateDatabase(drizzle({ client }), options);
    } finally {
      await client.end();
    }
  },
});

async function migrateDatabase(
  db: NodePgDatabase,
  options: { pending: boolean },
) {
  const pending = await listPendingMigrations(db);
  if (options.pending) {
    log.info("db.migrations_checked", { pending });
    process.exitCode = pending.length > 0 ? pendingExitCode : 0;
  } else {
    await migrate(db, { migrationsFolder });
    log.info("db.migrations_applied", { applied: pending });
  }
}

async function listPendingMigrations(db: Db) {
  const applied = await listAppliedMigrations(db);
  return readMigrationFiles({ migrationsFolder })
    .map(({ name }) => name)
    .filter((name) => !applied.has(name));
}

async function listAppliedMigrations(db: Db) {
  const [table] = await db
    .select({ exists: sql<boolean>`name is not null` })
    .from(sql`to_regclass('drizzle.__drizzle_migrations') as name`);
  if (!table?.exists) {
    return new Set<string>();
  }
  const rows = await db
    .select({ name: sql<string>`name` })
    .from(sql`drizzle.__drizzle_migrations`);
  return new Set(rows.map(({ name }) => name));
}
