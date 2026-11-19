"use client";

// Each player's phone. A shell (join, top bar, Host menu, game picker) around
// whichever game is running.

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { GAMES, GAME_INFO } from "@/games/catalog";
import { SCREENS } from "@/games/screens";
import type { GameId } from "@/lib/hub/types";
import type { HubView } from "@/lib/hub/view";
import { quickJoin } from "@/lib/client/quickJoin";
import { useCountdown, useRoom } from "@/lib/client/useRoom";
import { seats, useStored, type Seat } from "@/lib/client/storage";
import { audioModeIcon, audioModeLabel, roomAudioMode, usePhoneAudioState, type DeviceAudioMode } from "@/lib/client/phoneAudio";
import { useSoundCues } from "@/lib/client/useSoundCues";
import { AnimatedNumber, Avatar } from "@/components/ui";
import { Status, tv } from "@/components/game";
import { JoinForm } from "./JoinForm";
import { RoomScreen, SplitRoomScreen } from "./RoomScreen";
import { HostMenu, hostNeedsAttention } from "./HostMenu";
import { ProfileSheet } from "./ProfileSheet";
import { Invite } from "./InviteCard";
import { PhoneSoundSheet } from "./PhoneSound";

type Send = (a: unknown) => Promise<boolean>;

const DESKTOP_SPLIT_QUERY = "(min-width: 64rem)";

function subscribeDesktop(onChange: () => void) {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return () => {};
  const mql = window.matchMedia(DESKTOP_SPLIT_QUERY);
  if (typeof mql.addEventListener === "function") {
    mql.addEventListener("change", onChange);
    return () => mql.removeEventListener("change", onChange);
  }
  mql.addListener(onChange);
  return () => mql.removeListener(onChange);
}

function getDesktopSnapshot() {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia(DESKTOP_SPLIT_QUERY).matches;
}

function useIsDesktop() {
  return useSyncExternalStore(subscribeDesktop, getDesktopSnapshot, () => false);
}

export default function PlayPage() {
  const params = useParams<{ code: string }>();
  const code = params.code.toUpperCase();
  const seat = useStored(() => seats.get(code));
  const [notice, setNotice] = useState<string | undefined>();
  const [removedCode, setRemovedCode] = useState<string | null>(null);

  if (removedCode === code) {
    return <RemovedScreen code={code} />;
  }
  if (seat === undefined) return <main className="min-h-dvh bg-bg" />;
  if (seat === null) {
    return (
      <main className="min-h-dvh bg-bg">
        <JoinForm code={code} notice={notice} onRemoved={() => setRemovedCode(code)} />
      </main>
    );
  }
  return (
    <Controller
      code={code}
      seat={seat}
      onLostSeat={(msg) => {
        setNotice(msg);
        seats.clear(code);
      }}
      onLeft={() => {
        setNotice("You left the room.");
        seats.clear(code);
      }}
    />
  );
}

function Controller({
  code,
  seat,
  onLostSeat,
  onLeft,
}: {
  code: string;
  seat: Seat;
  onLostSeat: (msg: string) => void;
  onLeft: () => void;
}) {
  const router = useRouter();
  const room = useRoom(code, seat.token);
  const { view, error, actionError, clearActionError, offline, send, serverNow } = room;
  const countdown = useCountdown(view, serverNow);
  const phoneAudio = usePhoneAudioState(code, view);
  useSoundCues(view, countdown?.seconds ?? null, {
    sfx: phoneAudio.cuesSfx,
    music: phoneAudio.music,
  });
  const leavingRef = useRef(false);
  const leftRef = useRef(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const closeMenu = useCallback(() => setMenuOpen(false), []);
  const [profileOpen, setProfileOpen] = useState(false);
  const closeProfile = useCallback(() => setProfileOpen(false), []);
  const [soundOpen, setSoundOpen] = useState(false);
  const closeSound = useCallback(() => setSoundOpen(false), []);
  const isDesktop = useIsDesktop();
  const [splitOverride, setSplitOverride] = useState<{ code: string; open: boolean } | null>(null);
  const [lastFinished, setLastFinished] = useState<{ code: string; gameId: GameId } | null>(null);
  const finishedGame = view?.game?.finished ? view.game.id : null;
  if (finishedGame && (lastFinished?.code !== code || lastFinished.gameId !== finishedGame)) {
    setLastFinished({ code, gameId: finishedGame });
  }
  // Notice when automatic host succession (or handoff) promotes this player to host.
  const [hostTrack, setHostTrack] = useState<{ code: string; isHost: boolean | null; promoted: boolean }>({
    code,
    isHost: null,
    promoted: false,
  });
  const currentIsHost = view?.me ? view.me.isHost : null;
  if (hostTrack.code !== code) {
    setHostTrack({ code, isHost: currentIsHost, promoted: false });
  } else if (currentIsHost !== null && hostTrack.isHost !== currentIsHost) {
    setHostTrack({
      code,
      isHost: currentIsHost,
      promoted: hostTrack.isHost === false && currentIsHost === true,
    });
  }
  const gameNumber = view?.gameNumber;
  const sendGame = useCallback((action: unknown) => send({ type: "game", gameNumber, action }), [send, gameNumber]);
  const finishLeave = useCallback(() => {
    if (leftRef.current) return;
    leftRef.current = true;
    setProfileOpen(false);
    setMenuOpen(false);
    onLeft();
    router.push("/join");
  }, [onLeft, router]);
  const leaveRoom = useCallback(async () => {
    if (leavingRef.current) return false;
    leavingRef.current = true;
    const ok = await send({ type: "leave" });
    if (ok || leftRef.current) {
      finishLeave();
      return true;
    }
    leavingRef.current = false;
    return false;
  }, [send, finishLeave]);

  useEffect(() => {
    if (error?.status !== 401 || leftRef.current) return;
    if (leavingRef.current) {
      finishLeave();
      return;
    }
    onLostSeat("Your old seat wasn't found, so join again with your name.");
  }, [error, finishLeave, onLostSeat]);

  useEffect(() => {
    if (!actionError) return;
    const t = setTimeout(clearActionError, 4000);
    return () => clearTimeout(t);
  }, [actionError, clearActionError]);

  // Keep the phone awake during play where supported.
  useEffect(() => {
    let alive = true;
    let lock: WakeLockSentinel | null = null;
    const req = () => {
      if (document.visibilityState !== "visible") return;
      navigator.wakeLock
        ?.request("screen")
        .then((l) => {
          if (!alive) void l.release();
          else lock = l;
        })
        .catch(() => {});
    };
    req();
    document.addEventListener("visibilitychange", req);
    return () => {
      alive = false;
      document.removeEventListener("visibilitychange", req);
      void lock?.release();
    };
  }, []);

  if (error?.code === "removed") {
    return <RemovedScreen code={code} />;
  }
  if (error?.status === 404) {
    return (
      <Shell>
        <div className="flex flex-1 flex-col items-center justify-center gap-4 text-center">
          <div className="text-6xl">🚪</div>
          <h1 className="font-display text-3xl font-bold">Room {code} isn&apos;t open</h1>
          <p className="text-muted">Double-check the code with the host. Rooms close after a few idle hours.</p>
          <Link className="btn btn-primary" href="/join">
            Enter a different code
          </Link>
        </div>
      </Shell>
    );
  }
  if (!view || !view.me) {
    return (
      <Shell>
        <div className="flex flex-1 items-center justify-center text-muted">{error ? error.message : "Connecting…"}</div>
      </Shell>
    );
  }

  if (view.movedTo) return <MovedScreen from={code} to={view.movedTo} />;

  const screens = view.game ? SCREENS[view.game.id] : null;
  const meta = view.game?.view.meta;
  const hostName = view.players.find((p) => p.isHost)?.name ?? "the host";
  const hostCue = !view.me.isHost && meta?.hostCue && meta.pausedMs == null ? meta.hostCue : null;
  const stageKey = view.game ? `${view.game.id}:${view.gameNumber}:${view.game.view.meta.sceneKey ?? view.game.view.meta.stageKey}` : "lobby";
  const feedbackGameId = view.game?.id ?? (lastFinished?.code === code ? lastFinished.gameId : null);
  const nextHostName =
    (view.players.find((p) => !p.isHost && p.connected) ?? view.players.find((p) => !p.isHost))?.name ?? null;
  const splitOpen = isDesktop && (splitOverride?.code === code ? splitOverride.open : view.noTv);
  const toggleSplit = () => setSplitOverride({ code, open: !splitOpen });

  return (
    <Shell wide={splitOpen}>
      <div
        data-pane="controller"
        className={splitOpen ? "flex min-h-dvh min-w-0 flex-col lg:border-r lg:border-white/10" : "flex min-h-dvh flex-1 flex-col"}
      >
        <TopBar
          view={view}
          audioMode={phoneAudio.mode}
          audioBlocked={phoneAudio.blocked}
          splitOpen={splitOpen}
          onToggleSplit={toggleSplit}
          onSound={() => setSoundOpen(true)}
          onMenu={() => setMenuOpen(true)}
          onProfile={() => setProfileOpen(true)}
        />
        {offline && (
          <div role="status" className="mx-4 rounded-xl bg-accent px-4 py-2 text-center font-bold text-black">
            Reconnecting… your seat is saved.
          </div>
        )}
        {hostTrack.promoted && view.me.isHost && (
          <div
            role="status"
            className="anim-rise mx-4 mt-3 flex items-center justify-between gap-3 rounded-2xl border border-accent/50 bg-accent/15 px-4 py-3 text-sm font-semibold text-ink"
          >
            <span>
              👑 You&apos;re now the host.{view.game ? " You control the game pace and ⚙️ menu." : " Pick a game to start."}
            </span>
            <button
              type="button"
              className="btn btn-ghost min-h-9 shrink-0 px-3 py-1 text-xs"
              aria-label="Dismiss host promotion notice"
              onClick={() => setHostTrack((prev) => (prev.promoted ? { ...prev, promoted: false } : prev))}
            >
              Got it
            </button>
          </div>
        )}
        <div className="flex flex-1 flex-col gap-6 px-4 pt-4 pb-8">
          {view.game && (
            <div className={splitOpen ? "lg:hidden" : undefined}>
              <RoomScreen
                code={code}
                view={view}
                serverNow={serverNow}
                seconds={countdown?.seconds ?? null}
                paused={countdown?.paused ?? false}
              />
            </div>
          )}
          {!view.game && <Invite code={code} compact={!view.noTv} spectatorToken={view.spectatorToken} />}
          {hostCue && (
            <div
              role="status"
              className="anim-rise flex items-center justify-center gap-2 rounded-2xl border border-line bg-panel px-4 py-2.5 text-center text-sm font-semibold shadow-sm"
            >
              <span aria-hidden>👑</span>
              <span className="waiting-dots">
                Waiting for {hostName} to {hostCue}
              </span>
            </div>
          )}
          <div key={stageKey} className="anim-phase flex flex-col gap-6">
            {view.game && screens ? (
              <screens.Phone
                hub={view}
                game={view.game.view as never}
                sendGame={sendGame}
                seconds={countdown?.seconds ?? null}
                token={seat.token}
                audio={phoneAudio.sportsAudio}
              />
            ) : (
              <Lobby view={view} send={send} />
            )}
          </div>
          {view.game?.finished && view.me.isHost && <AfterGame view={view} send={send} />}
        </div>
      </div>
      {splitOpen && (
        <SplitRoomScreen
          code={code}
          view={view}
          serverNow={serverNow}
          seconds={countdown?.seconds ?? null}
          paused={countdown?.paused ?? false}
          onHide={() => setSplitOverride({ code, open: false })}
        />
      )}
      {soundOpen && (
        <PhoneSoundSheet code={code} noTv={view.noTv} blocked={phoneAudio.blocked} onClose={closeSound} />
      )}
      {profileOpen && (
        <ProfileSheet
          me={view.me}
          send={send}
          onClose={closeProfile}
          onLeave={leaveRoom}
          nextHostName={nextHostName}
          code={code}
          token={seat.token}
          gameId={feedbackGameId}
          noTv={view.noTv}
          audioBlocked={phoneAudio.blocked}
        />
      )}
      {menuOpen && (
        <HostMenu
          view={view}
          send={send}
          sendGame={sendGame}
          token={seat.token}
          feedbackGameId={feedbackGameId}
          audioBlocked={phoneAudio.blocked}
          onLeave={leaveRoom}
          nextHostName={nextHostName}
          onClose={closeMenu}
        />
      )}
      {actionError && (
        // A small toast pinned to the top that taps pass straight through, so it
        // can never cover or block a game's buttons (e.g. Word Rush's Submit).
        <div
          role="alert"
          className="action-toast pointer-events-none fixed inset-x-0 z-[70] mx-auto w-fit max-w-[calc(100%-2rem)] rounded-2xl bg-white px-4 py-2 text-center text-sm font-semibold text-bg shadow-2xl"
        >
          {actionError}
        </div>
      )}
    </Shell>
  );
}

// ---------------------------------------------------------------------------
// Lobby: the host picks a game and sets it up; everyone else waits.

function Lobby({ view, send }: { view: HubView; send: Send }) {
  const me = view.me!;
  const info = GAME_INFO[view.selectedGame];
  if (!me.isHost) {
    const host = view.players.find((p) => p.isHost);
    return (
      <Status emoji={me.avatar} title="You're in!" body={`${host?.name ?? "The host"} is picking a game. Watch ${tv(view.noTv)}.`} waiting>
        <div className="panel flex items-center gap-4 p-4 text-left" style={{ borderColor: info.accent }}>
          <span className="text-4xl">{info.emoji}</span>
          <div>
            <div className="text-xs font-semibold uppercase tracking-wider text-muted">Up next</div>
            <div className="font-display text-xl font-bold">{info.name}</div>
            <div className="text-sm text-muted">{info.tagline}</div>
          </div>
        </div>
        <PlayerList view={view} />
      </Status>
    );
  }
  return <HostLobby view={view} send={send} />;
}

function HostLobby({ view, send }: { view: HubView; send: Send }) {
  const [filter, setFilter] = useState("⭐ Top picks");
  const groups: Record<string, string[]> = {
    // A short list of crowd-pleasers so a host isn't scrolling through 20 cards.
    "⭐ Top picks": ["sway", "trivia", "bluff", "thinkalike", "doodle", "mafia", "minigolf", "wordrush"],
    Party: ["sway", "thinkalike", "twotruths", "bluff", "mafia", "doodle"],
    Quiz: ["trivia", "closecall", "riskit"],
    Words: ["wordrush", "tiletangle", "categorysprint", "oneletter"],
    Puzzles: ["codebreak", "quicksort", "memorydash"],
    Speed: ["taptarget", "patternpanic"],
    Sports: ["minigolf", "pool"],
  };
  // Picking a game brings its rules and settings into view; the grid is long.
  const details = useRef<HTMLElement>(null);
  const firstSelection = useRef<string>(view.selectedGame);
  useEffect(() => {
    if (view.selectedGame === firstSelection.current) return;
    firstSelection.current = "";
    details.current?.scrollIntoView({
      behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
      block: "start",
    });
  }, [view.selectedGame]);
  const selected = view.selectedGame;
  const info = GAME_INFO[selected];
  const screens = SCREENS[selected];
  const enough = view.players.length >= info.minPlayers;
  const blockReason = enough ? (screens?.startBlockReason?.(view, view.settings as never) ?? null) : null;
  const canStart = enough && !blockReason;
  const categoryGames = filter === "All" ? GAMES : GAMES.filter((g) => groups[filter].includes(g.id));
  const pinnedSelected =
    filter !== "All" && !groups[filter].includes(selected) ? (GAMES.find((g) => g.id === selected) ?? null) : null;
  return (
    <>
      <div className="flex flex-col gap-1">
        <h1 className="font-display text-3xl font-extrabold">👑 Pick a game</h1>
        <p className="text-muted">
          {view.noTv
            ? view.hasHouseDeck
              ? "You're the host. Players, device sound, and the house deck are in ⚙️."
              : "You're the host. Players, device sound, and room options are in ⚙️."
            : "You're the host. Players, TV sound, and the house deck are in ⚙️."}
        </p>
      </div>
      <section className="panel flex flex-col gap-2.5 p-3.5" aria-label="Players in room">
        <div className="flex items-center justify-between gap-2 text-xs font-semibold uppercase tracking-wider text-muted">
          <span>
            👥 {view.players.length} {view.players.length === 1 ? "player" : "players"} in room
          </span>
          {!enough && (
            <span>
              Need {info.minPlayers - view.players.length} more for {info.name}
            </span>
          )}
        </div>
        <PlayerList view={view} left />
      </section>
      <div className="flex flex-wrap gap-2" aria-label="Game categories">
        {[Object.keys(groups)[0], "All", ...Object.keys(groups).slice(1)].map(category => <button key={category} className={`chip ${filter === category ? "border-accent text-accent" : ""}`} aria-pressed={filter === category} onClick={() => setFilter(category)}>{category}{category === "All" ? ` · ${GAMES.length}` : ""}</button>)}
      </div>
      <div className="flex flex-col gap-3" role="radiogroup" aria-label="Games">
        {pinnedSelected && (
          <button
            key={pinnedSelected.id}
            role="radio"
            aria-checked={true}
            disabled={!pinnedSelected.ready}
            onClick={() => pinnedSelected.ready && send({ type: "selectGame", game: pinnedSelected.id })}
            className={`anim-bump relative flex w-full items-center gap-3 rounded-2xl border-2 p-3 text-left transition-transform active:scale-[0.98] ${pinnedSelected.ready ? "" : "opacity-45"}`}
            style={{ borderColor: pinnedSelected.accent, background: `${pinnedSelected.accent}22` }}
          >
            <span className="shrink-0 text-3xl" aria-hidden>
              {pinnedSelected.emoji}
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-2">
                <span className="font-display font-bold leading-tight">{pinnedSelected.name}</span>
                <span className="rounded-full bg-white/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-ink">
                  Selected
                </span>
              </span>
              <span className="mt-0.5 block text-xs text-muted">
                {pinnedSelected.ready
                  ? `${pinnedSelected.minPlayers}–${pinnedSelected.maxPlayers} players · ${pinnedSelected.minutes} min`
                  : "Coming soon"}
              </span>
              {pinnedSelected.voiceRecommended && (
                <span className="mt-1 inline-flex items-center gap-1 rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-semibold leading-snug text-ink/90">
                  🗣️ Best in person or on voice call
                </span>
              )}
            </span>
          </button>
        )}
        <div className="grid grid-cols-2 gap-3">
          {categoryGames.map((g, i) => {
            const on = g.id === selected;
            const spanFull = categoryGames.length % 2 === 1 && i === categoryGames.length - 1;
            return (
              <button
                key={g.id}
                role="radio"
                aria-checked={on}
                disabled={!g.ready}
                onClick={() => g.ready && send({ type: "selectGame", game: g.id })}
                className={`relative flex flex-col items-start gap-1 rounded-2xl border-2 p-3 text-left transition-transform active:scale-[0.97] ${on ? "anim-bump" : ""} ${spanFull ? "col-span-2" : ""} ${g.ready ? "" : "opacity-45"}`}
                style={{ borderColor: on ? g.accent : "var(--line)", background: on ? `${g.accent}22` : "var(--panel)" }}
              >
                <span className="text-3xl" aria-hidden>
                  {g.emoji}
                </span>
                <span className="font-display font-bold leading-tight">{g.name}</span>
                <span className="text-xs text-muted">{g.ready ? `${g.minPlayers}–${g.maxPlayers} players · ${g.minutes} min` : "Coming soon"}</span>
                {g.voiceRecommended && (
                  <span className="mt-1 inline-flex items-center gap-1 rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-semibold leading-snug text-ink/90">
                    🗣️ Best in person or on voice call
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      <section ref={details} key={selected} className="anim-rise panel flex scroll-mt-24 flex-col gap-3 p-4" style={{ borderColor: info.accent }}>
        <div className="flex items-center gap-3">
          <span className="text-4xl">{info.emoji}</span>
          <div>
            <h2 className="font-display text-2xl font-extrabold">{info.name}</h2>
            <p className="text-sm text-muted">{info.tagline}</p>
          </div>
        </div>
        {info.voiceRecommended && (
          <span className="inline-flex w-fit items-center gap-1.5 rounded-full border border-white/15 bg-white/5 px-3 py-1 text-xs font-semibold text-ink">
            🗣️ Best in person or on voice call
          </span>
        )}
        <ol className="list-inside list-decimal space-y-1 text-sm text-muted">
          {info.howTo.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
      </section>

      {screens?.Settings && <screens.Settings key={`settings-${selected}`} hub={view} settings={view.settings} sendHub={send} />}

      <div className="h-24 lg:h-2" aria-hidden />
      <div className="safe-bottom fixed inset-x-0 bottom-0 z-30 mx-auto max-w-lg border-t border-line bg-bg/95 pt-3 pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] backdrop-blur lg:sticky lg:inset-x-auto lg:-mx-4 lg:-mb-8 lg:max-w-none lg:px-4">
      <button className="btn btn-primary w-full min-h-16 text-xl shadow-2xl" disabled={!canStart} onClick={() => send({ type: "startGame" })}>
        {!enough
          ? `Need ${info.minPlayers - view.players.length} more player${info.minPlayers - view.players.length === 1 ? "" : "s"}`
          : (blockReason ?? `Start ${info.name}`)}
      </button>
      </div>
    </>
  );
}

/** After a game ends: run it back, or go pick another. */
function AfterGame({ view, send }: { view: HubView; send: Send }) {
  const info = GAME_INFO[view.game!.id];
  return (
    <section className="panel flex flex-col gap-2 p-4" aria-label="What's next">
      <button className="btn btn-primary min-h-16 text-lg" onClick={() => send({ type: "startGame" })}>
        🔁 Play {info.name} again
      </button>
      <button className="btn min-h-14" onClick={() => send({ type: "backToLobby" })}>
        🎮 Pick another game
      </button>
    </section>
  );
}

function PlayerList({ view, left = false }: { view: HubView; left?: boolean }) {
  return (
    <div className={`flex flex-wrap gap-3 ${left ? "justify-start" : "justify-center"}`}>
      {view.players.map((p) => (
        <div key={p.id} className="anim-pop flex items-center gap-2 rounded-full bg-white/5 py-1 pr-3 pl-1">
          <Avatar player={p} size={32} dim={!p.connected} />
          <span className="text-sm font-semibold">
            {p.isHost && "👑 "}
            {p.name}
            {p.trophies > 0 && ` ${"🏆".repeat(Math.min(p.trophies, 3))}`}
          </span>
        </div>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------

/** The TV or host started a fresh room: one tap to follow. */
function MovedScreen({ from, to }: { from: string; to: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    const currentMode = roomAudioMode.get(from);
    if (currentMode) roomAudioMode.set(to, currentMode);
    await quickJoin(to); // falls back to the join form if there's no saved name
    router.push(`/play/${to}`);
  };
  return (
    <Shell>
      <Status emoji="🆕" title="A fresh room is ready" body={`The party moved to room ${to}. Scores start over.`}>
        <button className="btn btn-primary min-h-16 text-xl" onClick={go} disabled={busy}>
          {busy ? "Joining…" : `Join room ${to}`}
        </button>
      </Status>
    </Shell>
  );
}

function RemovedScreen({ code }: { code: string }) {
  return (
    <Shell>
      <div className="flex flex-1 flex-col items-center justify-center gap-4 px-6 text-center">
        <div className="text-6xl" aria-hidden>
          👋
        </div>
        <h1 className="font-display text-3xl font-bold">You were removed from this room</h1>
        <p className="text-muted">
          The host removed you from room {code}. You can&apos;t rejoin this room, but you can join another one anytime.
        </p>
        <Link className="btn btn-primary" href="/join">
          Join a different room
        </Link>
      </div>
    </Shell>
  );
}

function Shell({ children, wide = false }: { children: React.ReactNode; wide?: boolean }) {
  return (
    <main
      className={
        wide
          ? "mx-auto flex min-h-dvh w-full max-w-[1600px] flex-col bg-bg lg:grid lg:grid-cols-[minmax(380px,460px)_minmax(0,1fr)]"
          : "mx-auto flex min-h-dvh w-full max-w-lg flex-col bg-bg"
      }
    >
      {children}
    </main>
  );
}

function TopBar({
  view,
  audioMode,
  audioBlocked,
  splitOpen,
  onToggleSplit,
  onSound,
  onMenu,
  onProfile,
}: {
  view: HubView;
  audioMode: DeviceAudioMode;
  audioBlocked: boolean;
  splitOpen: boolean;
  onToggleSplit: () => void;
  onSound: () => void;
  onMenu: () => void;
  onProfile: () => void;
}) {
  const me = view.me!;
  const meta = view.game?.view.meta;
  const score = (meta?.displayScores ?? meta?.scores)?.[me.id];
  const unit = meta?.scoreUnit ?? "pts";
  return (
    <header className="sticky top-0 z-40 flex items-center gap-2.5 border-b border-white/10 bg-bg/95 pt-[calc(0.75rem+env(safe-area-inset-top))] pb-3 pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] backdrop-blur">
      <button className="shrink-0 rounded-full" aria-label="Change your name or icon" onClick={onProfile}>
        <Avatar player={me} size={40} />
      </button>
      <div className="min-w-0 flex-1">
        <button className="block max-w-full truncate text-left font-bold" onClick={onProfile}>
          {me.name} <span className="text-xs font-normal text-muted">✏️</span>
        </button>
        <div className="truncate text-sm text-muted">
          {me.isHost ? "👑 Host" : view.game ? GAME_INFO[view.game.id].name : "Lobby"}
          {score !== undefined && (
            <>
              {" · "}
              <span key={score} className="anim-bump inline-block font-semibold text-ink">
                <AnimatedNumber value={score} />
              </span>{" "}
              {score === 1 ? unit.replace(/s$/, "") : unit}
            </>
          )}
          {me.trophies > 0 && ` · 🏆 ${me.trophies}`}
        </div>
      </div>
      {view.game?.view.meta.badge && view.game.view.meta.mood !== "recap" && (
        <span className="hidden max-w-28 shrink-0 truncate text-sm text-muted min-[380px]:inline">
          {view.game.view.meta.badge}
        </span>
      )}
      <span className="rounded-lg bg-white/10 px-2 py-1 font-display font-bold tracking-widest">{view.code}</span>
      <button
        type="button"
        className="btn btn-ghost hidden min-h-11 px-2.5 py-1 lg:inline-flex"
        aria-label={splitOpen ? "Hide split screen" : "Show split screen"}
        aria-pressed={splitOpen}
        title={splitOpen ? "Hide split screen" : "Show split screen"}
        onClick={onToggleSplit}
      >
        🖥️
      </button>
      {view.noTv && (
        <button
          type="button"
          className="btn relative min-h-11 px-2.5 py-1"
          aria-label={`Sound on this device: ${audioModeLabel(audioMode)}`}
          title={`Sound on this device: ${audioModeLabel(audioMode)}`}
          onClick={onSound}
        >
          {audioModeIcon(audioMode)}
          {audioBlocked && audioMode !== "off" && (
            <span className="anim-pop absolute -top-1 -right-1 h-3.5 w-3.5 rounded-full border-2 border-bg bg-accent" aria-label="tap to enable sound" />
          )}
        </button>
      )}
      {me.isHost && (
        <button className="btn relative min-h-11 px-3 py-1" aria-label="Host menu" onClick={onMenu}>
          ⚙️
          {hostNeedsAttention(view) && (
            <span className="anim-pop absolute -top-1 -right-1 h-3.5 w-3.5 rounded-full border-2 border-bg bg-accent" aria-label="needs attention" />
          )}
        </button>
      )}
    </header>
  );
}
