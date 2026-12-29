import { setTimeout as delay } from "node:timers/promises";
import { sql } from "drizzle-orm";
import { scrubText } from "@/lib/scrub-text";
import { db } from "@/platform/db/client.server";
import { log } from "./logger.server";

export async function answerHealthCheck() {
  const isHealthy = await databaseAnswers();
  return new Response(isHealthy ? "ok" : "unavailable", {
    status: isHealthy ? 200 : 503, // Service Unavailable
    headers: { "Cache-Control": "no-store" },
  });
}

async function databaseAnswers() {
  const timer = new AbortController();
  try {
    await Promise.race([
      db.execute(sql`select 1`),
      failAfterTimeout(timer.signal),
    ]);
    return true;
  } catch (error) {
    log.warn("health.database_unreachable", { reason: reasonOf(error) });
    return false;
  } finally {
    timer.abort();
  }
}

async function failAfterTimeout(signal: AbortSignal) {
  await delay(timeoutMs, undefined, { signal });
  throw new Error("timeout");
}

function reasonOf(error: unknown) {
  const cause = error instanceof Error ? (error.cause ?? error) : error;
  if (!(cause instanceof Error)) {
    return typeof cause;
  }
  return "code" in cause ? cause.code : scrubText(cause.message);
}

const timeoutMs = 5000;
