import { StartClient } from "@tanstack/react-start/client";
import { StrictMode, startTransition } from "react";
import { hydrateRoot } from "react-dom/client";
import { startErrorReporting } from "@/platform/sentry.client";

const errorHandlers = import.meta.env.SENTRY_DSN
  ? startErrorReporting({
      dsn: import.meta.env.SENTRY_DSN,
      environment: import.meta.env.SENTRY_ENVIRONMENT,
    })
  : {};

startTransition(() => {
  hydrateRoot(
    document,
    <StrictMode>
      <StartClient />
    </StrictMode>,
    errorHandlers,
  );
});
