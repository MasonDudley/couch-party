"use client";

import { clientId, profile, seats } from "./storage";

export async function quickJoin(code: string): Promise<boolean> {
  if (seats.get(code)) return true;
  const p = profile.get();
  if (!p) return false;
  try {
    const res = await fetch(`/api/rooms/${code}/join`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...p, clientId: clientId() }),
    });
    if (!res.ok) return false;
    const body = await res.json();
    seats.set(code, { token: body.token, playerId: body.playerId });
    return true;
  } catch {
    return false;
  }
}
