import { createInterface } from "node:readline";
import { parseArgs } from "node:util";
import { APIError } from "better-auth/api";
import { passwordMinLength } from "@/domain/auth/constants";
import { auth } from "@/domain/auth/instance.server";
import { CommandRefusal, runAndExit } from "@/platform/command.server";
import { log } from "@/platform/logger.server";

await runAndExit({
  failureEvent: "auth.create_admin_command_failed",
  run: async () => {
    const { email, name } = readArguments();
    const password = await askPassword();
    const { user } = await auth.api
      .createUser({
        body: {
          email,
          name,
          password,
          role: "admin",
          data: { emailVerified: true },
        },
      })
      .catch(refuseApiError);
    log.info("auth.admin_created", { userId: user.id });
    process.stdout.write("Admin created.\n");
  },
});

function readArguments() {
  const { positionals } = parseArgs({ allowPositionals: true });
  const [email, name] = positionals;
  if (!(email && name) || positionals.length > 2) {
    throw new CommandRefusal(
      "Expected two arguments: an email address and a name. The password is asked for.",
    );
  }
  return { email, name };
}

async function askPassword() {
  const terminal = process.stdin.isTTY;
  const lines = createInterface({ input: process.stdin, terminal });
  const answers = lines[Symbol.asyncIterator]();
  const ask = async (question: string) => {
    process.stderr.write(question);
    const { value } = await answers.next();
    process.stderr.write("\n");
    return value ?? "";
  };
  const password = await ask("Password (not shown): ");
  const confirmation = await ask("The same password again: ");
  lines.close();
  if (password !== confirmation) {
    throw new CommandRefusal("The two passwords differ.");
  }
  if (password.length < passwordMinLength) {
    throw new CommandRefusal(
      `The password needs ${passwordMinLength} characters or more.`,
    );
  }
  return password;
}

function refuseApiError(error: unknown): never {
  throw error instanceof APIError ? new CommandRefusal(error.message) : error;
}
