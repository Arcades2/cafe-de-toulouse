import { useNitroHooks } from "nitro/app";
import { backgroundTasks } from "./background.server";
import { log } from "./logger.server";
import { shutdownTimeoutSeconds } from "./shutdown-timeout";

export function exitOnceBackgroundTasksSettle() {
  // biome-ignore lint/correctness/useHookAtTopLevel: Nitro's hooks, not React's.
  const hooks = useNitroHooks();
  let stoppedAt: number | undefined;

  hooks.hook("shutdown", () => {
    stoppedAt = performance.now();
  });
  hooks.hook("close", async () => {
    const now = performance.now();
    const elapsedMs = now - (stoppedAt ?? now);
    const settled = await backgroundTasks.settled({
      timeoutMs: Math.max(0, shutdownTimeoutSeconds * 1000 - elapsedMs),
    });
    if (!settled) {
      log.warn("app.background_tasks_abandoned");
    }
    process.exit(0);
  });
}
