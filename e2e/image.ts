import { type SpawnOptionsWithoutStdio, spawn } from "node:child_process";
import { once } from "node:events";

export const imageDirectory = "/app";
export const serverFile = "server/index.mjs";

export async function runCommand(
  name: string,
  args: Array<string>,
  {
    env,
    cwd = imageDirectory,
    input = "",
  }: CommandOptions & { input?: string },
) {
  const command = spawnInImage(
    [`${imageDirectory}/server/commands/${name}.mjs`, ...args],
    { cwd, env },
  );
  command.process.stdin.end(input);
  const [code] = await once(command.process, "close");
  return { code: code as number | null, output: command.output() };
}

export function spawnInImage(
  args: Array<string>,
  { env, cwd = imageDirectory }: CommandOptions,
) {
  const child = spawn("node", args, {
    cwd,
    // biome-ignore lint/style/noProcessEnv: the image runs with the compose's variables.
    env: { ...process.env, ...env },
  });
  let output = "";
  for (const stream of [child.stdout, child.stderr]) {
    stream.on("data", (chunk: Buffer) => {
      output += chunk.toString();
    });
  }
  return { process: child, output: () => output };
}

type CommandOptions = {
  env: Record<string, string>;
  cwd?: SpawnOptionsWithoutStdio["cwd"];
};
