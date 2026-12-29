import { readdirSync } from "node:fs";
import { basename } from "node:path";
import { defineConfig } from "vite";

const commandsDirectory = "scripts/commands";

export default defineConfig({
  resolve: { tsconfigPaths: true },
  publicDir: false,
  ssr: { noExternal: true, external: ["@sentry/tanstackstart-react"] },
  build: {
    ssr: true,
    outDir: ".output/server/commands",
    rolldownOptions: {
      input: Object.fromEntries(
        readdirSync(commandsDirectory).map((file) => [
          basename(file, ".ts"),
          `${commandsDirectory}/${file}`,
        ]),
      ),
      output: { entryFileNames: "[name].mjs", chunkFileNames: "_[hash].mjs" },
    },
  },
});
