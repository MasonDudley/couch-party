"use client";

// Shared TV stage shell used by /tv/[code] (standalone Display, SpectatorDisplay,
// and ?screen mirror) and directly by RoomScreen / SplitRoomScreen on /play/[code]
// without spawning a duplicate iframe app load.

import type { ReactNode } from "react";
import { GAME_INFO } from "@/games/catalog";
import { SCREENS } from "@/games/screens";
import type { HubView } from "@/lib/hub/view";
import { Avatar } from "@/components/ui";

function Check() {
  return (
    <span className="anim-pop flex h-7 w-7 items-center justify-center rounded-full bg-good text-sm font-black text-black" aria-label="done">
      ✓
    </span>
  );
}

export function PlayerStrip({ view }: { view: HubView }) {
  const meta = view.game!.view.meta;
  const done = new Set(meta.doneIds ?? []);
  const compact = view.players.length > 8;
  return (
    <footer className="flex flex-wrap items-center justify-center gap-x-3 gap-y-2 overflow-x-auto border-t border-white/10 bg-black/20 px-4 py-3">
      {view.players.map((p) => {
        const isDone = done.has(p.id);
        return (
          <div key={p.id} className="flex w-20 min-w-0 shrink-0 flex-col items-center gap-1" title={p.name}>
            <Avatar
              key={isDone ? "done" : "waiting"}
              player={p}
              size={compact ? 44 : 52}
              dim={!p.connected}
              badge={isDone ? <Check /> : null}
              className={isDone ? "anim-bump" : ""}
            />
            <span className="max-w-full truncate text-sm font-semibold">
              {p.isHost && "👑 "}
              {p.name}
            </span>
            {meta.scores && <span className="text-xs text-muted tabular-nums">{meta.scores[p.id] ?? 0} pts</span>}
          </div>
        );
      })}
    </footer>
  );
}

/** Everything below the header: the running game's TV screen, or the lobby. */
export function TvScreen({
  view,
  seconds,
  paused,
  timed,
  audio = false,
  embedded = false,
  header,
  lobby,
}: {
  view: HubView;
  seconds: number;
  paused: boolean;
  timed: boolean;
  audio?: boolean;
  embedded?: boolean;
  header: ReactNode;
  lobby: ReactNode;
}) {
  const meta = view.game?.view.meta;
  const screens = view.game ? SCREENS[view.game.id] : null;
  const urgent = Boolean(meta?.timerTotal) && !paused && timed && seconds > 0 && seconds <= 10;
  const accent = meta?.accent ?? GAME_INFO[view.game?.id ?? view.selectedGame].accent;
  // Re-key on each stage so new screens play their entrance.
  const stageKey = view.game
    ? `${view.game.id}:${view.gameNumber}:${meta?.sceneKey ?? meta?.stageKey}`
    : `lobby:${view.selectedGame}`;

  const body = (
    <>
      {header}
      <section key={stageKey} className="tv-body anim-phase flex min-h-0 flex-1 flex-col px-10 pb-6">
        {view.game && screens ? (
          <screens.Tv hub={view} game={view.game.view as never} seconds={seconds} paused={paused} audio={audio} />
        ) : (
          lobby
        )}
      </section>
      {meta?.hostCue && meta.pausedMs == null && (
        <div
          className={`pointer-events-none ${embedded ? "absolute" : "fixed"} inset-x-0 bottom-28 z-20 flex justify-center`}
        >
          <p
            key={meta.hostCue}
            className="anim-rise flex items-center gap-3 rounded-full border border-line bg-panel/95 px-6 py-3 text-2xl font-bold shadow-2xl"
          >
            <span aria-hidden>👑</span>
            <span className="waiting-dots">
              Waiting for {view.players.find((p) => p.isHost)?.name ?? "the host"} to {meta.hostCue}
            </span>
          </p>
        </div>
      )}
      {view.game && meta && (meta.doneIds || meta.scores) && !meta.hideStrip && !view.game.finished && (
        <PlayerStrip view={view} />
      )}
      {urgent && <div className="urgent-edge" aria-hidden />}
    </>
  );

  if (embedded) {
    return (
      <div
        data-room-screen-stage
        className="stage embedded-tv relative flex h-full w-full flex-col overflow-hidden"
        style={{ ["--deck-accent" as string]: accent }}
      >
        {body}
      </div>
    );
  }

  return (
    <main
      className="stage stage-blobs flex h-dvh flex-col overflow-hidden"
      style={{ ["--deck-accent" as string]: accent }}
    >
      {body}
    </main>
  );
}

export function MirrorLobby({ view }: { view: HubView }) {
  const info = GAME_INFO[view.selectedGame];
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-8 text-center">
      <div className="text-9xl">{info.emoji}</div>
      <div className="font-display text-7xl font-extrabold" style={{ color: info.accent }}>
        {info.name}
      </div>
      <div className="text-3xl text-muted">{info.tagline}</div>
    </div>
  );
}

/**
 * Mirrored room screen: the TV layout without sound, room controls, or QR lobby.
 * Always passes audio={false} so embedded mirrors never duplicate sports SFX.
 */
export function MirrorTvScreen({
  view,
  seconds,
  paused,
  timed,
  embedded = false,
}: {
  view: HubView;
  seconds: number;
  paused: boolean;
  timed: boolean;
  embedded?: boolean;
}) {
  const info = view.game ? GAME_INFO[view.game.id] : GAME_INFO[view.selectedGame];
  const badge = view.game?.view.meta.mood === "recap" ? "Final scores" : view.game?.view.meta.badge;
  return (
    <TvScreen
      view={view}
      seconds={seconds}
      paused={paused}
      timed={timed}
      audio={false}
      embedded={embedded}
      lobby={<MirrorLobby view={view} />}
      header={
        <header className="tv-header flex items-center gap-5 px-10 py-5">
          <span className="shrink-0 whitespace-nowrap rounded-full bg-white/10 px-4 py-2 text-xl font-bold">
            {info.emoji} {info.name}
          </span>
          <div className="ml-auto flex shrink-0 items-center gap-4">
            {badge && <span className="rounded-full bg-white/10 px-4 py-2 text-xl font-bold">{badge}</span>}
            <span className="rounded-xl bg-white px-4 py-2 font-display text-3xl font-extrabold tracking-[0.2em] text-bg">
              {view.code}
            </span>
          </div>
        </header>
      }
    />
  );
}
