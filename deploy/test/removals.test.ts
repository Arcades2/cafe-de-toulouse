import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import {
  createServer,
  docker,
  preproduction,
  readVariable,
  silent,
  wrapCommand,
} from "./server.ts";

const directory = join(readVariable("TEST_DIRECTORY"), "slow-removals");

const answersTooEarly = `case "$1 $2" in
  "stop "*)
    (sleep 2; docker "$@") >/dev/null 2>&1 &
    exit 0 ;;
  "rm "* | "container rm" | "network rm" | "volume rm")
    (sleep 2; docker "$@") >/dev/null 2>&1 &
    echo "Error response from daemon: removal is already in progress" >&2
    exit 1 ;;
esac`;

test("what Docker is still stopping or removing is waited for, and is not a failure", async (t) => {
  await mkdir(directory);
  const server = await createServer("removals", {
    PATH: `${directory}:${readVariable("PATH")}`,
  });
  const previous = await server.publish();
  const first = await server.deploy("production", previous);
  assert.equal(first.code, 0, first.output);
  await wrapCommand(directory, "docker", answersTooEarly);

  await t.test("by a deploy that goes back", async () => {
    const { code, output } = await server.deploy(
      "production",
      await server.publish({ command: silent }),
    );

    assert.equal(code, 1, output);
    assert.ok(output.includes(`${previous}, is running again`), output);
  });

  await t.test("by the removal of pre-production", async () => {
    const deployed = await server.deploy(
      preproduction,
      await server.publish({ branch: "release/1.0.0" }),
    );
    assert.equal(deployed.code, 0, deployed.output);

    const { code, output } = await server.deploy("remove", preproduction);

    assert.equal(code, 0, output);
    assert.deepEqual(await listPreproduction(), ["", "", ""]);
  });

  function listPreproduction() {
    const filter = [
      ...["--quiet", "--filter"],
      `label=com.docker.compose.project=${server.name}-preproduction`,
    ];
    return Promise.all([
      docker("ps", "--all", ...filter),
      docker("network", "ls", ...filter),
      docker("volume", "ls", ...filter),
    ]);
  }
});
