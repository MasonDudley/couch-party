"use client";

// Keeps a RoomView fresh. Supabase Realtime (when configured) pushes a "changed"
// ping; polling is the safety net, and we refetch on wake, reconnect, and at
// every phase deadline so timers advance even if nobody taps anything.

import { useCallback, useEffect, useRef, useState } from "react";
import { createClient } from "@supabase/supabase-js";
import type { RoomView } from "@/lib/game/view";
import type { Action } from "@/lib/game/types";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SUPABASE_ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const realtime = SUPABASE_URL && SUPABASE_ANON ? createClient(SUPABASE_URL, SUPABASE_ANON) : null;

export interface RoomError {
  status: number;
  message: string;
}

export function useRoom(code: string, token: string | null) {
  const [view, setView] = useState<RoomView | null>(null);
  const [error, setError] = useState<RoomError | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [joinOrigin, setJoinOrigin] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);
  // Whether the realtime push channel is actually connected. Older TV browsers
  // may never connect, so we poll quickly until it is.
  const [live, setLive] = useState(false);
  const offset = useRef(0);
  const version = useRef(0);
  const inflight = useRef(false);
  const queued = useRef(false);

  const accept = useCallback((next: RoomView, sentAt: number) => {
    if (next.version < version.current) return;
    version.current = next.version;
    const rtt = Date.now() - sentAt;
    offset.current = next.now + rtt / 2 - Date.now();
    setView(next);
  }, []);

  const fetchOnce = useCallback(async () => {
    const sentAt = Date.now();
    try {
      const res = await fetch(`/api/rooms/${code}`, {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });
      const body = await res.json();
      if (!res.ok) {
        setError({ status: res.status, message: body.error ?? "Something went wrong." });
      } else {
        setError(null);
        setOffline(false);
        if (body.joinOrigin) setJoinOrigin(body.joinOrigin);
        accept(body.view, sentAt);
      }
    } catch {
      setOffline(true);
    }
  }, [code, token, accept]);

  // Coalesces overlapping refresh requests into at most one follow-up fetch.
  const refresh = useCallback(async () => {
    if (!token) return;
    if (inflight.current) {
      queued.current = true;
      return;
    }
    inflight.current = true;
    try {
      do {
        queued.current = false;
        await fetchOnce();
      } while (queued.current);
    } finally {
      inflight.current = false;
    }
  }, [token, fetchOnce]);

  // Polling + wake/reconnect.
  useEffect(() => {
    if (!token) return;
    void refresh();
    const every = live ? 4000 : 1200;
    const id = setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, every);
    const wake = () => document.visibilityState === "visible" && void refresh();
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("online", wake);
    window.addEventListener("focus", wake);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("online", wake);
      window.removeEventListener("focus", wake);
    };
  }, [token, refresh, live]);

  // Realtime push.
  useEffect(() => {
    if (!token || !realtime) return;
    const channel = realtime
      .channel(`room-${code}`)
      .on("broadcast", { event: "changed" }, () => void refresh())
      .subscribe((status) => setLive(status === "SUBSCRIBED"));
    return () => {
      void realtime.removeChannel(channel);
    };
  }, [code, token, refresh]);

  // Refetch right after the current phase deadline.
  const endsAt = view?.phaseEndsAt ?? null;
  useEffect(() => {
    if (!endsAt) return;
    const wait = Math.max(0, endsAt - (Date.now() + offset.current)) + 350;
    const t = setTimeout(() => void refresh(), wait);
    return () => clearTimeout(t);
  }, [endsAt, refresh]);

  const send = useCallback(
    async (action: Action): Promise<boolean> => {
      if (!token) return false;
      const sentAt = Date.now();
      try {
        const res = await fetch(`/api/rooms/${code}/action`, {
          method: "POST",
          headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
          body: JSON.stringify(action),
        });
        const body = await res.json();
        if (!res.ok) {
          setActionError(body.error ?? "That didn't work.");
          void refresh();
          return false;
        }
        setActionError(null);
        accept(body.view, sentAt);
        return true;
      } catch {
        setActionError("Connection lost. Trying again…");
        setOffline(true);
        return false;
      }
    },
    [code, token, accept, refresh],
  );

  const serverNow = useCallback(() => Date.now() + offset.current, []);

  return { view, error, actionError, clearActionError: () => setActionError(null), offline, send, refresh, serverNow, joinOrigin };
}

/** Seconds remaining in the current phase, ticking locally against server time. */
export function useCountdown(view: RoomView | null, serverNow: () => number) {
  const [, force] = useState(0);
  useEffect(() => {
    if (!view?.phaseEndsAt) return;
    const id = setInterval(() => force((n) => n + 1), 250);
    return () => clearInterval(id);
  }, [view?.phaseEndsAt]);
  if (!view) return null;
  if (view.pausedRemainingMs !== null) return { seconds: Math.ceil(view.pausedRemainingMs / 1000), paused: true };
  if (!view.phaseEndsAt) return null;
  const ms = Math.max(0, view.phaseEndsAt - serverNow());
  return { seconds: Math.ceil(ms / 1000), paused: false };
}
