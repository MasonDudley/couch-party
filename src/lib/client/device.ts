"use client";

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

export function deviceKind(): "tv" | "phone" | "unsure" {
  if (rememberedTv()) return "tv";
  const ua = navigator.userAgent;
  if (TV_UA.test(ua)) return "tv";
  const iPad = /macintosh/i.test(ua) && navigator.maxTouchPoints > 1;
  return PHONE_UA.test(ua) || TABLET_UA.test(ua) || iPad ? "phone" : "unsure";
}
