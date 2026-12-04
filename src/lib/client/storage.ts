"use client";

import { useMemo, useSyncExternalStore } from "react";

export interface Seat {
  token: string;
  playerId: string;
}

const get = <T,>(key: string): T | null => {
  try {
    const raw = localStorage.getItem(key) ?? localStorage.getItem(key.replace(/^cp\./, "dp."));
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
};

const CHANGE = "cp-storage";

const set = (key: string, value: unknown) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
  }
  window.dispatchEvent(new Event(CHANGE));
};

const remove = (key: string) => {
  try {
    localStorage.removeItem(key);
    localStorage.removeItem(key.replace(/^cp\./, "dp."));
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

export function useStored<T>(read: () => T | null): T | null | undefined {
  const raw = useSyncExternalStore(
    subscribe,
    () => JSON.stringify(read() ?? null),
    () => undefined,
  );
  return useMemo(() => (raw === undefined ? undefined : (JSON.parse(raw) as T | null)), [raw]);
}

export const seats = {
  get: (code: string) => get<Seat>(`cp.seat.${code}`),
  set: (code: string, seat: Seat) => set(`cp.seat.${code}`, seat),
  clear: (code: string) => remove(`cp.seat.${code}`),
};

export const displays = {
  get: (code: string) => get<string>(`cp.display.${code}`),
  set: (code: string, token: string) => set(`cp.display.${code}`, token),
};

export const lastDisplay = {
  get: () => get<string>("cp.lastDisplay"),
  set: (code: string) => set("cp.lastDisplay", code),
  clear: () => remove("cp.lastDisplay"),
};

export const profile = {
  get: () => get<{ name: string; avatar: string; color: string }>("cp.profile"),
  set: (p: { name: string; avatar: string; color: string }) => set("cp.profile", p),
};

export function readHouseKey(): string | null {
  return get<string>("cp.houseKey");
}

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
