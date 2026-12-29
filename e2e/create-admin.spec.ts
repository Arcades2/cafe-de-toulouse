import { expect } from "@playwright/test";
import { uniqueAddress } from "@/test/mailpit";
import { signIn, useOwnClientAddress } from "./accounts";
import { e2eDatabaseUrl, query } from "./database";
import { test } from "./fixtures";
import { runCommand } from "./image";

const password = "a password only this admin has";

test.beforeEach(({ context }) => useOwnClientAddress(context));

test("an admin is created while sign-up is closed, and signs in without verifying their address", async ({
  page,
}) => {
  const email = uniqueAddress();

  const { code, output } = await createAdmin([email, "Ada Lovelace"]);

  expect(output).toContain("Admin created.");
  expect(code).toBe(0);
  expect(output).not.toContain(password);
  await page.goto("/sign-in");
  await signIn(page, email, password);
  await expect(page).toHaveURL("/home");
  await page.goto("/admin");
  await expect(page).toHaveURL("/admin");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
});

test("an address that already has an account is refused, and its account is left as it was", async ({
  page,
}) => {
  const email = uniqueAddress();
  await createAdmin([email, "Ada Lovelace"]);

  const again = await createAdmin([email, "Someone Else"], {
    input: "another password\nanother password\n",
  });

  expect(again.code).toBe(1);
  expect(again.output).toContain("User already exists");
  expect(await namesOf(email)).toEqual(["Ada Lovelace"]);
  await page.goto("/sign-in");
  await signIn(page, email, password);
  await expect(page).toHaveURL("/home");
});

const refusals = [
  { what: "two different passwords", input: `${password}\n${password}!\n` },
  { what: "a password too short", input: "short\nshort\n" },
  { what: "no password", input: "" },
  { what: "a password in the arguments", extra: [password] },
];

for (const { what, input, extra = [] } of refusals) {
  test(`${what}: nothing is created`, async () => {
    const email = uniqueAddress();

    const { code, output } = await createAdmin([email, "Ada", ...extra], {
      input,
    });

    expect(code).toBe(1);
    expect(output).not.toContain(password);
    expect(await namesOf(email)).toEqual([]);
  });
}

function createAdmin(
  args: Array<string>,
  { input = `${password}\n${password}\n` }: { input?: string } = {},
) {
  return runCommand("create-admin", args, {
    env: { DB_URL: e2eDatabaseUrl, AUTH_SIGN_UP: "false" },
    input,
  });
}

async function namesOf(email: string) {
  const rows = await query<{ name: string }>(
    e2eDatabaseUrl,
    `select name from "user" where email = '${email}'`,
  );
  return rows.map(({ name }) => name);
}
