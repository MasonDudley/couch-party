"use client";

// Compact 1-line live room status bar with an opt-in, unrotated, scrollable
// room-screen modal. Keeps the TV view inside an isolated <iframe> so TV
// vw/vh/dvh/fixed CSS cannot bleed into /play/[code] and useSportsAudio()
// cannot execute against the phone's unlocked AudioContext.

import { useCallback, useEffect, useRef, useState } from "react";
import type { HubView } from "@/lib/hub/view";
import { ROOM_SCREEN_READY, ROOM_SCREEN_VIEW } from "@/lib/client/roomScreen";
import { spectatorUrl } from "@/lib/client/spectator";

const W = 1024;
const H = 640;

export function RoomScreen({
  code,
  view,
  serverNow,
  seconds,
  paused,
}: {
  code: string;
  view: HubView;
  serverNow: () => number;
  seconds?: number | null;
  paused?: boolean;
}) {
  const iframe = useRef<HTMLIFrameElement>(null);
  const latest = useRef({ view, serverNow });
  const [open, setOpen] = useState(false);
  const [bigScreenCopied, setBigScreenCopied] = useState(false);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimer.current) clearTimeout(copyTimer.current);
    };
  }, []);

  const shareBigScreen = async () => {
    if (!view.spectatorToken || typeof window === "undefined") return;
    const url = spectatorUrl(window.location.origin, code, view.spectatorToken);
    try {
      if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
        await navigator.share({
          title: "Couch Party big screen",
          text: `Open the big screen for room ${code} (view-only)`,
          url,
        });
        return;
      }
      await navigator.clipboard.writeText(url);
      setBigScreenCopied(true);
      if (copyTimer.current) clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => setBigScreenCopied(false), 2000);
    } catch {}
  };

  const post = useCallback(() => {
    const { view: v, serverNow: now } = latest.current;
    iframe.current?.contentWindow?.postMessage(
      { type: ROOM_SCREEN_VIEW, view: v, offset: now() - Date.now() },
      window.location.origin,
    );
  }, []);

  // A newly mounted frame says it's ready; answer with the current snapshot.
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== window.location.origin || e.source !== iframe.current?.contentWindow) return;
      if ((e.data as { type?: string })?.type === ROOM_SCREEN_READY) post();
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [post]);

  // …and every fresh snapshot while the modal is open.
  useEffect(() => {
    latest.current = { view, serverNow };
    if (open) post();
  }, [view, serverNow, post, open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [open]);

  const meta = view.game?.view.meta;
  const playerIds = new Set(view.players.map((p) => p.id));
  const doneCount = meta?.doneIds ? meta.doneIds.filter((id) => playerIds.has(id)).length : null;
  const primaryStatus =
    doneCount !== null
      ? `${doneCount}/${view.players.length} locked in`
      : meta?.mood === "recap"
        ? "Final scores"
        : (meta?.badge ?? `${view.players.length} ${view.players.length === 1 ? "player" : "players"}`);

  const isPaused = paused ?? (meta?.pausedMs !== null && meta?.pausedMs !== undefined);
  const shownSeconds =
    seconds !== undefined
      ? seconds
      : meta?.pausedMs !== null && meta?.pausedMs !== undefined
        ? Math.ceil(meta.pausedMs / 1000)
        : meta?.endsAt
          ? Math.ceil(Math.max(0, meta.endsAt - serverNow()) / 1000)
          : null;
  const timerLabel = isPaused ? "⏸️ Paused" : shownSeconds !== null ? `⏱️ ${shownSeconds}s` : null;
  const urgent = !isPaused && shownSeconds !== null && shownSeconds <= 5;

  return (
    <>
      <section className="panel flex min-h-11 items-center justify-between gap-3 px-3 py-2" aria-label="Room status">
        <div className="flex min-w-0 flex-1 items-center gap-2 truncate text-sm font-semibold text-muted">
          <span className="truncate text-ink">{primaryStatus}</span>
          {timerLabel && (
            <>
              <span aria-hidden>·</span>
              <span className={`shrink-0 tabular-nums ${urgent ? "font-bold text-accent" : ""}`}>{timerLabel}</span>
            </>
          )}
        </div>
        <button
          type="button"
          className="btn btn-ghost min-h-9 shrink-0 px-3 py-1 text-sm"
          aria-expanded={open}
          aria-haspopup="dialog"
          onClick={() => setOpen((v) => !v)}
        >
          📺 Room screen
        </button>
      </section>

      {open && (
        <div
          className="fixed inset-0 z-[60] flex flex-col bg-bg"
          role="dialog"
          aria-modal="true"
          aria-label="Room screen"
        >
          <div className="flex shrink-0 items-center justify-between gap-3 border-b border-line bg-bg px-4 py-3">
            <div className="min-w-0">
              <div className="truncate font-display text-base font-extrabold">📺 Room screen</div>
              <div className="truncate text-xs text-muted">
                {primaryStatus}
                {timerLabel ? ` · ${timerLabel}` : ""}
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {view.spectatorToken && (
                <button
                  type="button"
                  className="btn btn-ghost min-h-11 shrink-0 px-3 py-1 text-sm"
                  onClick={() => void shareBigScreen()}
                >
                  {bigScreenCopied ? "✓ Link copied" : "📺 Open big screen on another device"}
                </button>
              )}
              <button
                type="button"
                className="btn min-h-11 shrink-0 px-4 py-1 text-sm"
                onClick={() => setOpen(false)}
              >
                ✕ Close
              </button>
            </div>
          </div>
          <div className="safe-bottom min-h-0 flex-1 overflow-auto overscroll-contain p-3">
            <iframe
              ref={iframe}
              src={`/tv/${code}?screen`}
              title="Room screen"
              className="mx-auto block shrink-0 rounded-2xl border border-line bg-bg shadow-2xl"
              style={{ width: W, height: H }}
            />
          </div>
        </div>
      )}
    </>
  );
}
