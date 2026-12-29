import { paraglideVitePlugin } from "@inlang/paraglide-js";
import { sentryTanstackStart } from "@sentry/tanstackstart-react/vite";
import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { nitro } from "nitro/vite";
import { defineConfig } from "vite";

export default defineConfig({
  resolve: { tsconfigPaths: true },
  define: {
    "import.meta.env.SENTRY_ENVIRONMENT": JSON.stringify(
      process.env.SENTRY_ENVIRONMENT ?? "",
    ),
    "import.meta.env.SENTRY_DSN": JSON.stringify(process.env.SENTRY_DSN ?? ""),
  },
  plugins: [
    paraglideVitePlugin({ project: "./project.inlang" }),
    tailwindcss(),
    tanstackStart(),
    nitro({
      serverEntry: "./src/node-server.ts",
      traceDeps: ["msw*", "@mswjs/*", "sharp"],
    }),
    viteReact(),
    process.env.SENTRY_AUTH_TOKEN
      ? sentryTanstackStart({
          autoInstrument: false,
          buildTimeInstrumentation: false,
          telemetry: false,
          errorHandler: (error) => {
            throw error;
          },
        })
      : [],
  ],
});
