import { runnerImport } from "vite";

const [name] = process.argv.splice(2, 1);

await runnerImport(`./scripts/commands/${name}.ts`, {
  configFile: false,
  resolve: { tsconfigPaths: true },
  logLevel: "warn",
});
