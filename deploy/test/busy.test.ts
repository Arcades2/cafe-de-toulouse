import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { type AddressInfo, createServer as createTcpServer } from "node:net";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { createServer, waitFor } from "./server.ts";

const emailSeconds = 13; // more than the 10 s Docker leaves by default

test("a deploy waits for the email being sent, and the next deploy for the first", async (t) => {
  const server = await createServer("busy");
  const mail = await holdMail();
  t.after(() => mail.close());
  await server.configure({ SMTP_URL: `smtp://mail.test:${mail.port}` });
  const first = await server.publish();
  const deployed = await server.deploy("production", first);
  assert.equal(deployed.code, 0, deployed.output);
  await server.joinNetwork("mail.test");
  await server.sql(
    `insert into "user" (id, name, email, email_verified, created_at, updated_at) values ('${randomUUID()}', 'Ada', 'ada@example.com', true, now(), now())`,
  );
  const second = await server.publish();

  const answer = await server.request("/api/auth/request-password-reset", {
    headers: { "accept-language": "en" },
    body: { email: "ada@example.com", redirectTo: "/reset-password" },
  });
  assert.equal(answer.status, 200, answer.text);
  await mail.started;
  const finished: Array<string> = [];
  const deploySecond = server.startDeploy("production", second);
  await waitFor("the app's stop", () =>
    deploySecond.output().includes("Stopping the app"),
  );
  const deployFirstAgain = server.startDeploy("production", first);
  await waitFor("the other deploy to wait", () =>
    deployFirstAgain.output().includes("waiting for it to end"),
  );
  const visit = server.request("/health");
  const results = await Promise.all([
    deploySecond.finished.then((result) => {
      finished.push("second");
      return result;
    }),
    deployFirstAgain.finished.then((result) => {
      finished.push("first");
      return result;
    }),
  ]);

  for (const { code, output } of results) {
    assert.equal(code, 0, output);
  }
  assert.match(await mail.received, /Subject: Reset your password/);
  assert.equal((await visit).status, 200);
  assert.deepEqual(finished, ["second", "first"]);
  assert.equal(await server.deployedImage(), `${server.image}:${first}`);
});

async function holdMail() {
  const server = createTcpServer();
  server.listen(0);
  await once(server, "listening");
  const connection = once(server, "connection");
  const received = connection.then(async ([socket]) => {
    await sleep(emailSeconds * 1000);
    socket.write("220 mail.test\r\n");
    let message: string | undefined;
    for await (const chunk of socket) {
      if (message !== undefined) {
        message += chunk;
        if (message.endsWith("\r\n.\r\n")) {
          socket.end("250 Accepted\r\n");
          return message;
        }
      } else if (/^DATA\r\n$/i.test(chunk)) {
        message = "";
        socket.write("354 Go on\r\n");
      } else {
        socket.write("250 mail.test\r\n");
      }
    }
    throw new Error("The email was cut off");
  });
  return {
    port: (server.address() as AddressInfo).port,
    started: connection,
    received,
    close: () => server.close(),
  };
}
