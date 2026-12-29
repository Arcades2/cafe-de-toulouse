import { sql } from "drizzle-orm";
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
  return row?.pid;
}

async function terminateConnection(pid: number | undefined) {
  const db = createDatabase(databaseUrl("postgres"), captureLog().log);
  await db.execute(sql`select pg_terminate_backend(${pid})`);
}
