import { once } from "node:events";
import { connect, createServer, type Socket } from "node:net";
import { resolve } from "node:path";
import { expect } from "@playwright/test";
import { findEmail } from "@/test/mailpit";
import { accountPassword, createAccount, randomAddress } from "./accounts";
import { listenOnFreePort, test } from "./server";

const signInPath = "/api/auth/sign-in/email";

test("behind HTTPS, a browser without Sec-Fetch-Site signs in and another site is refused", async ({
  startServer,
}) => {
  const user = await createAccount();
  const server = await startServer({
    env: { SITE_URL: "https://cafe.example.test" },
  });
  await server.listening();
  const signInFrom = (headers: Record<string, string>) =>
    postJson(
      `${server.url}${signInPath}`,
      { email: user.email, password: accountPassword },
      { "x-real-ip": randomAddress(), ...headers },
    );

  const own = await signInFrom({ origin: "https://cafe.example.test" });
  const ownReferer = await signInFrom({
    referer: "https://cafe.example.test/sign-in",
  });
  const foreign = await signInFrom({ origin: "https://evil.example.test" });
  const overHttp = await signInFrom({ origin: server.url });

  expect(own.status).toBe(200);
  expect(own.headers.get("set-cookie")).toContain("Secure");
  expect(ownReferer.status).toBe(200);
  expect(foreign.status).toBe(403);
  expect(overHttp.status).toBe(403);
});

test("sign-in attempts are counted per X-Real-IP", async ({ baseURL }) => {
  const user = await createAccount();
  const signInAs = (address: string) =>
    postJson(
      `${baseURL}${signInPath}`,
      { email: user.email, password: "wrong password" },
      { origin: baseURL ?? "", "x-real-ip": address },
    );
  const oneAddress = randomAddress();
  const statuses: Array<number> = [];
  for (const _attempt of [1, 2, 3, 4]) {
    // biome-ignore lint/performance/noAwaitInLoops: the attempts are counted in order.
    const { status } = await signInAs(oneAddress);
    statuses.push(status);
  }

  expect(statuses).toEqual([401, 401, 401, 429]);
  expect((await signInAs(randomAddress())).status).toBe(401);
});

test("production answers without ever loading MSW", async ({ startServer }) => {
  const nodeOptions = ["--import", resolve("e2e/refuse-msw.ts")];
  const production = await startServer({
    env: { APP_ENV: "production" },
    nodeOptions,
  });
  const unknown = await startServer({
    env: { APP_ENV: "staging" },
    nodeOptions,
  });
  const local = await startServer({ env: { APP_ENV: "local" }, nodeOptions });
  await Promise.all([
    production.listening(),
    unknown.listening(),
    local.listening(),
  ]);

  const productionPage = await fetch(production.url);
  const unknownPage = await fetch(unknown.url);
  const localPage = await fetch(local.url);

  expect(productionPage.status).toBe(200);
  expect(productionPage.headers.get("x-robots-tag")).toBeNull();
  expect(unknownPage.status).toBe(200);
  expect(unknownPage.headers.get("x-robots-tag")).toBe("noindex");
  expect(localPage.status).toBe(500);
});

test("a server missing a variable does not start", async ({ startServer }) => {
  const server = await startServer({ env: { BETTER_AUTH_SECRET: "" } });

  expect(await server.exited).toBe(1);
  expect(server.output()).toContain("BETTER_AUTH_SECRET");
});

test("a stopped server refuses requests and sends the email under way", async ({
  startServer,
}) => {
  const user = await createAccount();
  const smtp = await holdSmtp();
  const server = await startServer({ env: { SMTP_URL: smtp.url } });
  await server.listening();

  await requestPasswordReset(server.url, user.email);
  const connection = await smtp.reached;
  let hasExited = false;
  const exitCode = server.stop().then((code) => {
    hasExited = true;
    return code;
  });

  await expect
    .poll(() =>
      fetch(server.url).then(
        ({ status }) => status,
        () => "refused",
      ),
    )
    .toBe("refused");
  expect(hasExited).toBe(false);
  smtp.release(connection);

  expect(await exitCode).toBe(0);
  const reset = await findEmail(user.email);
  expect(reset.Subject).toBe("Reset your password");
  smtp.close();
});

test("a stopped server abandons an email that takes more than 30 s", async ({
  startServer,
}) => {
  test.setTimeout(60_000);
  const user = await createAccount();
  const smtp = await holdSmtp();
  const server = await startServer({ env: { SMTP_URL: smtp.url } });
  await server.listening();
  await requestPasswordReset(server.url, user.email);
  const connection = await smtp.reached;
  connection.write("220 slow.example.test\r\n");
  const stoppedAt = performance.now();

  expect(await server.stop()).toBe(0);

  const seconds = (performance.now() - stoppedAt) / 1000;
  expect(seconds).toBeGreaterThan(29);
  expect(seconds).toBeLessThan(35);
  expect(server.output()).toContain("app.background_tasks_abandoned");
  smtp.close();
});

async function requestPasswordReset(serverUrl: string, email: string) {
  const answer = await postJson(
    `${serverUrl}/api/auth/request-password-reset`,
    { email, redirectTo: "/reset-password" },
    {
      origin: serverUrl,
      "x-real-ip": randomAddress(),
      "accept-language": "en",
    },
  );
  expect(answer.status).toBe(200);
}

function postJson(
  url: string,
  body: Record<string, string>,
  headers: Record<string, string>,
) {
  return fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

async function holdSmtp() {
  // biome-ignore lint/style/noProcessEnv: where the compose runs Mailpit's SMTP.
  const mailpit = new URL(process.env.SMTP_URL ?? "");
  const proxy = createServer();
  const port = await listenOnFreePort(proxy);
  const held = once(proxy, "connection").then(([socket]) => socket as Socket);

  return {
    url: `smtp://localhost:${port}`,
    reached: held,
    release: (socket: Socket) => {
      const upstream = connect(Number(mailpit.port), mailpit.hostname);
      socket.pipe(upstream).pipe(socket);
    },
    close: () => proxy.close(),
  };
}
