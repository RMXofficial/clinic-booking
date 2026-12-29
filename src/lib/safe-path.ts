/** A path inside this site, or the fallback. Keeps "?next=" from sending people elsewhere. */
export function safePath(value: string | undefined, fallback: string): string {
  const base = "http://site.invalid";
  if (!value?.startsWith("/") || !URL.canParse(value, base)) return fallback;
  const url = new URL(value, base);
  return url.origin === base ? `${url.pathname}${url.search}` : fallback;
}
