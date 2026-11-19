export type ShareResult = "shared" | "copied" | "cancelled" | "failed";

function fallbackCopyText(text: string): boolean {
  if (typeof document === "undefined" || !document.body) return false;
  const previouslyFocused = document.activeElement as HTMLElement | null;
  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  textarea.style.pointerEvents = "none";
  document.body.appendChild(textarea);
  textarea.focus();
  textarea.select();
  let ok = false;
  try {
    ok = typeof document.execCommand === "function" && document.execCommand("copy");
  } catch {
    ok = false;
  } finally {
    textarea.remove();
    if (previouslyFocused && previouslyFocused.isConnected && typeof previouslyFocused.focus === "function") {
      try {
        previouslyFocused.focus();
      } catch {}
    }
  }
  return ok;
}

/**
 * Share via Web Share API when available, falling back to Clipboard API and
 * execCommand("copy") if sharing fails for a non-user-cancel reason.
 */
export async function shareOrCopy(data: { title: string; text: string; url: string }): Promise<ShareResult> {
  if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
    try {
      await navigator.share(data);
      return "shared";
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") return "cancelled";
    }
  }
  if (typeof navigator !== "undefined" && navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
    try {
      await navigator.clipboard.writeText(data.url);
      return "copied";
    } catch {}
  }
  if (fallbackCopyText(data.url)) return "copied";
  return "failed";
}
