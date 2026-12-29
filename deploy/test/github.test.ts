import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import {
  chmod,
  cp,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { after, afterEach, before, beforeEach, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { promisify } from "node:util";

const execute = promisify(execFile);

const repository = "cafe/site";
const address = "127.0.0.1";
const token = "a-token-only-the-deploy-tests-use";
const oldCommit = "0123456789abcdef0123456789abcdef01234567";

let directory: string;
let origin: string;
let runnerDirectory: string;
let deployKey: string;
let hostKey: string;
let api: Server;
let pulls: { status: number; body: unknown };
let apiRequests: Array<{ url?: string; authorization?: string }>;

before(async () => {
  directory = await mkdtemp("/tmp/github-");
  await chmod(directory, 0o755);
  origin = join(directory, repository);
  await mkdir(origin, { recursive: true });
  await git("init", "--quiet", "--initial-branch=main");
  await git("config", "user.name", "Test");
  await git("config", "user.email", "test@example.com");

  await cp(
    join(import.meta.dirname, "../server/remote.sh"),
    join(directory, "remote.sh"),
  );
  await createKey("host");
  await createKey("deploy");
  await createKey("other");
  deployKey = await readFile(join(directory, "deploy"), "utf8");
  hostKey = await readFile(join(directory, "host.pub"), "utf8");
  await writeFile(
    join(directory, "sshd_config"),
    [
      `ListenAddress ${address}`,
      `HostKey ${directory}/host`,
      `AuthorizedKeysFile ${directory}/deploy.pub`,
      `ForceCommand ${directory}/remote.sh "$SSH_ORIGINAL_COMMAND"`,
      "StrictModes no",
      "PasswordAuthentication no",
      "PermitTTY no",
      `PidFile ${directory}/sshd.pid`,
      "",
    ].join("\n"),
  );
  await execute("useradd", ["--system", "--password", "*", "deploy"]);
  await mkdir("/run/sshd", { recursive: true });
  await execute("/usr/sbin/sshd", ["-f", join(directory, "sshd_config")]);

  api = createServer((request, response) => {
    apiRequests.push({
      url: request.url,
      authorization: request.headers.authorization,
    });
    response.writeHead(pulls.status, { "content-type": "application/json" });
    response.end(JSON.stringify(pulls.body));
  });
  await new Promise<void>((resolve) => api.listen(0, "localhost", resolve));
});

after(async () => {
  api.close();
  process.kill(Number(await readFile(join(directory, "sshd.pid"), "utf8")));
  await rm(directory, { recursive: true });
});

beforeEach(async () => {
  runnerDirectory = await mkdtemp(join(directory, "runner-"));
  await writeFile(join(directory, "asked"), "");
  await chmod(join(directory, "asked"), 0o666);
  await answer("echo Deployed.");
  pulls = { status: 200, body: [] };
  apiRequests = [];
});

afterEach(async () => {
  assert.deepEqual(
    (await readdir(runnerDirectory)).filter((file) => file !== "output"),
    [],
    "the key stays on the runner",
  );
});

test("a commit pushed to main is deployed to production", async () => {
  const commit = await push("main");

  const { code, output, isDeployed } = await run("deploy", { commit });

  assert.equal(code, 0, output);
  assert.match(output, /^Deployed\.$/m);
  assert.deepEqual(await asked(), [`production ${commit}`]);
  assert.equal(isDeployed, true);
});

test("a commit pushed to a release is deployed to pre-production", async () => {
  const commit = await push("release/1.0.0");

  const { code, output } = await run("deploy", {
    commit,
    ref: "refs/heads/release/1.0.0",
  });

  assert.equal(code, 0, output);
  assert.deepEqual(await asked(), [`preproduction ${commit}`]);
});

test("a commit of another branch is never deployed", async () => {
  const commit = await push("dev");

  const { code } = await run("deploy", { commit, ref: "refs/heads/dev" });

  assert.equal(code, 1);
  assert.deepEqual(await asked(), []);
});

test("a commit whose CI ends after a newer one was pushed is not deployed, and says so", async () => {
  const older = await push("main");
  const newer = await push("main");

  const { code, output, isDeployed } = await run("deploy", { commit: older });

  assert.equal(code, 0, output);
  assert.match(output, /^::warning title=Not deployed::/m);
  assert.match(output, new RegExp(newer));
  assert.deepEqual(await asked(), []);
  assert.equal(isDeployed, false);
});

test("a release whose branch is deleted is not deployed", async () => {
  const commit = await push("release/2.0.0");
  await git("branch", "--delete", "--force", "release/2.0.0");

  const { code, output } = await run("deploy", {
    commit,
    ref: "refs/heads/release/2.0.0",
  });

  assert.equal(code, 0, output);
  assert.match(output, /^::warning title=Not deployed::/m);
  assert.deepEqual(await asked(), []);
});

test("nothing is deployed when the last commit of the branch cannot be read", async () => {
  const commit = await push("main");

  const { code } = await run("deploy", {
    commit,
    variables: { GITHUB_REPOSITORY: "cafe/missing" },
  });

  assert.equal(code, 1);
  assert.deepEqual(await asked(), []);
});

for (const [meaning, expected] of [
  ["failed", 1],
  ["refused", 2],
] as const) {
  test(`a deploy the server ${meaning} fails with its code and its last line`, async () => {
    await answer(`echo "The reason." >&2; exit ${expected}`);

    const { code, output, isDeployed } = await run("deploy", {
      commit: await push("main"),
    });

    assert.equal(code, expected);
    assert.match(output, /^The reason\.$/m);
    assert.match(output, /^::error /m);
    assert.equal(isDeployed, false);
  });
}

test("an old commit is deployed again when asked for by its full SHA", async () => {
  await push("main");

  const { code, output } = await run("redeploy", {
    variables: { COMMIT: oldCommit },
  });

  assert.equal(code, 0, output);
  assert.deepEqual(await asked(), [`production ${oldCommit}`]);
});

for (const commit of [
  "",
  "main",
  oldCommit.slice(0, 12),
  oldCommit.toUpperCase(),
  `${oldCommit}\n`,
  `${oldCommit}; touch pwned`,
  `preproduction ${oldCommit}`,
]) {
  test(`${JSON.stringify(commit)} is not a commit to deploy again`, async () => {
    const { code } = await run("redeploy", { variables: { COMMIT: commit } });

    assert.equal(code, 1);
    assert.deepEqual(await asked(), []);
  });
}

test("pre-production is removed after the merge of a release", async () => {
  pulls.body = [mergedPull()];

  const { code, output } = await run("remove-preproduction");

  assert.equal(code, 0, output);
  assert.deepEqual(await asked(), ["remove preproduction"]);
  assert.deepEqual(apiRequests, [
    {
      url: `/repos/${repository}/commits/${oldCommit}/pulls`,
      authorization: `Bearer ${token}`,
    },
  ]);
});

const others: Record<string, Array<unknown>> = {
  "a direct push": [],
  "a hotfix": [mergedPull({ head: { ref: "hotfix/menu" } })],
  "a branch that only looks like a release": [
    mergedPull({ head: { ref: "feat/release/1.0.0" } }),
  ],
  "a fork's release": [
    mergedPull({ head: { repo: { full_name: "someone/site" } } }),
  ],
  "a fork that is gone": [mergedPull({ head: { repo: null } })],
  "a release that is not merged": [mergedPull({ merged_at: null })],
  "a release merged elsewhere": [mergedPull({ base: { ref: "dev" } })],
  "a commit that came with a release": [
    mergedPull({ merge_commit_sha: "f".repeat(40) }),
  ],
};

for (const [name, body] of Object.entries(others)) {
  test(`pre-production stays after ${name}`, async () => {
    pulls.body = body;

    const { code, output } = await run("remove-preproduction");

    assert.equal(code, 0, output);
    assert.deepEqual(await asked(), []);
  });
}

test("pre-production stays, and the job fails, when GitHub does not say what was merged", async () => {
  for (const answered of [
    { status: 403, body: [mergedPull()] },
    { status: 200, body: "nonsense" },
  ]) {
    pulls = answered;

    const { code } = await run("remove-preproduction");

    assert.equal(code, 1);
    assert.deepEqual(await asked(), []);
  }
});

test("a removal that failed fails the job", async () => {
  pulls.body = [mergedPull()];
  await answer("exit 1");

  const { code } = await run("remove-preproduction");

  assert.equal(code, 1);
});

const connectionErrors: Record<
  string,
  { variables: () => Promise<Record<string, string>>; message: RegExp }
> = {
  "a server that is not the expected one": {
    variables: async () => ({
      DEPLOY_HOST_KEY: await readFile(join(directory, "other.pub"), "utf8"),
    }),
    message: /identity is not the one/,
  },
  "a key the server does not know": {
    variables: async () => ({
      DEPLOY_SSH_KEY: await readFile(join(directory, "other"), "utf8"),
    }),
    message: /refused the key/,
  },
  "a key cut short": {
    variables: async () => ({ DEPLOY_SSH_KEY: deployKey.slice(0, 80) }),
    message: /not a whole private key/,
  },
  "a server that does not listen": {
    variables: async () => ({ DEPLOY_HOST: "127.0.0.2" }),
    message: /cannot be reached/,
  },
  "a host name that does not exist": {
    variables: async () => ({ DEPLOY_HOST: "vps-secret.invalid" }),
    message: /cannot be reached/,
  },
  "an address with a user": {
    variables: async () => ({ DEPLOY_HOST: `root@${address}` }),
    message: /DEPLOY_HOST must be/,
  },
  "an address that is an option": {
    variables: async () => ({ DEPLOY_HOST: "-oProxyCommand=true" }),
    message: /DEPLOY_HOST must be/,
  },
  "a host key of another type": {
    variables: async () => ({ DEPLOY_HOST_KEY: "ssh-rsa AAAA" }),
    message: /DEPLOY_HOST_KEY must be/,
  },
  "a missing secret": {
    variables: async () => ({ DEPLOY_SSH_KEY: "" }),
    message: /DEPLOY_SSH_KEY of the Environment is missing/,
  },
};

for (const [name, { variables, message }] of Object.entries(connectionErrors)) {
  test(`${name} fails the job without showing a secret`, async () => {
    const changed = await variables();

    const { code, output } = await run("redeploy", {
      variables: { COMMIT: oldCommit, ...changed },
    });

    assert.equal(code, 1, output);
    assert.match(output, message);
    assert.deepEqual(await asked(), []);
    assertNoSecret(output, changed);
  });
}

test("a key pasted with Windows line ends works", async () => {
  const { code, output } = await run("redeploy", {
    variables: {
      COMMIT: oldCommit,
      DEPLOY_SSH_KEY: deployKey.trim().replaceAll("\n", "\r\n"),
    },
  });

  assert.equal(code, 0, output);
});

test("a server whose remote.sh is older than the request is told apart", async () => {
  const remote = join(directory, "remote.sh");
  const current = await readFile(remote, "utf8");
  await writeFile(remote, current.replaceAll("preproduction", "staging"));
  pulls.body = [mergedPull()];

  const { code, output } = await run("remove-preproduction");

  await writeFile(remote, current);
  assert.equal(code, 2);
  assert.match(output, /Run deploy\/setup\.sh on it again/);
});

test("an error from outside deploy.sh is not shown", async () => {
  const remote = join(directory, "remote.sh");
  const current = await readFile(remote, "utf8");
  await writeFile(
    remote,
    "#!/bin/sh\necho 'sudo: unable to resolve host vps-secret' >&2\nexit 1\n",
  );

  const { code, output } = await run("redeploy", {
    variables: { COMMIT: oldCommit },
  });

  await writeFile(remote, current);
  assert.equal(code, 1);
  assert.match(output, /it is not shown/);
  assert.doesNotMatch(output, /vps-secret/);
});

test("a job that is cancelled leaves at once, without the key, and the deploy ends", async () => {
  await answer("sleep 2; echo ended >>$(dirname $0)/asked");
  const job = start("redeploy", { variables: { COMMIT: oldCommit } });
  await until(async () => (await asked()).length === 1);

  job.child.kill("SIGTERM");
  const { code } = await job.finished;

  assert.equal(code, 143);
  assert.deepEqual(await asked(), [`production ${oldCommit}`]);
  await until(async () => (await asked()).includes("ended"));
});

test("a connection that is lost says the deploy may go on", async () => {
  await answer("sleep 2; echo ended >>$(dirname $0)/asked");
  const job = start("redeploy", { variables: { COMMIT: oldCommit } });
  await until(async () => (await asked()).length === 1);

  await execute("pkill", ["-KILL", "-f", "^sshd: deploy"]);
  const { code, output } = await job.finished;

  assert.equal(code, 1);
  assert.match(output, /may still run to its end/);
  assertNoSecret(output);
  await until(async () => (await asked()).includes("ended"));
});

type Options = {
  commit?: string;
  ref?: string;
  variables?: Record<string, string>;
};

async function run(action: string, options: Options = {}) {
  const { code, output } = await start(action, options).finished;
  assertNoSecret(output, options.variables);
  const written = await readFile(join(runnerDirectory, "output"), "utf8").catch(
    () => "",
  );
  return { code, output, isDeployed: written === "deployed=true\n" };
}

function start(action: string, options: Options = {}) {
  const child = spawn(join(import.meta.dirname, "../github.sh"), [action], {
    env: {
      PATH: process.env.PATH,
      GITHUB_API_URL: `http://localhost:${(api.address() as AddressInfo).port}`,
      GITHUB_OUTPUT: join(runnerDirectory, "output"),
      GITHUB_REF: options.ref ?? "refs/heads/main",
      GITHUB_REPOSITORY: repository,
      GITHUB_SERVER_URL: `file://${directory}`,
      GITHUB_SHA: options.commit ?? oldCommit,
      GITHUB_TOKEN: token,
      RUNNER_TEMP: runnerDirectory,
      DEPLOY_HOST: address,
      DEPLOY_HOST_KEY: hostKey,
      DEPLOY_SSH_KEY: deployKey,
      ...options.variables,
    },
  });
  let output = "";
  const collect = (chunk: Buffer) => {
    output += chunk.toString();
  };
  child.stdout.on("data", collect);
  child.stderr.on("data", collect);
  const finished = new Promise<{ code: number | null; output: string }>(
    (resolve, reject) => {
      child.on("error", reject);
      child.on("close", (code) => resolve({ code, output }));
    },
  );
  return { child, finished };
}

function assertNoSecret(output: string, changed: Record<string, string> = {}) {
  const secrets = [
    address,
    changed.DEPLOY_HOST,
    token,
    ...[hostKey, changed.DEPLOY_HOST_KEY].map((key) => key?.split(" ")[1]),
    ...[deployKey, changed.DEPLOY_SSH_KEY].flatMap((key) => key?.split("\n")),
  ];
  for (const secret of secrets) {
    assert.ok(!(secret && output.includes(secret)), output);
  }
}

async function answer(commands: string) {
  await writeFile(
    join(directory, "deploy.sh"),
    `#!/bin/bash\necho "$*" >>${directory}/asked\n${commands}\n`,
    { mode: 0o755 },
  );
}

async function asked() {
  const lines = await readFile(join(directory, "asked"), "utf8");
  return lines.split("\n").filter(Boolean);
}

function mergedPull(changes: Record<string, unknown> = {}) {
  const pull = {
    merged_at: "2026-12-29T10:00:00Z",
    merge_commit_sha: oldCommit,
    base: { ref: "main" },
    head: { ref: "release/1.0.0", repo: { full_name: repository } },
  };
  return {
    ...pull,
    ...changes,
    head: { ...pull.head, ...(changes.head as object) },
  };
}

function createKey(name: string) {
  return execute("ssh-keygen", [
    ..."-q -t ed25519 -N".split(" "),
    "",
    "-C",
    `root@vps-${name}`,
    "-f",
    join(directory, name),
  ]);
}

async function git(...args: Array<string>) {
  const { stdout } = await execute("git", args, { cwd: origin });
  return stdout.trim();
}

async function push(branch: string) {
  const exists = await git("branch", "--list", branch);
  await git("switch", "--quiet", ...(exists ? [] : ["--create"]), branch).catch(
    () => git("checkout", "--quiet", "-B", branch),
  );
  await git("commit", "--quiet", "--allow-empty", "--message", "Change");
  const sha = await git("rev-parse", "HEAD");
  if (branch !== "main") {
    await git("checkout", "--quiet", "-B", "main");
  }
  return sha;
}

async function until(isDone: () => Promise<boolean>) {
  const deadline = Date.now() + 10_000;
  while (!(await isDone())) {
    assert.ok(Date.now() < deadline, "it never happened");
    await sleep(50);
  }
}
