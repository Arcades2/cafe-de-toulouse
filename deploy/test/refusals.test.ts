import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { createServer, docker } from "./server.ts";

const refused = 2;

test("a deploy that is not asked for exactly is refused before anything is done", async (t) => {
  const server = await createServer("refusals");
  const commit = await server.publish();
  const unmerged = await server.commit("feat/unmerged");
  const release = await server.commit("release/1.0.0");

  const requests: Record<string, Array<string>> = {
    "no argument": [],
    "no commit": ["production"],
    "one argument too many": ["production", commit, "--force"],
    "an unknown environment": ["staging", commit],
    "an environment that is a path": ["../production", commit],
    "a branch name": ["production", "main"],
    "a short commit": ["production", commit.slice(0, 12)],
    "an option as a commit": ["production", "--upload-pack=/bin/false"],
    "a second line": ["production", `${commit}\nmain`],
    "a commit nobody pushed": ["production", "0".repeat(40)],
    "a commit of a branch": ["production", unmerged],
    "a commit of a release": ["production", release],
  };
  for (const [name, args] of Object.entries(requests)) {
    await t.test(name, async () => {
      const { code, output } = await server.deploy(...args);

      assert.equal(code, refused, output);
      assert.equal(await listEverything(server.name), "");
      assert.equal(existsSync(join(server.root, "production")), false);
    });
  }
});

async function listEverything(name: string) {
  const filter = ["--filter", `name=^/?${name}`, "--quiet"];
  const lists = await Promise.all([
    docker("ps", "--all", ...filter),
    docker("network", "ls", ...filter),
    docker("volume", "ls", ...filter),
  ]);
  return lists.join("");
}
