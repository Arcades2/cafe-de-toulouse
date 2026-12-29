import "@/platform/env.server";

import type { NitroServerEntry } from "nitro/types";
import { shutdownTimeoutSeconds } from "@/platform/shutdown-timeout";

export default {
  gracefulShutdown: { gracefulTimeout: shutdownTimeoutSeconds },
} satisfies NitroServerEntry;
