import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer, type Server as NetServer } from "node:net";
import { expect } from "@playwright/test";
import { e2eDatabaseUrl } from "./database";
import { test as base } from "./fixtures";

export const test = base.extend<{ startServer: StartServer }>({
  // biome-ignore lint/correctness/noEmptyPattern: Playwright reads a fixture's dependencies from this pattern.
  startServer: async ({}, use) => {
    const servers: Array<Server> = [];
    await use(async (options) => {
      const server = await spawnServer(options);
      servers.push(server);
      return server;
    });
    for (const server of servers) {
      server.kill();
    }
  },
});

type StartServer = (options: ServerOptions) => Promise<Server>;
type Server = Awaited<ReturnType<typeof spawnServer>>;
type ServerOptions = {
  env: Record<string, string>;
  nodeOptions?: Array<string>;
};

async function spawnServer({ env, nodeOptions = [] }: ServerOptions) {
  const port = await freePort();
  const server = spawn("node", [...nodeOptions, ".output/server/index.mjs"], {
    env: {
      // biome-ignore lint/style/noProcessEnv: the server under test runs with the compose's variables.
      ...process.env,
      DB_URL: e2eDatabaseUrl,
      PORT: String(port),
      ...env,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const exited = once(server, "exit").then(([code]) => code as number | null);
  let output = "";
  for (const stream of [server.stdout, server.stderr]) {
    stream.on("data", (chunk: Buffer) => {
      output += chunk.toString();
    });
  }
  const url = `http://localhost:${port}`;

  return {
    url,
    exited,
    output: () => output,
    listening: () => expect.poll(() => output).toContain("Listening on"),
    stop: () => {
      server.kill("SIGTERM");
      return exited;
    },
    kill: () => server.kill("SIGKILL"),
  };
}

async function freePort() {
  const probe = createServer();
  const port = await listenOnFreePort(probe);
  probe.close();
  await once(probe, "close");
  return port;
}

export async function listenOnFreePort(server: NetServer) {
  server.listen(0);
  await once(server, "listening");
  const address = server.address();
  if (address === null || typeof address === "string") {
    throw new Error("The server has no port");
  }
  return address.port;
}
