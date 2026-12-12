"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { HubView as RoomView } from "@/lib/hub/view";
import { subscribeRoomBroadcast } from "@/lib/client/realtime";

/** AbortController + setTimeout helper so Chrome < 103 / Safari < 16 / Smart TVs work without AbortSignal.timeout(). */
function startTimeout(ms: number) {
  if (typeof AbortController === "undefined") {
    return { signal: undefined as AbortSignal | undefined, clear: () => {} };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  return { signal: controller.signal, clear: () => clearTimeout(timer) };
}

export function useRoom(code: string, token: string | null, options?: { spectate?: boolean }) {
  const spectate = Boolean(options?.spectate);
  const canFetch = Boolean(token) || spectate;
  const sessionKey = `${code}:${spectate ? "1" : "0"}:${token ?? ""}`;
  const [view, setView] = useState<RoomView | null>(null);
  const [error, setError] = useState<{ status: number; message: string; code?: string } | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);
  const [joinOrigin, setJoinOrigin] = useState<string | null>(() =>
    typeof window !== "undefined" && !["localhost", "127.0.0.1"].includes(window.location.hostname)
      ? window.location.origin : null,
  );
  const [live, setLive] = useState(false);
  const offset = useRef(0);
  const syncedAt = useRef(0);
  const room = useRef(code);
  const session = useRef(sessionKey);
  const viewerRef = useRef<RoomView["viewer"] | null>(null);
  const noTvRef = useRef(false);
  const version = useRef(0);
  const snapshotNow = useRef(0);
  const targetVersion = useRef(0);
  const etagRef = useRef<string | null>(null);
  const hasErrorRef = useRef(false);
  const offlineRef = useRef(false);
  const inflight = useRef<string | null>(null);
  const queued = useRef(false);

  useEffect(() => {
    if (session.current === sessionKey) return;
    session.current = sessionKey;
    room.current = code;
    viewerRef.current = null;
    noTvRef.current = false;
    version.current = 0;
    snapshotNow.current = 0;
    targetVersion.current = 0;
    etagRef.current = null;
    hasErrorRef.current = false;
    offlineRef.current = false;
    queued.current = false;
    setView(null);
    setError(null);
    setActionError(null);
    setOffline(false);
  }, [code, sessionKey]);

  const accept = useCallback((next: RoomView, sentAt: number) => {
    if (next.code !== room.current || next.version < version.current ||
      (next.version === version.current && next.now < snapshotNow.current)) return;
    version.current = next.version;
    snapshotNow.current = next.now;
    viewerRef.current = next.viewer;
    noTvRef.current = Boolean(next.noTv);
    if (spectate && next.movedTo) queued.current = false;
    const rtt = Date.now() - sentAt;
    if (rtt < 800 || Date.now() - syncedAt.current > 30_000) {
      offset.current = next.now + rtt / 2 - Date.now();
      syncedAt.current = Date.now();
    }
    setView(next);
  }, [spectate]);

  const refresh = useCallback(async function refreshRoom() {
    if (!canFetch || session.current !== sessionKey) return;
    if (inflight.current === sessionKey) {
      queued.current = true;
      return;
    }
    inflight.current = sessionKey;
    const sentAt = Date.now();
    const timeout = startTimeout(10_000);
    try {
      const url = spectate ? `/api/rooms/${code}?spectate=1` : `/api/rooms/${code}`;
      const headers: Record<string, string> = {};
      if (token) headers.Authorization = `Bearer ${token}`;
      if (etagRef.current) headers["If-None-Match"] = etagRef.current;
      const res = await fetch(url, {
        ...(Object.keys(headers).length ? { headers } : {}),
        cache: "no-store",
        signal: timeout.signal,
      });
      if (session.current !== sessionKey) return;
      if (res.status === 304) {
        if (hasErrorRef.current) {
          hasErrorRef.current = false;
          setError(null);
        }
        if (offlineRef.current) {
          offlineRef.current = false;
          setOffline(false);
        }
        const nextEtag = res.headers.get("etag");
        if (nextEtag) etagRef.current = nextEtag;
        const serverTs = Number(res.headers.get("x-server-now"));
        if (Number.isFinite(serverTs) && serverTs > 0) {
          const rtt = Date.now() - sentAt;
          if (rtt < 800 || Date.now() - syncedAt.current > 30_000) {
            offset.current = serverTs + rtt / 2 - Date.now();
            syncedAt.current = Date.now();
          }
        }
        return;
      }
      const body = await res.json().catch(() => ({}));
      if (session.current !== sessionKey) return;
      if (!res.ok) {
        const errCode = typeof body.code === "string" ? body.code : undefined;
        hasErrorRef.current = true;
        setError({ status: res.status, message: body.error ?? "Something went wrong.", code: errCode });
      } else {
        if (hasErrorRef.current) {
          hasErrorRef.current = false;
          setError(null);
        }
        if (offlineRef.current) {
          offlineRef.current = false;
          setOffline(false);
        }
        const nextEtag = res.headers.get("etag");
        if (nextEtag) etagRef.current = nextEtag;
        const data = body as { view: RoomView; joinOrigin?: unknown };
        if (typeof data.joinOrigin === "string" && data.joinOrigin) {
          setJoinOrigin(data.joinOrigin);
        } else if (typeof window !== "undefined") {
          setJoinOrigin((prev) => prev ?? window.location.origin);
        }
        accept(data.view, sentAt);
      }
    } catch {
      if (session.current === sessionKey) {
        offlineRef.current = true;
        setOffline(true);
      }
    } finally {
      timeout.clear();
      if (inflight.current === sessionKey) inflight.current = null;
      if (session.current === sessionKey && queued.current) {
        queued.current = false;
        void refreshRoom();
      }
    }
  }, [code, token, spectate, canFetch, sessionKey, accept]);

  const stopped =
    error?.status === 401 ||
    error?.status === 404 ||
    error?.code === "removed" ||
    (spectate && Boolean(view?.movedTo));

  // Poll + wake/online listeners.
  useEffect(() => {
    if (!canFetch || stopped) return;
    void Promise.resolve().then(refresh);
    const interval = setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, live ? 4000 : 1200);
    const onWake = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    const onOnline = () => void refresh();
    document.addEventListener("visibilitychange", onWake);
    window.addEventListener("focus", onWake);
    window.addEventListener("online", onOnline);
    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onWake);
      window.removeEventListener("focus", onWake);
      window.removeEventListener("online", onOnline);
    };
  }, [canFetch, refresh, live, stopped]);

  useEffect(() => {
    if (!canFetch || stopped) return;
    let active = true;
    let pending: ReturnType<typeof setTimeout> | undefined;
    const schedule = () => {
      if (pending !== undefined) return;
      pending = setTimeout(() => {
        pending = undefined;
        void refresh().then(() => {
          if (version.current < targetVersion.current) schedule();
        });
      }, 50 + Math.random() * 200);
    };
    const unsubscribe = subscribeRoomBroadcast(
      `room-${code}`,
      "changed",
      (rawPayload) => {
        const payload = rawPayload as { version?: unknown; displayOnly?: unknown } | undefined;
        if (payload?.displayOnly === true && viewerRef.current === "player" && !noTvRef.current) {
          return;
        }
        const announced = Number(payload?.version);
        if (announced && announced <= version.current) return;
        if (announced > targetVersion.current) targetVersion.current = announced;
        schedule();
      },
      (status) => {
        if (active) setLive(status === "SUBSCRIBED");
      },
    );
    return () => {
      active = false;
      clearTimeout(pending);
      unsubscribe?.();
    };
  }, [code, canFetch, refresh, stopped]);

  // Refetch right after the current phase deadline. Only the true displayToken
  // owner goes first (stagger 0); phones and spectator second screens follow at
  // staggered moments so they don't all race on phase timers.
  const endsAt = view?.game?.view.meta.endsAt ?? null;
  const viewer = view?.viewer;
  useEffect(() => {
    if (!endsAt || stopped) return;
    const stagger = !spectate && viewer === "display" ? 0 : 300 + Math.random() * 600;
    const wait = Math.max(0, endsAt - (Date.now() + offset.current)) + 350 + stagger;
    const t = setTimeout(() => void refresh(), wait);
    const late = setTimeout(() => void refresh(), wait + 3000);
    const followUp = setTimeout(() => void refresh(), wait + 3800);
    return () => {
      clearTimeout(t);
      clearTimeout(late);
      clearTimeout(followUp);
    };
  }, [endsAt, viewer, spectate, stopped, refresh]);

  const send = useCallback(
    async (action: unknown): Promise<boolean> => {
      if (spectate || !token || viewerRef.current === "spectator") return false;
      setActionError(null);
      const sentAt = Date.now();
      const timeout = startTimeout(12_000);
      try {
        const res = await fetch(`/api/rooms/${code}/action`, {
          method: "POST",
          headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
          body: JSON.stringify(action),
          signal: timeout.signal,
        });
        const body = await res.json().catch(() => ({}));
        if (session.current !== sessionKey) return false;
        if (!res.ok) {
          if (res.status === 403 && body.code === "removed") {
            hasErrorRef.current = true;
            setError({
              status: res.status,
              message: body.error ?? "You were removed from this room.",
              code: "removed",
            });
            return false;
          }
          if (res.status === 401 && (action as { type?: unknown } | null)?.type === "leave") {
            return true;
          }
          setActionError(body.error ?? "That didn't work.");
          void refresh();
          return false;
        }
        if (offlineRef.current) {
          offlineRef.current = false;
          setOffline(false);
        }
        const nextView = (body as { view?: RoomView | null }).view;
        if (nextView) {
          // Action replies advance room version without an ETag header; clear the
          // stale ETag so the next poll negotiates a fresh validator.
          etagRef.current = null;
          accept(nextView, sentAt);
        }
        return true;
      } catch {
        if (session.current !== sessionKey) return false;
        offlineRef.current = true;
        setOffline(true);
        setActionError("Connection hiccup — your tap didn't go through.");
        return false;
      } finally {
        timeout.clear();
      }
    },
    [code, token, spectate, sessionKey, accept, refresh],
  );

  const serverNow = useCallback(() => Date.now() + offset.current, []);
  const clearActionError = useCallback(() => setActionError(null), []);

  return { view, error, actionError, clearActionError, offline, send, refresh, serverNow, joinOrigin };
}

export function useCountdown(view: RoomView | null, serverNow: () => number) {
  const meta = view?.game?.view.meta;
  const endsAt = meta?.endsAt ?? null;
  const pausedMs = meta?.pausedMs ?? null;
  const syncedNow = view?.now ?? 0;
  const [, setShown] = useState(0);
  useEffect(() => {
    if (!endsAt) return;
    const tick = () => setShown(Math.ceil(Math.max(0, endsAt - serverNow()) / 1000));
    tick();
    const id = setInterval(tick, 250);
    return () => clearInterval(id);
  }, [endsAt, syncedNow, serverNow]);
  if (pausedMs !== null) return { seconds: Math.ceil(pausedMs / 1000), paused: true };
  if (!endsAt) return null;
  return { seconds: Math.ceil(Math.max(0, endsAt - serverNow()) / 1000), paused: false };
}
