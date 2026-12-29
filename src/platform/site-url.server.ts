import { env } from "./env.server";

export const localSiteUrl = "http://localhost:3000";

export function siteUrl(path: string): string {
  return new URL(path, env.SITE_URL ?? localSiteUrl).toString();
}

export function publicOrigin(request: Request): string {
  return new URL(env.SITE_URL ?? request.url).origin;
}
