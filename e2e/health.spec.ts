import { createServer } from "node:net";
import { expect } from "@playwright/test";
import { listenOnFreePort, test } from "./server";

test("/health succeeds while the database answers", async ({ baseURL }) => {
  const health = await fetch(`${baseURL}/health`);

  expect(health.status).toBe(200);
  expect(health.headers.get("cache-control")).toBe("no-store");
  expect(await health.text()).toBe("ok");
});

test("/health fails without a detail when the database is down", async ({
  startServer,
}) => {
  const server = await startServer({
    env: { DB_URL: "postgres://app:app@localhost:1/app" },
  });
  await server.listening();

  const health = await fetch(`${server.url}/health`);

  expect(health.status).toBe(503);
  expect(await health.text()).toBe("unavailable");
  expect(server.output()).toContain("health.database_unreachable");
});

test("/health fails when the database accepts connections but never answers", async ({
  startServer,
}) => {
  const mute = createServer();
  const port = await listenOnFreePort(mute);
  const server = await startServer({
    env: { DB_URL: `postgres://app:app@localhost:${port}/app` },
  });
  await server.listening();

  const health = await fetch(`${server.url}/health`);

  expect(health.status).toBe(503);
  mute.close();
});
