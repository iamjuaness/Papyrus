// Websites the user downloads books from.
// shortcut: kept in localStorage, so library backups leave them out; move them to the
// database if they must travel with a backup.
const KEY = "library.sites";

/** The address as a web URL ("gutenberg.org" gets https), or null if it is not one. */
export function toSite(text: string): string | null {
  const typed = text.trim();
  if (!typed || /\s/.test(typed)) return null;
  try {
    const url = new URL(typed.includes(":") ? typed : `https://${typed}`);
    const web = url.protocol === "https:" || url.protocol === "http:";
    return web && url.hostname.includes(".") ? url.href : null;
  } catch {
    return null;
  }
}

export function savedSites(): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(saved)
      ? saved.flatMap((s) => (typeof s === "string" ? (toSite(s) ?? []) : []))
      : [];
  } catch {
    return [];
  }
}

export const saveSites = (sites: string[]) =>
  localStorage.setItem(KEY, JSON.stringify(sites));
