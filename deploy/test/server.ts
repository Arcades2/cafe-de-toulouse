import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { cp, mkdir, rm, writeFile } from "node:fs/promises";
import { request as httpRequest, type IncomingHttpHeaders } from "node:http";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { promisify } from "node:util";

const execute = promisify(execFile);

const run = readVariable("TEST_RUN");
const runDirectory = readVariable("TEST_DIRECTORY");
const baseImage = readVariable("TEST_BASE_IMAGE");
const repo = join(import.meta.dirname, "../..");

export const siteUrl = "http://production.test";

export type Server = Awaited<ReturnType<typeof createServer>>;

export async function createServer(
  scenario: string,
  settings: Record<string, string> = {},
) {
  const name = `${run}-${scenario}`;
  const image = `${name}.invalid/app`;
  const directory = join(runDirectory, scenario);
  const root = join(directory, "server");
  const origin = join(directory, "origin");
  const environment = {
    PATH: readVariable("PATH"),
    HOME: directory,
    CAFE_ROOT: root,
    CAFE_NAME: name,
    CAFE_IMAGE: image,
    CAFE_REPOSITORY: origin,
    CAFE_HEALTH_TIMEOUT: "20",
    PRODUCTION_URL: siteUrl,
    ...settings,
  };

  const migrations = join(directory, "migrations");

  await createOrigin();
  await createServerFiles();

  return {
    name,
    image,
    root,
    origin,
    commit,
    publish,
    removeMigration,
    configure,
    restoreFiles,
    startDeploy,
    deploy: (...args: Array<string>) => startDeploy(...args).finished,
    joinNetwork,
    request,
    findContainer,
    inspect,
    deployedImage: async () => (await inspect("app")).Config.Image,
    sql,
    runInApp,
  };

  async function createOrigin() {
    await mkdir(origin, { recursive: true });
    await mkdir(migrations, { recursive: true });
    await git("init", "--quiet", "--initial-branch=main");
    await git("config", "user.name", "Test");
    await git("config", "user.email", "test@example.com");
    await restoreFiles();
  }

  async function restoreFiles() {
    for (const part of ["production", "caddy"]) {
      await cp(join(repo, "deploy", part), join(origin, "deploy", part), {
        recursive: true,
      });
    }
  }

  async function createServerFiles() {
    await configure({});
    await mkdir(join(root, "caddy"), { recursive: true });
    await writeFile(
      join(root, "caddy/compose.override.yml"),
      "services:\n  caddy:\n    ports: !reset []\n",
    );
  }

  async function configure(variables: Record<string, string>) {
    const secrets = {
      BETTER_AUTH_SECRET: "a-secret-that-only-the-deploy-tests-use",
      POSTGRES_PASSWORD: "a-password-only-the-deploy-tests-use",
      ...variables,
    };
    await mkdir(join(root, "secrets"), { recursive: true });
    await writeFile(
      join(root, "secrets/production.env"),
      Object.entries(secrets)
        .map(([key, value]) => `${key}=${value}\n`)
        .join(""),
    );
  }

  async function git(...args: Array<string>) {
    const { stdout } = await execute("git", args, { cwd: origin });
    return stdout.trim();
  }

  async function commit(branch = "main") {
    if ((await git("branch", "--show-current")) !== branch) {
      await git("switch", "--quiet", "--create", branch);
    }
    await git("add", "--all");
    await git("commit", "--quiet", "--allow-empty", "--message", "Change");
    const sha = await git("rev-parse", "HEAD");
    if (branch !== "main") {
      await git("switch", "--quiet", "main");
    }
    return sha;
  }

  async function publish({ migration, command }: Version = {}) {
    const sha = await commit();
    const container = `${name}-build-${sha.slice(0, 12)}`;
    await docker("create", "--name", container, baseImage);
    if (migration !== undefined) {
      const folder = join(migrations, migration.name);
      await mkdir(folder, { recursive: true });
      await writeFile(join(folder, "migration.sql"), migration.sql);
    }
    await docker("cp", `${migrations}/.`, `${container}:/app/migrations/`);
    const changes =
      command === undefined
        ? []
        : ["--change", `CMD ${JSON.stringify(command)}`];
    await docker("commit", ...changes, container, `${image}:${sha}`);
    await docker("rm", container);
    return sha;
  }

  function removeMigration(migrationName: string) {
    return rm(join(migrations, migrationName), { recursive: true });
  }

  function startDeploy(...args: Array<string>) {
    const deploy = spawn(join(repo, "deploy/deploy.sh"), args, {
      env: environment,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "";
    const collect = (chunk: Buffer) => {
      output += chunk.toString();
    };
    deploy.stdout.on("data", collect);
    deploy.stderr.on("data", collect);
    const finished = new Promise<{ code: number | null; output: string }>(
      (resolve, reject) => {
        deploy.on("error", reject);
        deploy.on("close", (code) => resolve({ code, output }));
      },
    );
    return {
      output: () => output,
      finished,
      kill: (signal: NodeJS.Signals) => deploy.kill(signal),
      hangUp: () => {
        deploy.stdout.destroy();
        deploy.stderr.destroy();
      },
    };
  }

  function joinNetwork(...aliases: Array<string>) {
    return docker(
      "network",
      "connect",
      ...aliases.flatMap((alias) => ["--alias", alias]),
      `${name}-proxy`,
      run,
    );
  }

  function request(path: string, { headers = {}, body }: RequestOptions = {}) {
    return new Promise<Answer>((resolve, reject) => {
      const outgoing = httpRequest(
        {
          host: `${name}-caddy-caddy-1`,
          path,
          method: body === undefined ? "GET" : "POST",
          agent: false,
          headers: {
            host: new URL(siteUrl).host,
            ...(body === undefined
              ? {}
              : { origin: siteUrl, "content-type": "application/json" }),
            ...headers,
          },
        },
        (incoming) => {
          let text = "";
          incoming.setEncoding("utf8");
          incoming.on("data", (chunk: string) => {
            text += chunk;
          });
          incoming.on("error", reject);
          incoming.on("end", () =>
            resolve({
              status: incoming.statusCode,
              headers: incoming.headers,
              text,
            }),
          );
        },
      );
      outgoing.on("error", reject);
      outgoing.end(body === undefined ? undefined : JSON.stringify(body));
    });
  }

  function findContainer(service: "app" | "db" | "caddy") {
    const project = service === "caddy" ? "caddy" : "production";
    return `${name}-${project}-${service}-1`;
  }

  async function inspect(service: "app" | "db" | "caddy") {
    const [container] = JSON.parse(
      await docker("inspect", findContainer(service)),
    ) as [Container];
    return container;
  }

  function sql(query: string) {
    return docker(
      "exec",
      findContainer("db"),
      ...["psql", "-U", "app", "-d", "app", "-v", "ON_ERROR_STOP=1"],
      ...["-tAc", query],
    );
  }

  function runInApp(...args: Array<string>) {
    return docker("exec", findContainer("app"), "node", ...args);
  }
}

export const silent = [
  "node",
  "--eval",
  "process.on('SIGTERM', () => process.exit()); console.log('a line of the app'); setInterval(() => {}, 1000)",
];

export function assertNoSecret(output: string) {
  for (const secret of ["a-secret-that", "a-password-only", "postgres://"]) {
    assert.ok(!output.includes(secret), output);
  }
  assert.doesNotMatch(output, /a line of the app|"level"|select \* from/);
}

export async function docker(...args: Array<string>) {
  const { stdout } = await execute("docker", args);
  return stdout.trim();
}

export async function waitFor(
  what: string,
  isTrue: () => boolean | Promise<boolean>,
) {
  const deadline = performance.now() + 30_000;
  while (!(await isTrue())) {
    if (performance.now() > deadline) {
      throw new Error(`Timed out waiting for ${what}`);
    }
    await sleep(100);
  }
}

type Version = {
  migration?: { name: string; sql: string };
  command?: Array<string>;
};

type RequestOptions = {
  headers?: Record<string, string>;
  body?: Record<string, string>;
};

type Answer = {
  status: number | undefined;
  headers: IncomingHttpHeaders;
  text: string;
};

type Container = {
  Id: string;
  Config: { Image: string; Env: Array<string>; Labels: Record<string, string> };
  State: { Running: boolean; StartedAt: string };
  HostConfig: {
    Memory: number;
    PortBindings: Record<string, unknown>;
    LogConfig: { Type: string; Config: Record<string, string> };
  };
};

function readVariable(name: string): string {
  const value = process.env[name];
  if (value === undefined) {
    throw new Error(`${name} is not set: run the tests with make test-deploy`);
  }
  return value;
}
