import { test as base } from "@playwright/test";
import { databaseUrl, dropDatabase, recreateDatabase } from "./database";
import { runCommand } from "./image";

export const test = base.extend<{
  waitForHydration: boolean;
  emptyDatabase: string;
  migratedDatabase: string;
}>({
  waitForHydration: [true, { option: true }],
  page: async ({ page, waitForHydration }, use) => {
    if (waitForHydration) {
      const hydrated = () =>
        page.locator("html[data-hydrated]").waitFor({ state: "attached" });
      const goto = page.goto.bind(page);
      page.goto = async (url, options) => {
        const response = await goto(url, options);
        await hydrated();
        return response;
      };
      const reload = page.reload.bind(page);
      page.reload = async (options) => {
        const response = await reload(options);
        await hydrated();
        return response;
      };
    }
    await use(page);
  },
  // biome-ignore lint/correctness/noEmptyPattern: Playwright reads a fixture's dependencies from this pattern.
  emptyDatabase: async ({}, use) => {
    const name = `app_e2e_${crypto.randomUUID()}`;
    await recreateDatabase(name);
    await use(databaseUrl(name));
    await dropDatabase(name);
  },
  migratedDatabase: async ({ emptyDatabase }, use) => {
    await runCommand("migrate", [], { env: { DB_URL: emptyDatabase } });
    await use(emptyDatabase);
  },
});
