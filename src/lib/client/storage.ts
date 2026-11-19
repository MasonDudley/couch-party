"use client";

// Device-local secrets: player seats, display tokens, and the house deck key.

import { useMemo, useSyncExternalStore } from "react";

export interface Seat {
  token: string;
  playerId: string;
}

// In-memory fallback for private browsing, strict webviews, or Smart TV browsers
// where localStorage throws or silently drops writes.
const memory = new Map<string, string>();

const get = <T,>(key: string): T | null => {
  const legacyKey = key.replace(/^cp\./, "dp.");
  let raw: string | null = memory.get(key) ?? memory.get(legacyKey) ?? null;
  if (raw === null) {
    try {
      raw = localStorage.getItem(key) ?? localStorage.getItem(legacyKey);
    } catch {
      raw = null;
    }
  }
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
};

const CHANGE = "cp-storage";

const set = (key: string, value: unknown) => {
  const raw = JSON.stringify(value);
  try {
    localStorage.setItem(key, raw);
    if (localStorage.getItem(key) === raw) {
      memory.delete(key);
    } else {
      memory.set(key, raw);
    }
  } catch {
    // Private browsing or locked-down browsers can block storage; keep in memory
    // so the session still works until refresh.
    memory.set(key, raw);
  }
  window.dispatchEvent(new Event(CHANGE));
};

const remove = (key: string) => {
  const legacyKey = key.replace(/^cp\./, "dp.");
  memory.delete(key);
  memory.delete(legacyKey);
  try {
    localStorage.removeItem(key);
    localStorage.removeItem(legacyKey);
  } catch {}
  window.dispatchEvent(new Event(CHANGE));
};

function subscribe(onChange: () => void) {
  window.addEventListener(CHANGE, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(CHANGE, onChange);
    window.removeEventListener("storage", onChange);
  };
}

/**
 * Reads a stored value without a hydration mismatch: `undefined` during SSR and
 * the first client render, then the real value (re-rendering on changes).
 */
export function useStored<T>(read: () => T | null): T | null | undefined {
  const raw = useSyncExternalStore(
    subscribe,
    () => JSON.stringify(read() ?? null),
    () => undefined,
  );
  return useMemo(() => (raw === undefined ? undefined : (JSON.parse(raw) as T | null)), [raw]);
}

const normCode = (code: string) => code.toUpperCase();

export const seats = {
  get: (code: string) => get<Seat>(`cp.seat.${normCode(code)}`),
  set: (code: string, seat: Seat) => set(`cp.seat.${normCode(code)}`, seat),
  clear: (code: string) => remove(`cp.seat.${normCode(code)}`),
};

export const displays = {
  get: (code: string) => get<string>(`cp.display.${normCode(code)}`),
  set: (code: string, token: string) => set(`cp.display.${normCode(code)}`, token),
};

/** The room this device last displayed, so a reload resumes it instead of making a new one. */
export const lastDisplay = {
  get: () => get<string>("cp.lastDisplay")?.toUpperCase() ?? null,
  set: (code: string) => set("cp.lastDisplay", normCode(code)),
  clear: () => remove("cp.lastDisplay"),
};

export const profile = {
  get: () => get<{ name: string; avatar: string; color: string }>("cp.profile"),
  set: (p: { name: string; avatar: string; color: string }) => set("cp.profile", p),
};

export function readHouseKey(): string | null {
  return get<string>("cp.houseKey");
}

/** Returns this device's house deck key, creating one on first use. */
export function houseKey(): string {
  let key = get<string>("cp.houseKey");
  if (!key) {
    const bytes = crypto.getRandomValues(new Uint8Array(18));
    key = btoa(String.fromCharCode(...bytes)).replace(/[+/=]/g, (c) => ({ "+": "-", "/": "_", "=": "" })[c]!);
    set("cp.houseKey", key);
  }
  return key;
}

export function setHouseKey(key: string) {
  set("cp.houseKey", key);
}

/** Returns a stable per-browser identifier used so host removals stick. */
export function clientId(): string {
  let id = get<string>("cp.clientId");
  if (!id) {
    const bytes = crypto.getRandomValues(new Uint8Array(18));
    id = btoa(String.fromCharCode(...bytes)).replace(/[+/=]/g, (c) => ({ "+": "-", "/": "_", "=": "" })[c]!);
    set("cp.clientId", id);
  }
  return id;
}
