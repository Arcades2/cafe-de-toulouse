import { env } from "@/platform/env.server";
import { log } from "@/platform/logger.server";
import { createDatabase } from "./database.server";

export const db = createDatabase(env.DB_URL, log);
