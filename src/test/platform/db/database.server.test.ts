import { sql } from "drizzle-orm";
import pg from "pg";
import { describe, expect, test, vi } from "vitest";
import { createDatabase, type Db } from "@/platform/db/database.server";
import { captureLog } from "@/test/capture-log";
import { databaseUrl } from "@/test/test-databases";

describe("createDatabase", () => {
  test("survives the loss of an idle connection, logs it and opens another one", async () => {
    const { log, lines } = captureLog();
    const db = createDatabase(databaseUrl("postgres"), log);
    const pid = await connectionPid(db);

    await terminateConnection(pid);

    await vi.waitFor(() => expect(lines).toEqual([connectionLost]));
    expect(await connectionPid(db)).not.toBe(pid);
  });
});

const adminShutdown = "57P01";
const connectionLost = expect.objectContaining({
  level: "warn",
  event: "db.connection_lost",
  code: adminShutdown,
});

async function connectionPid(db: Db) {
  const [row] = await db
    .select({ pid: sql<number>`pid` })
    .from(sql`pg_backend_pid() as pid`);
  if (!row) {
    throw new Error("Postgres returned no backend pid.");
  }
  return row.pid;
}

async function terminateConnection(pid: number) {
  const client = new pg.Client({ connectionString: databaseUrl("postgres") });
  await client.connect();
  try {
    await client.query("select pg_terminate_backend($1)", [pid]);
  } finally {
    await client.end();
  }
}
