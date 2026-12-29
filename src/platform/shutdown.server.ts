import { useNitroHooks } from "nitro/app";
import { backgroundTasks } from "./background.server";
import { log } from "./logger.server";
import { shutdownTimeoutSeconds } from "./shutdown-timeout";

export function exitOnceBackgroundTasksSettle() {
  // biome-ignore lint/correctness/useHookAtTopLevel: Nitro's hooks, not React's.
  const hooks = useNitroHooks();
  let deadline = 0;

  hooks.hook("shutdown", () => {
    deadline = performance.now() + shutdownTimeoutSeconds * 1000;
  });
  hooks.hook("close", async () => {
    const settled = await backgroundTasks.settled({
      timeoutMs: Math.max(0, deadline - performance.now()),
    });
    if (!settled) {
      log.warn("app.background_tasks_abandoned");
    }
    process.exit(0);
  });
}
