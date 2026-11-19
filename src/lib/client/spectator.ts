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
