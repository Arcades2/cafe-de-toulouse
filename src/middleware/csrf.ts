import {
  createCsrfMiddleware,
  createServerOnlyFn,
} from "@tanstack/react-start";
import { publicOrigin } from "@/platform/site-url.server";

export const csrfMiddleware = createCsrfMiddleware({
  filter: ({ request }) => !safeMethods.has(request.method),
  origin: createServerOnlyFn(
    (origin, { request }) => origin === publicOrigin(request),
  ),
});

const safeMethods = new Set(["GET", "HEAD", "OPTIONS"]);
