"use client";

import { clientId, profile, seats } from "./storage";

/**
 * Joins a room using this phone's saved name, icon, and color. Returns false if
 * there's no saved profile (the caller should show the join form instead).
 * Returns true without joining if this phone already has a seat in the room.
 */
export async function quickJoin(code: string): Promise<boolean> {
  // Already seated here (e.g. a second tap on "Join room X"): joining again
  // would add a duplicate player.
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
