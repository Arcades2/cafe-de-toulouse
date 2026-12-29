import { integer, snakeCase, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { generateId } from "@/platform/db/id";

export const imageFormats = ["jpeg", "png", "webp"] as const;

export const images = snakeCase.table("images", {
  id: uuid().primaryKey().$defaultFn(generateId),
  width: integer().notNull(),
  height: integer().notNull(),
  format: text({ enum: imageFormats }).notNull(),
  createdAt: timestamp({ withTimezone: true }).defaultNow().notNull(),
});
