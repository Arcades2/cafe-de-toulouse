import { log } from "@/platform/logger.server";
import type { MockedApi } from "./apis";

export async function startMocks({
  context,
  loadApis = importMockedApis,
}: {
  context: string | undefined;
  loadApis?: () => Promise<Record<string, MockedApi>>;
}) {
  if (context === undefined || !mockedContexts.includes(context)) {
    return;
  }
  const { setupServer } = await import("msw/node");
  const enabledApis = Object.entries(await loadApis()).filter(
    ([, api]) => api.enabled,
  );
  if (enabledApis.length === 0) {
    return;
  }

  const server = setupServer(...enabledApis.flatMap(([, api]) => api.handlers));
  server.listen({ onUnhandledFrame: "bypass" });
  log.info("mocks.started", { apis: enabledApis.map(([name]) => name) });
  return server;
}

async function importMockedApis(): Promise<Record<string, MockedApi>> {
  const { mockedApis } = await import("./apis");
  return mockedApis;
}

const mockedContexts: ReadonlyArray<string> = ["preproduction", "local"];
