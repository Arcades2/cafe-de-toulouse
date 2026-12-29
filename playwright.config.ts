import { defineConfig, devices } from "@playwright/test";
import { e2eDatabaseUrl } from "./e2e/database";
import { imageDirectory, serverFile } from "./e2e/image";
import { e2eImagesDirectory } from "./e2e/imported-images";

const port = 4173;

// The tests run in a container of the production image, which holds the app in
// `imageDirectory` and mounts this repo beside it (`make test-e2e`). The
// browsers run in the playwright service, which reaches this container's
// localhost through `exposeNetwork`.
export default defineConfig({
  testDir: "e2e",
  globalSetup: "./e2e/global-setup.ts",
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: `http://localhost:${port}`,
    trace: "retain-on-failure",
    connectOptions: {
      wsEndpoint: "ws://playwright:3000/",
      exposeNetwork: "<loopback>",
    },
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  // The image's server, started as its CMD does, on the e2e database. Emails go to Mailpit (SMTP_URL of the compose).
  webServer: {
    command: `node ${serverFile}`,
    cwd: imageDirectory,
    url: `http://localhost:${port}`,
    reuseExistingServer: false,
    env: {
      PORT: String(port),
      DB_URL: e2eDatabaseUrl,
      IMAGES_DIR: e2eImagesDirectory,
    },
  },
});
