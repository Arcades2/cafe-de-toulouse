import "@/platform/sentry.server";

import handler, { createServerEntry } from "@tanstack/react-start/server-entry";
import { startMocks } from "@/mocks/start.server";
import { paraglideMiddleware } from "@/paraglide/server";
import { env } from "@/platform/env.server";
import { exitOnceBackgroundTasksSettle } from "@/platform/shutdown.server";

await startMocks({ context: env.APP_ENV });
if (import.meta.env.PROD) {
  exitOnceBackgroundTasksSettle();
}

export default createServerEntry({
  fetch(request) {
    return paraglideMiddleware(request, () => handler.fetch(request));
  },
});
