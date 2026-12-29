import { setTimeout as delay } from "node:timers/promises";
import { describe, expect, test } from "vitest";
import { createBackgroundTasks } from "@/platform/background.server";

describe("createBackgroundTasks", () => {
  test("settles once every running task has finished", async () => {
    const tasks = createBackgroundTasks();
    const finished: Array<string> = [];
    tasks.run(delay(20).then(() => finished.push("email")));
    tasks.run(delay(5).then(() => finished.push("report")));

    await expect(tasks.settled({ timeoutMs: 5000 })).resolves.toBe(true);

    expect(finished).toEqual(["report", "email"]);
  });

  test("waits for a task that another task started", async () => {
    const tasks = createBackgroundTasks();
    const finished: Array<string> = [];
    tasks.run(
      delay(5).then(() => {
        tasks.run(delay(20).then(() => finished.push("second")));
      }),
    );

    await expect(tasks.settled({ timeoutMs: 5000 })).resolves.toBe(true);

    expect(finished).toEqual(["second"]);
  });

  test("gives up on a task that outlives the timeout", async () => {
    const tasks = createBackgroundTasks();
    tasks.run(delay(60_000, undefined, { ref: false }));

    await expect(tasks.settled({ timeoutMs: 20 })).resolves.toBe(false);
  });

  test("settles at once when nothing runs", async () => {
    const tasks = createBackgroundTasks();

    await expect(tasks.settled({ timeoutMs: 0 })).resolves.toBe(true);
  });
});
