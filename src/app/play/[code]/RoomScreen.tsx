"use client";

// Compact 1-line live room status bar with an opt-in, unrotated, scrollable
// room-screen modal, plus a desktop lg: split-screen pane. Both render the
// shared MirrorTvScreen directly inside a CSS-contained 1024×640 stage with
// audio={false}, avoiding a duplicate iframe Next.js app load while keeping TV
// overlays and audio strictly isolated from the phone controller.

import { useEffect, useRef, useState } from "react";
import type { HubView } from "@/lib/hub/view";
import { MirrorTvScreen } from "@/components/TvScreen";
import { shareOrCopy } from "@/lib/client/share";
import { spectatorUrl } from "@/lib/client/spectator";

const W = 1024;
const H = 640;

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
  return { primaryStatus, timerLabel, urgent, isPaused, shownSeconds };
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

  const { primaryStatus, timerLabel, urgent, isPaused, shownSeconds } = getRoomScreenStatus(
    view,
    serverNow,
    seconds,
    paused,
  );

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
            <div
              className="mx-auto shrink-0 overflow-hidden rounded-2xl border border-line bg-bg shadow-2xl"
              style={{ width: W, height: H }}
            >
              <MirrorTvScreen
                view={view}
                seconds={shownSeconds ?? 0}
                paused={isPaused}
                timed={shownSeconds !== null}
                embedded
              />
            </div>
          </div>
        </div>
      )}
    </>
  );
}

/**
 * Desktop lg: split-screen shared display pane for single-monitor laptop players.
 * Renders the shared MirrorTvScreen directly inside a scaled 1024×640 CSS-contained
 * stage with audio={false}, avoiding a duplicate iframe app load.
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

  const { primaryStatus, timerLabel, urgent, isPaused, shownSeconds } = getRoomScreenStatus(
    view,
    serverNow,
    seconds,
    paused,
  );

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
          <div
            data-room-screen-scale
            className="bg-bg"
            style={{
              width: W,
              height: H,
              transform: `scale(${scale})`,
              transformOrigin: "top left",
            }}
          >
            <MirrorTvScreen
              view={view}
              seconds={shownSeconds ?? 0}
              paused={isPaused}
              timed={shownSeconds !== null}
              embedded
            />
          </div>
        </div>
      </div>
    </aside>
  );
}
