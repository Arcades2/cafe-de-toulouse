export const siteConfig = {
  name: "Café de Toulouse",
};

export function pageTitle(page: string): string {
  return `${page} · ${siteConfig.name}`;
}
