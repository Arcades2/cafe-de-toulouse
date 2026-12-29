import { readdirSync } from "node:fs";
import { basename } from "node:path";
import { defineConfig } from "vite";

const commandsDirectory = "scripts/commands";

export default defineConfig({
  resolve: { tsconfigPaths: true },
  publicDir: false,
  ssr: { noExternal: true, external: ["sharp"] },
  build: {
    ssr: true,
    outDir: ".output/server/commands",
    rolldownOptions: {
      external: [/^#tanstack-/, "tanstack-start-manifest:v"],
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
