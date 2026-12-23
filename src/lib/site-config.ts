export const siteConfig = {
  name: "cafe-de-toulouse",
  timeZone: "Europe/Paris",
};

export function pageTitle(page: string): string {
  return `${page} · ${siteConfig.name}`;
}
