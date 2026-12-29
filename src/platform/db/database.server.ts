import { drizzle } from "drizzle-orm/node-postgres";
import type { PgAsyncDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import pg from "pg";
import type { Log } from "@/platform/logger.server";

export function createDatabase(connectionString: string, log: Log): Db {
  const pool = new pg.Pool({ connectionString });
  pool.on("error", (error) => {
    log.warn("db.connection_lost", { code: codeOf(error) });
  });
  return drizzle({ client: pool });
}

export type Db = PgAsyncDatabase<PgQueryResultHKT>;
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

function codeOf(error: Error) {
  return "code" in error ? error.code : undefined;
}
