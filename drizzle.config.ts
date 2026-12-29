import { defineConfig } from "drizzle-kit";

// Migrations are SQL files committed under migrations/; `make db-migrate`
// applies them locally. Never `drizzle-kit push`.
export default defineConfig({
  dialect: "postgresql",
  schema: "./src/platform/db/schema",
  out: "./migrations",
  dbCredentials: { url: process.env.DB_URL ?? "" },
});
