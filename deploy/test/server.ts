import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { request as httpRequest, type IncomingHttpHeaders } from "node:http";
import { join } from "node:path";
import { after, afterEach } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { promisify } from "node:util";

const execute = promisify(execFile);

const run = readVariable("TEST_RUN");
const runDirectory = readVariable("TEST_DIRECTORY");
const baseImage = readVariable("TEST_BASE_IMAGE");
const repo = join(import.meta.dirname, "../..");

export const siteUrls = {
  production: "http://production.test",
  preproduction: "http://preproduction.test",
};

export const preproduction = "preproduction";

export type Server = Awaited<ReturnType<typeof createServer>>;

const serverNames: Array<string> = [];
const failedDeploys: Array<{ command: string; log: string }> = [];

afterEach((t) => {
  if ("passed" in t && !t.passed) {
    for (const { command, log } of failedDeploys.splice(0)) {
      process.stderr.write(`\n== deploy.log of ${command}\n${log}\n`);
    }
  }
});

after(async () => {
  for (const name of serverNames) {
    await removeContainersAndNetworks(name);
  }
});

export async function createServer(
  scenario: string,
  settings: Record<string, string> = {},
) {
  const name = `${run}-${scenario}`;
  serverNames.push(name);
  const image = `${name}.invalid/app`;
  const directory = join(runDirectory, scenario);
  const root = join(directory, "server");
  const origin = join(directory, "origin");
  const variables = {
    PATH: readVariable("PATH"),
    HOME: directory,
    CAFE_ROOT: root,
    CAFE_NAME: name,
    CAFE_IMAGE: image,
    CAFE_REPOSITORY: origin,
    CAFE_HEALTH_TIMEOUT: "20",
    PRODUCTION_URL: siteUrls.production,
    PREPRODUCTION_URL: siteUrls.preproduction,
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
    createBranch,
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
    describeApp,
    readPostgresMajor,
    deployedImage: async (environment?: Environment) =>
      (await inspect("app", environment)).Config.Image,
    sql,
    runInApp,
    runIn,
    importPhoto,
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
    for (const part of ["production", "preproduction", "caddy"]) {
      await cp(join(repo, "deploy", part), join(origin, "deploy", part), {
        recursive: true,
      });
    }
  }

  async function createServerFiles() {
    await configure({});
    await configure(
      { BETTER_AUTH_SECRET: "a-secret-that-only-pre-production-uses" },
      "preproduction",
    );
    await mkdir(join(root, "caddy"), { recursive: true });
    await writeFile(
      join(root, "caddy/compose.override.yml"),
      "services:\n  caddy:\n    ports: !reset []\n",
    );
  }

  async function configure(
    secrets: Record<string, string>,
    environment: Environment = "production",
  ) {
    const values = {
      BETTER_AUTH_SECRET: "a-secret-that-only-the-deploy-tests-use",
      POSTGRES_PASSWORD: "a-password-only-the-deploy-tests-use",
      ...secrets,
    };
    await mkdir(join(root, "secrets"), { recursive: true });
    await writeFile(
      join(root, `secrets/${environment}.env`),
      Object.entries(values)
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
      const exists = await git("branch", "--list", branch);
      await git("switch", "--quiet", ...(exists ? [] : ["--create"]), branch);
    }
    await git("add", "--all");
    await git(
      "commit",
      "--quiet",
      "--allow-empty",
      "--message",
      `Change ${branch}`,
    );
    const sha = await git("rev-parse", "HEAD");
    if (branch !== "main") {
      await git("switch", "--quiet", "main");
    }
    return sha;
  }

  function createBranch(branch: string, from: string) {
    return git("branch", branch, from);
  }

  async function publish({ migration, command, branch }: Version = {}) {
    const sha = await commit(branch);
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
      env: variables,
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
        deploy.on("close", async (code) => {
          if (code !== 0) {
            await keepLog(args);
          }
          resolve({ code, output });
        });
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

  async function keepLog(args: Array<string>) {
    const file = join(root, args[0] ?? "", "deploy.log");
    const log = await readFile(file, "utf8").catch(() => "none");
    failedDeploys.push({ command: `${name}: ${args.join(" ")}`, log });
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

  function request(
    path: string,
    { headers = {}, body, site = "production" }: RequestOptions = {},
  ) {
    const siteUrl = siteUrls[site];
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

  function findContainer(
    service: Service,
    environment: Environment = "production",
  ) {
    const project = service === "caddy" ? "caddy" : environment;
    return `${name}-${project}-${service}-1`;
  }

  async function inspect(service: Service, environment?: Environment) {
    const [container] = JSON.parse(
      await docker("inspect", findContainer(service, environment)),
    ) as [Container];
    return container;
  }

  function describeApp(environment?: Environment) {
    return docker(
      ...["ps", "--all", "--format", "{{.State}}", "--filter"],
      `name=^/${findContainer("app", environment)}$`,
    );
  }

  function readPostgresMajor() {
    return docker("exec", findContainer("db"), "printenv", "PG_MAJOR");
  }

  function sql(query: string, environment?: Environment) {
    return docker(
      "exec",
      findContainer("db", environment),
      ...["psql", "-U", "app", "-d", "app", "-v", "ON_ERROR_STOP=1"],
      ...["-tAc", query],
    );
  }

  function runInApp(...args: Array<string>) {
    return runIn("production", ...args);
  }

  async function importPhoto() {
    await runInApp("--eval", createPhoto);
    const urls = await runInApp(
      "server/commands/import-image.mjs",
      "/tmp/photo.png",
    );
    return new URL(urls.split("\n")[0] ?? "").pathname;
  }

  function runIn(environment: Environment, ...args: Array<string>) {
    return docker("exec", findContainer("app", environment), "node", ...args);
  }
}

const createPhoto = `
  const sharp = require("node:module").createRequire("/app/server/")("sharp");
  sharp({ create: { width: 600, height: 400, channels: 3, background: "red" } })
    .png().toFile("/tmp/photo.png");
`;

export async function runRunbook(
  { root, name }: Server,
  section: string,
  replacements: Record<string, string>,
) {
  const runbook = await readFile(join(repo, "docs/deployment.md"), "utf8");
  const text = runbook.split("\n## ").find((part) => part.startsWith(section));
  const [, commands] = /```sh\n([\s\S]*?)```/.exec(text ?? "") ?? [];
  if (commands === undefined) {
    throw new Error(`No commands in the runbook's section ${section}`);
  }
  let script = commands.replaceAll("/srv/cafe", root);
  for (const [written, used] of Object.entries(replacements)) {
    assert.ok(script.includes(written), `${written} is not in the runbook`);
    script = script.replaceAll(written, used);
  }
  await execute("bash", ["-euc", script], {
    env: { ...process.env, CAFE_ROOT: root, CAFE_NAME: name },
  });
}

export async function wrapCommand(
  directory: string,
  command: string,
  script: string,
) {
  const file = join(directory, command);
  await writeFile(
    file,
    `#!/bin/sh\nPATH="${readVariable("PATH")}"\n${script}\nexec ${command} "$@"\n`,
    { mode: 0o755 },
  );
  return file;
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

async function removeContainersAndNetworks(name: string) {
  const mine = `name=^/?${name}-(production|preproduction|caddy|proxy)`;
  const list = ["--quiet", "--filter", mine];
  await removeAll(["ps", "--all", ...list], ["rm", "--force", "--volumes"]);
  await docker(
    ...["network", "disconnect", "--force", `${name}-proxy`, run],
  ).catch(() => undefined);
  await removeAll(["network", "ls", ...list], ["network", "rm"]);
}

function removeAll(list: Array<string>, remove: Array<string>) {
  return waitFor(`docker ${remove.join(" ")}`, async () => {
    const found = await docker(...list);
    if (!found) {
      return true;
    }
    await docker(...remove, ...found.split("\n")).catch(() => undefined);
    return false;
  });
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

type Environment = keyof typeof siteUrls;

type Service = "app" | "db" | "caddy";

type Version = {
  branch?: string;
  migration?: { name: string; sql: string };
  command?: Array<string>;
};

type RequestOptions = {
  headers?: Record<string, string>;
  body?: Record<string, string>;
  site?: Environment;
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
    RestartPolicy: { Name: string };
    Memory: number;
    PortBindings: Record<string, unknown>;
    LogConfig: { Type: string; Config: Record<string, string> };
  };
};

export function readVariable(name: string): string {
  const value = process.env[name];
  if (value === undefined) {
    throw new Error(`${name} is not set: run the tests with make test-deploy`);
  }
  return value;
}
