import { e2eDatabase, e2eDatabaseUrl, recreateDatabase } from "./database";
import { runCommand } from "./image";

// biome-ignore lint/style/noDefaultExport: Playwright loads globalSetup as the default export.
export default async function globalSetup() {
  await recreateDatabase(e2eDatabase);
  const { code, output } = await runCommand("migrate", [], {
    env: { DB_URL: e2eDatabaseUrl },
  });
  if (code !== 0) {
    throw new Error(`The image could not migrate its database:\n${output}`);
  }
}
