import { backgroundTasks } from "./background.server";
import { log } from "./logger.server";

export async function runAndExit({
  failureEvent,
  run,
}: {
  failureEvent: Parameters<typeof log.error>[0];
  run: () => Promise<void>;
}) {
  try {
    await run();
  } catch (error) {
    if (isRefusal(error)) {
      process.stderr.write(`${error.message}\n`);
    } else {
      log.error(failureEvent, error);
    }
    process.exitCode = 1;
  }
  await backgroundTasks.settled({ timeoutMs: 10_000 });
  process.exit();
}

export class CommandRefusal extends Error {}

function isRefusal(error: unknown): error is Error {
  return error instanceof CommandRefusal || isUnknownArgument(error);
}

function isUnknownArgument(error: unknown) {
  return (
    error instanceof Error &&
    "code" in error &&
    String(error.code).startsWith("ERR_PARSE_ARGS_")
  );
}
