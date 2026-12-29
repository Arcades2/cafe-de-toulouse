import { HttpResponse, http } from "msw";
import type { SetupServer } from "msw/node";
import { afterEach, describe, expect, test } from "vitest";
import { startMocks } from "@/mocks/start.server";

const pingUrl = "https://api.example.test/ping";

const apis = {
  ping: {
    enabled: true,
    handlers: [http.get(pingUrl, () => HttpResponse.json({ mocked: true }))],
  },
  geocoding: {
    enabled: false,
    handlers: [
      http.post("https://geocoding.example.test/search", () =>
        HttpResponse.json({ places: [] }),
      ),
    ],
  },
};

const started: Array<SetupServer> = [];

async function start(appEnv: string | undefined) {
  const server = await startMocks({
    appEnv,
    loadApis: () => Promise.resolve(apis),
  });
  if (server) {
    started.push(server);
  }
  return server;
}

afterEach(() => {
  for (const server of started.splice(0)) {
    server.close();
  }
});

describe("startMocks", () => {
  test.each(["local", "preproduction"])(
    "answers with the enabled handlers in %s",
    async (appEnv) => {
      await start(appEnv);

      const response = await fetch(pingUrl);

      expect(await response.json()).toEqual({ mocked: true });
    },
  );

  test.each(["production", undefined, "", "Local", "staging"])(
    "loads nothing when APP_ENV is %j",
    async (appEnv) => {
      let loaded = false;
      const loadApis = () => {
        loaded = true;
        return Promise.resolve(apis);
      };

      await expect(startMocks({ appEnv, loadApis })).resolves.toBeUndefined();
      expect(loaded).toBe(false);
    },
  );

  test("leaves out the handlers of a disabled API", async () => {
    const server = await start("local");

    expect(server?.listHandlers()).toHaveLength(1);
  });

  test("starts nothing when no API is enabled", async () => {
    await expect(
      startMocks({
        appEnv: "local",
        loadApis: () =>
          Promise.resolve({ ping: { ...apis.ping, enabled: false } }),
      }),
    ).resolves.toBeUndefined();
  });
});
