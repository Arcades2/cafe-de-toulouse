import { registerHooks } from "node:module";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "msw" || specifier.startsWith("msw/")) {
      throw new Error("MSW was loaded");
    }
    return nextResolve(specifier, context);
  },
});
