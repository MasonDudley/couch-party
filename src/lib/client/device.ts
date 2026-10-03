"use client";

// Decides whether this browser should host (show the QR code) or join.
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

/** True when this device should show the join screen instead of hosting. */
export function shouldJoin(): boolean {
  if (rememberedTv()) return false;
  const ua = navigator.userAgent;
  if (TV_UA.test(ua)) return false;
  // iPadOS reports itself as a Mac; a Mac with a touchscreen is an iPad.
  const iPad = /macintosh/i.test(ua) && navigator.maxTouchPoints > 1;
  return PHONE_UA.test(ua) || TABLET_UA.test(ua) || iPad;
}
