"use client";

// Compact 1-line live room status bar with an opt-in, unrotated, scrollable
// room-screen modal, plus a desktop lg: split-screen pane. Both keep the TV
// view inside an isolated <iframe> (/tv/[code]?screen) so TV vw/vh/dvh/fixed
// CSS cannot bleed into /play/[code] and useSportsAudio() cannot execute
// against the phone's unlocked AudioContext.

import { useCallback, useEffect, useRef, useState } from "react";
import type { HubView } from "@/lib/hub/view";
import { ROOM_SCREEN_READY, ROOM_SCREEN_VIEW } from "@/lib/client/roomScreen";
import { shareOrCopy } from "@/lib/client/share";
import { spectatorUrl } from "@/lib/client/spectator";

const W = 1024;
const H = 640;

function useRoomScreenBridge(
  view: HubView,
  serverNow: () => number,
  active: boolean,
) {
  const iframe = useRef<HTMLIFrameElement>(null);
  const latest = useRef({ view, serverNow });

  const post = useCallback(() => {
    const { view: v, serverNow: now } = latest.current;
    iframe.current?.contentWindow?.postMessage(
      { type: ROOM_SCREEN_VIEW, view: v, offset: now() - Date.now() },
      window.location.origin,
    );
  }, []);

  // A newly mounted frame says it's ready; answer with the current snapshot.
  useEffect(() => {
    if (!active) return;
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== window.location.origin || e.source !== iframe.current?.contentWindow) return;
      if ((e.data as { type?: string })?.type === ROOM_SCREEN_READY) post();
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [active, post]);

  // …and every fresh snapshot while the frame is mounted.
  useEffect(() => {
    latest.current = { view, serverNow };
    if (active) post();
  }, [view, serverNow, post, active]);

  return iframe;
}

function useShareBigScreen(code: string, spectatorToken: string | null | undefined) {
  const [bigScreenCopied, setBigScreenCopied] = useState(false);
  const [bigScreenError, setBigScreenError] = useState<string | null>(null);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimer.current) clearTimeout(copyTimer.current);
    };
  }, []);

  const shareBigScreen = async () => {
    if (!spectatorToken || typeof window === "undefined") return;
    setBigScreenError(null);
    const url = spectatorUrl(window.location.origin, code, spectatorToken);
    const result = await shareOrCopy({
      title: "Couch Party big screen",
      text: `Open the big screen for room ${code} (view-only)`,
      url,
    });
    if (result === "copied") {
      setBigScreenCopied(true);
      if (copyTimer.current) clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => setBigScreenCopied(false), 2000);
    } else if (result === "failed") {
      setBigScreenError(`Couldn't copy automatically. Share this link: ${url}`);
    }
  };

  return { bigScreenCopied, bigScreenError, shareBigScreen };
}

function getRoomScreenStatus(
  view: HubView,
  serverNow: () => number,
  seconds?: number | null,
  paused?: boolean,
) {
  const meta = view.game?.view.meta;
  const playerIds = new Set(view.players.map((p) => p.id));
  const doneCount = meta?.doneIds ? meta.doneIds.filter((id) => playerIds.has(id)).length : null;
  const primaryStatus = !view.game
    ? `Lobby · ${view.players.length} ${view.players.length === 1 ? "player" : "players"}`
    : doneCount !== null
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
  return { primaryStatus, timerLabel, urgent };
}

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
  const [open, setOpen] = useState(false);
  const iframe = useRoomScreenBridge(view, serverNow, open);
  const { bigScreenCopied, bigScreenError, shareBigScreen } = useShareBigScreen(code, view.spectatorToken);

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

  const { primaryStatus, timerLabel, urgent } = getRoomScreenStatus(view, serverNow, seconds, paused);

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
          <div className="flex shrink-0 items-center justify-between gap-3 border-b border-line bg-bg pt-[calc(0.75rem+env(safe-area-inset-top))] pb-3 pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))]">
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
          {bigScreenError && (
            <p role="alert" className="border-b border-line bg-bg px-4 py-2 text-xs font-semibold break-all text-accent">
              {bigScreenError}
            </p>
          )}
          <div className="safe-bottom min-h-0 flex-1 overflow-auto overscroll-contain pt-3 pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))]">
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

/**
 * Desktop lg: split-screen shared display pane for single-monitor laptop players.
 * Keeps the TV layout inside a scaled 1024×640 iframe so vw/vh/fixed CSS and
 * TV audio stay completely isolated from the phone controller pane.
 */
export function SplitRoomScreen({
  code,
  view,
  serverNow,
  seconds,
  paused,
  onHide,
}: {
  code: string;
  view: HubView;
  serverNow: () => number;
  seconds?: number | null;
  paused?: boolean;
  onHide: () => void;
}) {
  const iframe = useRoomScreenBridge(view, serverNow, true);
  const stageRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.65);
  const { bigScreenCopied, bigScreenError, shareBigScreen } = useShareBigScreen(code, view.spectatorToken);

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const measure = () => {
      const styles = window.getComputedStyle(el);
      const padX = (parseFloat(styles.paddingLeft) || 0) + (parseFloat(styles.paddingRight) || 0);
      const padY = (parseFloat(styles.paddingTop) || 0) + (parseFloat(styles.paddingBottom) || 0);
      const availW = el.clientWidth - padX;
      const availH = el.clientHeight - padY;
      if (availW <= 0 || availH <= 0) return;
      setScale(Math.max(0.25, Math.min(availW / W, availH / H)));
    };
    measure();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", measure);
      return () => window.removeEventListener("resize", measure);
    }
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const { primaryStatus, timerLabel, urgent } = getRoomScreenStatus(view, serverNow, seconds, paused);

  return (
    <aside
      aria-label="Shared room screen"
      className="hidden lg:sticky lg:top-0 lg:flex lg:h-dvh lg:min-w-0 lg:flex-col lg:bg-bg-2/40"
    >
      <div className="flex h-[65px] shrink-0 items-center justify-between gap-3 border-b border-white/10 bg-bg/95 px-5 backdrop-blur">
        <div className="min-w-0">
          <div className="truncate font-display text-base font-extrabold">📺 Shared screen</div>
          <div className="flex items-center gap-2 truncate text-xs text-muted">
            <span className="truncate">{primaryStatus}</span>
            {timerLabel && (
              <>
                <span aria-hidden>·</span>
                <span className={`shrink-0 tabular-nums ${urgent ? "font-bold text-accent" : ""}`}>{timerLabel}</span>
              </>
            )}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {view.spectatorToken && (
            <button
              type="button"
              className="btn btn-ghost min-h-9 shrink-0 px-3 py-1 text-xs"
              onClick={() => void shareBigScreen()}
            >
              {bigScreenCopied ? "✓ Link copied" : "📺 Open on another device"}
            </button>
          )}
          <button
            type="button"
            className="btn btn-ghost min-h-9 shrink-0 px-3 py-1 text-xs"
            aria-label="Hide split screen"
            onClick={onHide}
          >
            ✕ Hide
          </button>
        </div>
      </div>
      {bigScreenError && (
        <p role="alert" className="border-b border-white/10 bg-bg/95 px-5 py-2 text-xs font-semibold break-all text-accent">
          {bigScreenError}
        </p>
      )}
      <div
        ref={stageRef}
        className="flex min-h-0 flex-1 items-center justify-center overflow-hidden p-4 xl:p-6"
      >
        <div
          className="relative shrink-0 overflow-hidden rounded-2xl border border-line bg-bg shadow-2xl"
          style={{ width: Math.round(W * scale), height: Math.round(H * scale) }}
        >
          <iframe
            ref={iframe}
            src={`/tv/${code}?screen`}
            title="Shared room screen"
            className="block border-0 bg-bg"
            style={{
              width: W,
              height: H,
              transform: `scale(${scale})`,
              transformOrigin: "top left",
            }}
          />
        </div>
      </div>
    </aside>
  );
}
