// Helpers for second-screen spectator links (/tv/ABCD#v=<spectatorToken>).

export function spectatorPath(code: string, spectatorToken: string): string {
  return `/tv/${code.toUpperCase()}#v=${encodeURIComponent(spectatorToken)}`;
}

export function spectatorUrl(origin: string, code: string, spectatorToken: string): string {
  return `${origin.replace(/\/$/, "")}${spectatorPath(code, spectatorToken)}`;
}

/**
 * Extracts a spectator token from `#v=<token>` (preferred, never hits server logs
 * or Referer headers) or `?v=<token>` fallback.
 */
export function readSpectatorTokenFromLocation(loc: { hash: string; search: string }): {
  present: boolean;
  token: string | null;
} {
  const hashRaw = loc.hash.startsWith("#") ? loc.hash.slice(1) : loc.hash;
  if (hashRaw) {
    const hashParams = new URLSearchParams(hashRaw);
    if (hashParams.has("v")) {
      return { present: true, token: hashParams.get("v")?.trim() || null };
    }
  }
  if (loc.search) {
    const searchParams = new URLSearchParams(loc.search);
    if (searchParams.has("v")) {
      return { present: true, token: searchParams.get("v")?.trim() || null };
    }
  }
  return { present: false, token: null };
}

/**
 * If `?v=` is present in the query string, returns a replacement relative URL
 * with `v` removed from `search` and moved into `#v=` (unless `#v=` is already
 * present). Keeps the spectator token out of Referer headers and server logs
 * on later navigations. Returns `null` when `?v=` is absent.
 */
export function moveSpectatorTokenToHashUrl(loc: {
  pathname: string;
  search: string;
  hash: string;
}): string | null {
  if (!loc.search) return null;
  const searchParams = new URLSearchParams(loc.search);
  if (!searchParams.has("v")) return null;
  const queryValue = searchParams.get("v")?.trim() ?? "";
  searchParams.delete("v");
  const nextSearch = searchParams.toString();

  const hashRaw = loc.hash.startsWith("#") ? loc.hash.slice(1) : loc.hash;
  const hashParams = new URLSearchParams(hashRaw);
  if (!hashParams.has("v")) {
    hashParams.set("v", queryValue);
  }
  const nextHash = hashParams.toString();
  return `${loc.pathname}${nextSearch ? `?${nextSearch}` : ""}${nextHash ? `#${nextHash}` : ""}`;
}
