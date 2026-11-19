/**
 * Extract a 4-letter room code from typed input or a pasted invite/TV URL
 * (e.g. "https://masondudley.com/play/BCDF" -> "BCDF"). Never turns a URL's
 * "http" scheme into a bogus room code.
 */
export function extractRoomCode(input: string): string {
  const trimmed = input.trim();
  const urlMatch = trimmed.match(/(?:^|\/)(?:play|tv)\/([a-zA-Z]{4})(?=[/?#\s]|$)/i);
  if (urlMatch) return urlMatch[1].toUpperCase();
  const codeMatch = trimmed.match(/\bcode[:\s]+([a-zA-Z]{4})(?![a-zA-Z])/i);
  if (codeMatch) return codeMatch[1].toUpperCase();
  if (/https?:\/\//i.test(trimmed) || /\.[a-z]{2,}\//i.test(trimmed)) return "";
  return trimmed.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 4);
}
