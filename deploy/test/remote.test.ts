import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { cp, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";

const commit = "0123456789abcdef0123456789abcdef01234567";
let directory: string;

before(async () => {
  directory = await mkdtemp(join(tmpdir(), "remote-"));
  await cp(
    join(import.meta.dirname, "../server/remote.sh"),
    join(directory, "remote.sh"),
  );
  await writeFile(
    join(directory, "deploy.sh"),
    '#!/bin/sh\necho "deploy.sh got $# arguments: $*"\necho "a warning" >&2\nexit 1\n',
    { mode: 0o755 },
  );
});

after(() => rm(directory, { recursive: true }));

test("a deploy asked for over SSH runs deploy.sh, and passes on what it says", async () => {
  const { code, output } = await request(`deploy production ${commit}`);

  assert.match(
    output,
    new RegExp(`deploy\\.sh got 2 arguments: production ${commit}\n`),
  );
  assert.match(output, /a warning/);
  assert.equal(code, 1);
});

test("a release's deploy, and pre-production's removal, can be asked for", async () => {
  const deployed = await request(`deploy preproduction ${commit}`);
  const removed = await request("remove preproduction");

  assert.match(
    deployed.output,
    new RegExp(`got 2 arguments: preproduction ${commit}\n`),
  );
  assert.match(removed.output, /got 2 arguments: remove preproduction\n/);
});

const refused = [
  "remove",
  "remove production",
  "remove preproduction production",
  "remove preproduction\n",
  "remove preproduction; touch pwned",
  "remove ../production",
  `remove preproduction ${commit}`,
  "deploy preproduction",
  `deploy preproduction ${commit} --force`,
  "",
  "bash",
  "deploy",
  "deploy production",
  `deploy staging ${commit}`,
  `deploy production ${commit.slice(1)}`,
  `deploy production ${commit.toUpperCase()}`,
  `deploy production ${commit} --force`,
  `deploy production ${commit}\n`,
  `deploy production ${commit}\ntouch pwned`,
  `deploy production ${commit}; touch pwned`,
  "deploy production $(touch pwned)",
  "deploy production `touch pwned`",
  `deploy  production ${commit}`,
  ` deploy production ${commit}`,
  "deploy production *",
];

for (const asked of refused) {
  test(`refuses ${JSON.stringify(asked)}`, async () => {
    const { code, output } = await request(asked);

    assert.equal(code, 2);
    assert.equal(output, "Refused: unknown action.\n");
  });
}

function request(asked: string) {
  return new Promise<{ code: unknown; output: string }>((resolve) => {
    execFile(
      join(directory, "remote.sh"),
      [asked],
      { cwd: directory },
      (error, stdout, stderr) =>
        resolve({ code: error?.code ?? 0, output: stdout + stderr }),
    );
  });
}
