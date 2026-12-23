export const siteConfig = {
  name: "Café de Toulouse",
  timeZone: "Europe/Paris",
};

export function pageTitle(page: string): string {
  return `${page} · ${siteConfig.name}`;
}
