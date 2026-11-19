"use client";

// Decides whether this browser should host (show the QR code), join, or ask.
// TV browsers often report small "screens" and touch-like pointers, so we go
// by the user agent and let people override it with "This is the TV".

const TV_UA = /smart-?tv|smarttv|tizen|web0s|webos|netcast|bravia|hbbtv|vidaa|roku|crkey|googletv|android ?tv|\baft[a-z]|fire ?tv|opera tv|viera|philipstv|playstation|xbox|appletv|\btv\b/i;
const PHONE_UA = /iphone|ipod|android.*mobile|windows phone|blackberry|mobile safari|opera mini|iemobile/i;
const TABLET_UA = /ipad|tablet|android(?!.*mobile)/i;
const KEY = "cp.isTv";

export function rememberTv() {
  try {
    localStorage.setItem(KEY, "1");
  } catch {}
}

export function forgetTv() {
  try {
    localStorage.removeItem(KEY);
    localStorage.removeItem("dp.isTv");
  } catch {}
}

function rememberedTv() {
  try {
    return (localStorage.getItem(KEY) ?? localStorage.getItem("dp.isTv")) === "1";
  } catch {
    return false;
  }
}

/** True only when the browser's user agent identifies a TV or console, ignoring rememberedTv(). */
export function isTvUserAgent(): boolean {
  return typeof navigator !== "undefined" && TV_UA.test(navigator.userAgent);
}

/**
 * What the home page should do on this device: TVs (and anything that has
 * hosted before) show the QR lobby, phones and tablets join, and anything else
 * (laptops, desktops) is asked.
 */
export function deviceKind(): "tv" | "phone" | "unsure" {
  if (rememberedTv()) return "tv";
  if (isTvUserAgent()) return "tv";
  const ua = navigator.userAgent;
  // iPadOS reports itself as a Mac; a Mac with a touchscreen is an iPad.
  const iPad = /macintosh/i.test(ua) && navigator.maxTouchPoints > 1;
  return PHONE_UA.test(ua) || TABLET_UA.test(ua) || iPad ? "phone" : "unsure";
}
