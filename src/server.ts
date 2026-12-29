import "@/platform/sentry.server";

import handler, { createServerEntry } from "@tanstack/react-start/server-entry";
import { startMocks } from "@/mocks/start.server";
import { paraglideMiddleware } from "@/paraglide/server";
import { env } from "@/platform/env.server";
import { answerHealthCheck } from "@/platform/health.server";
import { exitOnceBackgroundTasksSettle } from "@/platform/shutdown.server";

await startMocks({ appEnv: env.APP_ENV });
if (import.meta.env.PROD) {
  exitOnceBackgroundTasksSettle();
}

export default createServerEntry({
  fetch(request) {
    if (new URL(request.url).pathname === "/health") {
      return answerHealthCheck();
    }
    return paraglideMiddleware(request, () => handler.fetch(request));
  },
});
