export type RunInBackground = (task: Promise<unknown>) => void;

export function createBackgroundTasks() {
  const running = new Set<Promise<unknown>>();

  const run: RunInBackground = (task) => {
    running.add(task);
    void task.finally(() => running.delete(task));
  };

  const allSettled = async (): Promise<void> => {
    if (running.size > 0) {
      await Promise.allSettled(running);
      await allSettled();
    }
  };

  const settled = ({ timeoutMs }: { timeoutMs: number }): Promise<boolean> =>
    new Promise((resolve) => {
      const timer = setTimeout(() => resolve(false), timeoutMs);
      void allSettled().then(() => {
        clearTimeout(timer);
        resolve(true);
      });
    });

  return { run, settled };
}

export const backgroundTasks = createBackgroundTasks();

export const runInBackground = backgroundTasks.run;
