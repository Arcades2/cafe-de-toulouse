import { parseArgs } from "node:util";
import { seed } from "drizzle-seed";
import { auth } from "@/domain/auth/instance.server";
import { db } from "@/platform/db/client.server";
import { user } from "@/platform/db/schema/auth";
import { env } from "@/platform/env.server";
import { log } from "@/platform/logger.server";

const seededAppEnvs = ["preproduction", "local"];
const composeDatabaseHost = "db";
const userCount = 45;
const admin = {
  name: "Ada Admin",
  email: "admin@example.com",
  password: "admin password",
};

try {
  parseArgs();
  const refusal = await findRefusal();
  if (refusal) {
    process.stderr.write(`Refused: ${refusal}\n`);
    process.exitCode = 1;
  } else {
    await seedAccounts();
    process.stdout.write(
      `Seeded. Sign in as ${admin.email} / ${admin.password}\n`,
    );
  }
} catch (error) {
  log.error("db.seed_command_failed", error);
  process.exitCode = 1;
}
process.exit();

async function findRefusal() {
  if (!seededAppEnvs.includes(env.APP_ENV ?? "")) {
    return `APP_ENV must be one of: ${seededAppEnvs.join(", ")}.`;
  }
  const { hostname } = new URL(env.DB_URL);
  if (hostname !== composeDatabaseHost) {
    return `the database is outside compose: ${hostname}.`;
  }
  const [existing] = await db.select({ id: user.id }).from(user).limit(1);
  return existing && "the database already has users.";
}

async function seedAccounts() {
  await auth.api.createUser({
    body: { ...admin, role: "admin", data: { emailVerified: true } },
  });
  await seed(db, { user }, { seed: 1 }).refine((f) => ({
    user: {
      count: userCount,
      columns: {
        name: f.fullName(),
        email: f.email(),
        emailVerified: f.default({ defaultValue: true }),
        image: f.default({ defaultValue: null }),
        role: f.default({ defaultValue: "user" }),
        banned: f.default({ defaultValue: false }),
        banReason: f.default({ defaultValue: null }),
        banExpires: f.default({ defaultValue: null }),
      },
    },
  }));
}
