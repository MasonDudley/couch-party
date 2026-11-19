"use client";

// The shared display. A hands-off shell: lobby with QR code and the game the
// host picked, then whichever game is running fills the middle of the screen.

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { APP_NAME, GAME_INFO } from "@/games/catalog";
import { SCREENS } from "@/games/screens";
import type { HubView } from "@/lib/hub/view";
import { useCountdown, useRoom } from "@/lib/client/useRoom";
import { displays, lastDisplay, seats, useStored } from "@/lib/client/storage";
import { deviceKind, forgetTv, isTvUserAgent, rememberTv } from "@/lib/client/device";
import { ROOM_SCREEN_READY, ROOM_SCREEN_VIEW } from "@/lib/client/roomScreen";
import { moveSpectatorTokenToHashUrl, readSpectatorTokenFromLocation } from "@/lib/client/spectator";
import { audioReady, onAudioStateChange, setSound, sfx, unlockAudio } from "@/lib/client/sound";
import { duck, resumeMusic, setMusicScene, setMood, setPaused, setUrgent } from "@/lib/client/music";
import { musicScene } from "@/lib/client/soundtracks";
import { Avatar, Logo, QR } from "@/components/ui";

function subscribeLocation(onChange: () => void) {
  window.addEventListener("hashchange", onChange);
  window.addEventListener("popstate", onChange);
  return () => {
    window.removeEventListener("hashchange", onChange);
    window.removeEventListener("popstate", onChange);
  };
}

function readLocationSpectatorSnapshot(): string {
  return JSON.stringify(readSpectatorTokenFromLocation(window.location));
}

function useLocationSpectator(): { present: boolean; token: string | null } | undefined {
  const raw = useSyncExternalStore(
    subscribeLocation,
    readLocationSpectatorSnapshot,
    () => undefined,
  );
  return useMemo(
    () => (raw === undefined ? undefined : (JSON.parse(raw) as { present: boolean; token: string | null })),
    [raw],
  );
}

export default function TvPage() {
  const params = useParams<{ code: string }>();
  const code = params.code.toUpperCase();
  // `?screen` mirrors the room on a phone (phones-only rooms), using that phone's seat.
  const mirror = useStored(() => new URLSearchParams(window.location.search).has("screen"));
  // `#v=<token>` (or `?v=<token>`) opens a read-only second-screen spectator view.
  const spectator = useLocationSpectator();
  const token = useStored(() => displays.get(code));
  const seat = useStored(() => seats.get(code));

  if (mirror === undefined || spectator === undefined || token === undefined || seat === undefined) {
    return <main className="stage min-h-dvh" />;
  }
  if (mirror) return <Mirror code={code} token={seat?.token ?? null} />;
  if (spectator.present) return <SpectatorDisplay code={code} token={spectator.token} />;
  if (token === null) {
    return deviceKind() === "tv" ? <Restart message={`This screen isn't hosting room ${code}.`} /> : <NotHosting code={code} />;
  }
  return <Display code={code} token={token} />;
}

/**
 * The room screen inside a phone's player page: the same TV layout, read with the
 * player's own seat, without sound, room controls or the QR lobby. Embedded in
 * the player page it takes the page's own snapshots (no second polling loop);
 * opened on its own, or if the page never answers, it polls like any screen.
 */
function Mirror({ code, token }: { code: string; token: string | null }) {
  const embedded = typeof window !== "undefined" && window.parent !== window;
  const [fed, setFed] = useState<{ view: HubView; offset: number } | null>(null);
  const [fallback, setFallback] = useState(!embedded);
  useEffect(() => {
    if (!embedded) return;
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== window.location.origin || e.source !== window.parent) return;
      const data = e.data as { type?: string; view?: HubView; offset?: number };
      if (data?.type === ROOM_SCREEN_VIEW && data.view) setFed({ view: data.view, offset: data.offset ?? 0 });
    };
    window.addEventListener("message", onMessage);
    window.parent.postMessage({ type: ROOM_SCREEN_READY }, window.location.origin);
    const t = setTimeout(() => setFallback(true), 4000);
    return () => {
      window.removeEventListener("message", onMessage);
      clearTimeout(t);
    };
  }, [embedded]);
  if (fed) return <MirrorScreen view={fed.view} serverNow={() => Date.now() + fed.offset} />;
  if (fallback && token) return <PollingMirror code={code} token={token} />;
  return <main className="stage min-h-dvh" />;
}

function PollingMirror({ code, token }: { code: string; token: string }) {
  const { view, serverNow } = useRoom(code, token);
  if (!view) return <main className="stage min-h-dvh" />;
  return <MirrorScreen view={view} serverNow={serverNow} />;
}

function MirrorScreen({ view, serverNow }: { view: HubView; serverNow: () => number }) {
  const countdown = useCountdown(view, serverNow);
  const info = view.game ? GAME_INFO[view.game.id] : GAME_INFO[view.selectedGame];
  const badge = view.game?.view.meta.mood === "recap" ? "Final scores" : view.game?.view.meta.badge;
  return (
    <Screen
      view={view}
      seconds={countdown?.seconds ?? 0}
      paused={countdown?.paused ?? false}
      timed={countdown !== null}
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

function MirrorLobby({ view }: { view: HubView }) {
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

/** Shown when visiting /tv/[code] without a display token: never remembers this device as a TV. */
function NotHosting({ code }: { code: string }) {
  const router = useRouter();
  return (
    <Centered>
      <Logo text={APP_NAME} className="anim-float text-7xl" />
      <h1 className="mt-8 font-display text-4xl font-bold md:text-5xl">This screen isn&apos;t hosting room {code}.</h1>
      <p className="mt-4 max-w-lg text-xl text-muted">
        Join room {code} from this device, open the big-screen link shared by someone in the room, or start a new TV screen here.
      </p>
      <div className="mt-8 flex w-full max-w-sm flex-col gap-3">
        <button
          type="button"
          className="btn btn-primary text-lg"
          onClick={() => {
            forgetTv();
            router.push(`/play/${code}`);
          }}
        >
          📱 Join room {code}
        </button>
        <button
          type="button"
          className="btn text-lg"
          onClick={() => {
            forgetTv();
            router.push("/join");
          }}
        >
          Join a game instead
        </button>
        <button
          type="button"
          className="btn btn-ghost text-sm text-muted"
          onClick={() => {
            void unlockAudio();
            rememberTv();
            router.replace("/tv");
          }}
        >
          📺 Host a new TV room here
        </button>
      </div>
    </Centered>
  );
}

/** Hands off to /tv, which resumes or creates a room by itself. */
function Restart({ message, forget = false }: { message: string; forget?: boolean }) {
  const router = useRouter();
  useEffect(() => {
    if (forget) lastDisplay.clear();
    const t = setTimeout(() => router.replace("/tv"), 2500);
    return () => clearTimeout(t);
  }, [router, forget]);
  return (
    <Centered>
      <Logo text={APP_NAME} className="anim-float text-7xl" />
      <h1 className="mt-8 font-display text-5xl font-bold">{message}</h1>
      <p className="mt-4 text-2xl text-muted">
        <span className="waiting-dots">Setting up a fresh room</span>
      </p>
      <div className="mt-6">
        <JoinInsteadButton />
      </div>
    </Centered>
  );
}

/** Escape hatch for laptops/desktops that clicked TV mode and want to join as a player again. */
function JoinInsteadButton() {
  const router = useRouter();
  return (
    <button
      type="button"
      className="btn btn-ghost min-h-0 px-3 py-2 text-sm text-muted"
      onClick={() => {
        forgetTv();
        router.push("/join");
      }}
    >
      📱 Join a game instead
    </button>
  );
}

function Centered({ children }: { children: React.ReactNode }) {
  return (
    <main className="stage stage-blobs flex min-h-dvh flex-col items-center justify-center p-10 text-center">{children}</main>
  );
}

/** Clean 404 for invalid spectator room codes or bad/expired spectator tokens. Never creates a new TV room. */
function SpectatorNotFound({ code }: { code: string }) {
  return (
    <Centered>
      <Logo text={APP_NAME} className="anim-float text-7xl" />
      <h1 className="mt-8 font-display text-4xl font-bold md:text-5xl">Room {code} not found</h1>
      <p className="mt-4 max-w-lg text-xl text-muted">
        This big-screen link is invalid or room {code} has closed. Ask someone in the room for a fresh link.
      </p>
      <div className="mt-8 flex w-full max-w-sm flex-col gap-3">
        <Link href="/join" className="btn btn-primary text-lg">
          📱 Join a game
        </Link>
        <Link href="/" className="btn btn-ghost text-sm text-muted">
          Back to home
        </Link>
      </div>
    </Centered>
  );
}

/** Shown when the room moved to a fresh code: spectators do not carry tokens across rooms. */
function SpectatorMoved({ to }: { to: string }) {
  return (
    <Centered>
      <Logo text={APP_NAME} className="anim-float text-7xl" />
      <h1 className="mt-8 font-display text-4xl font-bold md:text-5xl">The party moved to room {to}</h1>
      <p className="mt-4 max-w-lg text-xl text-muted">
        Ask someone in the room for the new big-screen link, or join room {to} from this device.
      </p>
      <div className="mt-8 flex w-full max-w-sm flex-col gap-3">
        <Link href={`/play/${to}`} className="btn btn-primary text-lg">
          📱 Join room {to}
        </Link>
        <Link href="/join" className="btn btn-ghost text-sm text-muted">
          Join a different room
        </Link>
      </div>
    </Centered>
  );
}

/**
 * Read-only second-screen spectator view, authenticated by a room-scoped spectator token.
 * Never calls rememberTv(), never touches lastDisplay/displays, never renders NewRoomButton,
 * and shows a clean 404 screen instead of <Restart />.
 */
function SpectatorDisplay({ code, token }: { code: string; token: string | null }) {
  const { view, error, offline, serverNow, joinOrigin } = useRoom(code, token, { spectate: true });
  const countdown = useCountdown(view, serverNow);
  useKeepAwake();

  // Move any `?v=` query token into `#v=` so later navigations don't leak it via Referer or server logs.
  useEffect(() => {
    const nextUrl = moveSpectatorTokenToHashUrl(window.location);
    if (nextUrl) {
      window.history.replaceState(window.history.state, "", nextUrl);
    }
  }, [code, token]);

  if (error?.status === 404 || error?.status === 401) {
    return <SpectatorNotFound code={code} />;
  }
  if (!view) {
    return (
      <Centered>
        <Logo text={APP_NAME} className="anim-float text-8xl" />
        <p className="mt-6 text-xl text-muted">{error ? error.message : <span className="waiting-dots">Opening the room</span>}</p>
      </Centered>
    );
  }
  if (view.movedTo) {
    return <SpectatorMoved to={view.movedTo} />;
  }

  const joinUrl = `${joinOrigin ?? (typeof window !== "undefined" ? window.location.origin : "")}/play/${code}`;
  return (
    <Screen
      view={view}
      seconds={countdown?.seconds ?? 0}
      paused={countdown?.paused ?? false}
      timed={countdown !== null}
      header={
        <>
          <SpectatorHeader view={view} joinUrl={joinUrl} />
          {offline && (
            <div role="status" className="anim-rise bg-accent/90 px-6 py-2 text-center font-bold text-black">
              Reconnecting to the room…
            </div>
          )}
        </>
      }
      lobby={<Lobby view={view} joinUrl={joinUrl} />}
    />
  );
}

function SpectatorHeader({ view, joinUrl }: { view: HubView; joinUrl: string }) {
  const host = view.players.find((p) => p.isHost);
  const badge = view.game?.view.meta.mood === "recap" ? "Final scores" : view.game?.view.meta.badge;
  const info = view.game ? GAME_INFO[view.game.id] : null;
  return (
    <header className="tv-header flex items-center gap-5 px-10 py-5">
      <Logo text={APP_NAME} className="shrink-0 whitespace-nowrap text-3xl" />
      {info && (
        <span className="shrink-0 whitespace-nowrap rounded-full bg-white/10 px-4 py-2 text-lg font-bold">
          {info.emoji} {info.name}
        </span>
      )}
      {view.game && (
        <div className="hidden min-w-0 truncate text-lg text-muted xl:block">
          Join at <span className="break-all font-semibold text-ink">{siteOf(joinUrl)}/join</span>
        </div>
      )}
      <div className="ml-auto flex shrink-0 items-center gap-4">
        {badge && (
          <span key={badge} className="anim-pop rounded-full bg-white/10 px-4 py-2 text-lg font-bold">
            {badge}
          </span>
        )}
        {host && view.game && !host.connected && <span className="text-lg text-muted">👑 {host.name} is reconnecting…</span>}
        <span className="rounded-full bg-white/10 px-3 py-1.5 text-sm font-semibold text-muted">👀 View only</span>
        {!isTvUserAgent() && <JoinInsteadButton />}
        <span className="rounded-xl bg-white px-4 py-2 font-display text-3xl font-extrabold tracking-[0.2em] text-bg">
          {view.code}
        </span>
      </div>
    </header>
  );
}

function Display({ code, token }: { code: string; token: string }) {
  const { view, error, offline, serverNow, joinOrigin } = useRoom(code, token);
  const countdown = useCountdown(view, serverNow);
  useSoundCues(view, countdown?.seconds ?? null);
  const audioBlocked = useTvAudio(view?.sound);

  // When a fresh room is started (here or from the host's phone), follow it.
  const router = useRouter();
  const movedTo = view?.movedTo ?? null;
  useEffect(() => {
    if (!movedTo) return;
    displays.set(movedTo, token);
    lastDisplay.set(movedTo);
    router.replace(`/tv/${movedTo}`);
  }, [movedTo, token, router]);

  const viewerKind = view?.viewer ?? null;
  useEffect(() => {
    if (viewerKind !== "display") return;
    lastDisplay.set(code);
    // A device that's showing a room as its host display is the TV, so skip the join screen next time.
    rememberTv();
  }, [code, viewerKind]);
  useKeepAwake();

  if (error?.status === 404 || error?.status === 401) {
    return <Restart message={`Room ${code} has closed.`} forget />;
  }
  if (!view) {
    return (
      <Centered>
        <Logo text={APP_NAME} className="anim-float text-8xl" />
        <p className="mt-6 text-xl text-muted">{error ? error.message : <span className="waiting-dots">Opening the room</span>}</p>
      </Centered>
    );
  }

  const joinUrl = `${joinOrigin ?? (typeof window !== "undefined" ? window.location.origin : "")}/play/${code}`;
  return (
    <Screen
      view={view}
      seconds={countdown?.seconds ?? 0}
      paused={countdown?.paused ?? false}
      timed={countdown !== null}
      header={
        <>
          <Header view={view} joinUrl={joinUrl} audioBlocked={audioBlocked} token={token} />
          {offline && (
            <div role="status" className="anim-rise bg-accent/90 px-6 py-2 text-center font-bold text-black">
              Reconnecting to the room…
            </div>
          )}
        </>
      }
      lobby={<Lobby view={view} joinUrl={joinUrl} />}
    />
  );
}

/** Everything below the header: the running game's TV screen, or the lobby. */
function Screen({
  view,
  seconds,
  paused,
  timed,
  header,
  lobby,
}: {
  view: HubView;
  seconds: number;
  paused: boolean;
  timed: boolean;
  header: React.ReactNode;
  lobby: React.ReactNode;
}) {
  const meta = view.game?.view.meta;
  const screens = view.game ? SCREENS[view.game.id] : null;
  const urgent = Boolean(meta?.timerTotal) && !paused && timed && seconds > 0 && seconds <= 10;
  const accent = meta?.accent ?? GAME_INFO[view.game?.id ?? view.selectedGame].accent;
  // Re-key on each stage so new screens play their entrance.
  const stageKey = view.game ? `${view.game.id}:${view.gameNumber}:${meta?.sceneKey ?? meta?.stageKey}` : `lobby:${view.selectedGame}`;

  return (
    <main className="stage stage-blobs flex h-dvh flex-col overflow-hidden" style={{ ["--deck-accent" as string]: accent }}>
      {header}
      <section key={stageKey} className="tv-body anim-phase flex min-h-0 flex-1 flex-col px-10 pb-6">
        {view.game && screens ? (
          <screens.Tv hub={view} game={view.game.view as never} seconds={seconds} paused={paused} />
        ) : (
          lobby
        )}
      </section>
      {meta?.hostCue && meta.pausedMs == null && (
        <div className="pointer-events-none fixed inset-x-0 bottom-28 z-20 flex justify-center">
          <p key={meta.hostCue} className="anim-rise flex items-center gap-3 rounded-full border border-line bg-panel/95 px-6 py-3 text-2xl font-bold shadow-2xl">
            <span aria-hidden>👑</span>
            <span className="waiting-dots">
              Waiting for {view.players.find((p) => p.isHost)?.name ?? "the host"} to {meta.hostCue}
            </span>
          </p>
        </div>
      )}
      {view.game && meta && (meta.doneIds || meta.scores) && !meta.hideStrip && !view.game.finished && <PlayerStrip view={view} />}
      {urgent && <div className="urgent-edge" aria-hidden />}
    </main>
  );
}

function Header({ view, joinUrl, audioBlocked, token }: { view: HubView; joinUrl: string; audioBlocked: boolean; token: string }) {
  const host = view.players.find((p) => p.isHost);
  // Round counters mean nothing once the final scores are up.
  const badge = view.game?.view.meta.mood === "recap" ? "Final scores" : view.game?.view.meta.badge;
  const info = view.game ? GAME_INFO[view.game.id] : null;
  return (
    <header className="tv-header flex items-center gap-5 px-10 py-5">
      <Logo text={APP_NAME} className="shrink-0 whitespace-nowrap text-3xl" />
      {info && (
        <span className="shrink-0 whitespace-nowrap rounded-full bg-white/10 px-4 py-2 text-lg font-bold">
          {info.emoji} {info.name}
        </span>
      )}
      {view.game && (
        <div className="hidden min-w-0 truncate text-lg text-muted xl:block">
          Join at <span className="break-all font-semibold text-ink">{siteOf(joinUrl)}/join</span>
        </div>
      )}
      <div className="ml-auto flex shrink-0 items-center gap-4">
        {badge && (
          <span key={badge} className="anim-pop rounded-full bg-white/10 px-4 py-2 text-lg font-bold">
            {badge}
          </span>
        )}
        {host && view.game && !host.connected && <span className="text-lg text-muted">👑 {host.name} is reconnecting…</span>}
        {!isTvUserAgent() && <JoinInsteadButton />}
        <NewRoomButton code={view.code} token={token} />
        <SoundStatus sound={view.sound} blocked={audioBlocked} />
        <span className="rounded-xl bg-white px-4 py-2 font-display text-3xl font-extrabold tracking-[0.2em] text-bg">
          {view.code}
        </span>
      </div>
    </header>
  );
}

function Lobby({ view, joinUrl }: { view: HubView; joinUrl: string }) {
  const info = GAME_INFO[view.selectedGame];
  const summary = SCREENS[view.selectedGame]?.summary?.(view.settings as never) ?? [];
  const host = view.players.find((p) => p.isHost);
  return (
    <div className="tv-lobby grid min-h-0 flex-1 grid-cols-[auto_1fr] items-center gap-16">
      <div className="flex flex-col items-center gap-5 text-center">
        <div className="rounded-3xl p-2 shadow-[0_0_80px_-10px_var(--accent)]">
          <QR value={joinUrl} size={340} />
        </div>
        <p className="text-2xl font-bold">Scan to join</p>
        <p className="max-w-[360px] break-words text-xl text-muted">
          or go to <span className="break-all font-semibold text-ink">{siteOf(joinUrl)}/join</span>
          <br />
          and enter
        </p>
        <span className="room-code rounded-2xl bg-white px-8 py-3 font-display text-7xl font-extrabold tracking-[0.25em] text-bg">
          {view.code}
        </span>
      </div>
      <div className="flex min-h-0 flex-col gap-6">
        <div key={view.selectedGame} className="anim-pop panel flex items-center gap-6 p-6" style={{ borderColor: info.accent }}>
          <div className="text-7xl" aria-hidden>
            {info.emoji}
          </div>
          <div className="min-w-0">
            <div className="text-lg font-semibold uppercase tracking-wider text-muted">Up next</div>
            <div className="font-display text-5xl font-extrabold" style={{ color: info.accent }}>
              {info.name}
            </div>
            <div className="mt-1 text-xl text-muted">{info.tagline}</div>
          </div>
        </div>
        {summary.length > 0 && (
          <div className="flex flex-wrap gap-3 text-lg">
            {summary.map((s) => (
              <span key={s} className="chip">
                {s}
              </span>
            ))}
          </div>
        )}
        <h1 className="font-display text-5xl font-extrabold">
          {view.players.length === 0 ? (
            <span className="waiting-dots">Waiting for players</span>
          ) : (
            <>
              <span key={view.players.length} className="anim-bump inline-block text-accent">
                {view.players.length}
              </span>{" "}
              in the room
            </>
          )}
        </h1>
        {view.players.length === 0 ? (
          <p className="text-2xl text-muted">The first person to join becomes the host and picks the game from their phone.</p>
        ) : (
          <div className="grid grid-cols-2 gap-3 2xl:grid-cols-3">
            {view.players.map((p, i) => (
              <div key={p.id} className="anim-pop panel flex items-center gap-3 p-3">
                <Avatar player={p} size={52} dim={!p.connected} className="anim-bob" style={{ animationDelay: `${(i % 5) * -0.6}s` }} />
                <div className="min-w-0">
                  <div className="truncate text-xl font-bold">{p.name}</div>
                  <div className="text-lg text-muted">
                    {p.isHost && <span className="text-side-a">👑 Host </span>}
                    {p.trophies > 0 && <span>{"🏆".repeat(Math.min(p.trophies, 5))}</span>}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
        {host && <p className="text-xl text-muted">{host.name} picks the game and starts it from their phone.</p>}
      </div>
    </div>
  );
}

/**
 * Optional, remote-friendly way to start over from the TV. Needs a second press
 * so a stray click of the remote can't wipe a game.
 */
function NewRoomButton({ code, token }: { code: string; token: string }) {
  const router = useRouter();
  const [armed, setArmed] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 5000);
    return () => clearTimeout(t);
  }, [armed]);
  const press = async () => {
    if (!armed) {
      setArmed(true);
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(`/api/rooms/${code}/fresh`, { method: "POST", headers: { Authorization: `Bearer ${token}` } });
      const body = await res.json();
      if (res.ok && body.code) {
        displays.set(body.code, token);
        lastDisplay.set(body.code);
        router.replace(`/tv/${body.code}`);
      }
    } finally {
      setBusy(false);
      setArmed(false);
    }
  };
  return (
    <button
      className={`btn min-h-0 px-3 py-2 text-sm ${armed ? "btn-primary anim-pop" : "btn-ghost text-muted"}`}
      onClick={press}
      disabled={busy}
    >
      {busy ? "Starting…" : armed ? "Press again for a new room" : "🔄 New room"}
    </button>
  );
}

/** Ask the TV not to dim or start a screensaver while the game is on screen. */
function useKeepAwake() {
  useEffect(() => {
    let lock: WakeLockSentinel | null = null;
    const request = () => {
      if (document.visibilityState !== "visible" || !("wakeLock" in navigator)) return;
      navigator.wakeLock.request("screen").then((l) => (lock = l)).catch(() => {});
    };
    request();
    document.addEventListener("visibilitychange", request);
    // Some TVs release the lock silently; re-request periodically.
    const t = setInterval(() => (!lock || lock.released) && request(), 60_000);
    return () => {
      document.removeEventListener("visibilitychange", request);
      clearInterval(t);
      void lock?.release();
    };
  }, []);
}

function siteOf(url: string) {
  return url.replace(/^https?:\/\//, "").replace(/\/play\/.*/, "");
}

/**
 * The TV is never touched, so audio is started without a click. Browsers that
 * block autoplay keep the context suspended; we keep retrying and report it.
 * Levels come from the host's phone.
 */
function useTvAudio(sound: HubView["sound"] | undefined) {
  const [blocked, setBlocked] = useState(false);
  useEffect(() => {
    let alive = true;
    let checkTimer: ReturnType<typeof setTimeout> | null = null;
    const sync = () => {
      if (!alive) return;
      const ready = audioReady();
      if (ready) {
        if (checkTimer) {
          clearTimeout(checkTimer);
          checkTimer = null;
        }
        resumeMusic();
        setBlocked(false);
      } else {
        setBlocked(true);
      }
    };
    const tryStart = () => {
      const pending = unlockAudio();
      if (audioReady()) {
        sync();
        return;
      }
      // ctx.resume() is async and may stay pending indefinitely when autoplay is
      // blocked; report blocked shortly if still not running, and clear at once
      // via statechange or resume resolution as soon as it unlocks.
      if (!checkTimer) {
        checkTimer = setTimeout(() => {
          checkTimer = null;
          if (alive && !audioReady()) setBlocked(true);
        }, 150);
      }
      void pending.then(sync);
    };
    const unsubscribe = onAudioStateChange(sync);
    const first = setTimeout(tryStart, 300);
    const retry = setInterval(tryStart, 3000);
    // If anyone does happen to click the TV, that unlocks audio immediately.
    window.addEventListener("pointerdown", tryStart);
    window.addEventListener("keydown", tryStart);
    return () => {
      alive = false;
      unsubscribe();
      clearTimeout(first);
      clearInterval(retry);
      if (checkTimer) clearTimeout(checkTimer);
      window.removeEventListener("pointerdown", tryStart);
      window.removeEventListener("keydown", tryStart);
      setMood("off");
    };
  }, []);
  useEffect(() => {
    if (sound) setSound(sound);
  }, [sound]);
  return blocked;
}

/** Read-only sound indicator; all controls live on the host's phone. */
function SoundStatus({ sound, blocked }: { sound: HubView["sound"]; blocked: boolean }) {
  if (sound.muted) return <span className="text-2xl text-muted" title="Muted by the host">🔇</span>;
  if (blocked) {
    return (
      <span className="max-w-64 text-right text-sm leading-tight text-muted" role="status">
        🔇 This browser is blocking sound. Allow autoplay for this site in its settings.
      </span>
    );
  }
  return (
    <span className="text-2xl" title="Sound on" aria-label="Sound on">
      🔊
    </span>
  );
}

/** Music by mood, a sound cue per stage change, pops as players finish, and countdown ticks. */
function useSoundCues(view: HubView | null, seconds: number | null) {
  const lastStage = useRef<string | null>(null);
  const lastSecond = useRef<number | null>(null);
  const lastPlayers = useRef(0);
  const lastDone = useRef(0);
  const lastSelected = useRef<string | null>(null);
  const meta = view?.game?.view.meta;

  const mood = view ? (view.game ? (meta?.mood ?? "lobby") : "lobby") : null;
  const paused = meta?.pausedMs != null;
  const intense = Boolean(meta?.intense);
  const scene = musicScene(view?.game?.id);
  const musicSeed = view ? `${view.code}:${view.gameNumber}:${view.game?.id ?? view.selectedGame}` : "";
  useEffect(() => {
    setMusicScene(scene, musicSeed);
    if (mood) setMood(mood);
  }, [mood, scene, musicSeed]);
  useEffect(() => setPaused(paused), [paused]);
  useEffect(() => {
    setUrgent((intense || scene === "trivia" || scene === "closecall") && seconds !== null && seconds <= 15 && !paused);
  }, [intense, seconds, paused, scene]);

  useEffect(() => {
    if (!view) return;
    const stage = view.game ? `${view.game.id}:${view.gameNumber}:${meta?.stageKey}` : "lobby";
    if (lastStage.current && lastStage.current !== stage) {
      if (meta?.cue) {
        sfx[meta.cue]();
        duck(meta.cue === "fanfare" ? 1.5 : 1.1);
      } else if (!view.game) sfx.menu();
    }
    if (!view.game && lastSelected.current && lastSelected.current !== view.selectedGame) sfx.menu();
    lastSelected.current = view.selectedGame;
    lastStage.current = stage;

    if (view.players.length > lastPlayers.current && lastPlayers.current > 0) sfx.join();
    lastPlayers.current = view.players.length;

    const done = meta?.doneIds?.length ?? 0;
    if (done > lastDone.current) sfx.pop();
    lastDone.current = done;
  }, [view, meta]);

  useEffect(() => {
    if (seconds === null || seconds === lastSecond.current) return;
    lastSecond.current = seconds;
    if (!meta?.timerTotal || meta.pausedMs != null) return;
    if (seconds > 0 && seconds <= 5) sfx.urgent();
    else if (meta.intense && seconds <= 10 && seconds > 5) sfx.tick();
  }, [seconds, meta]);
}

function Check() {
  return (
    <span className="anim-pop flex h-7 w-7 items-center justify-center rounded-full bg-good text-sm font-black text-black" aria-label="done">
      ✓
    </span>
  );
}

function PlayerStrip({ view }: { view: HubView }) {
  const meta = view.game!.view.meta;
  const done = new Set(meta.doneIds ?? []);
  return (
    <footer className="flex items-center justify-center gap-3 border-t border-white/10 bg-black/20 px-4 py-4">
      {view.players.map((p) => {
        const isDone = done.has(p.id);
        return (
          <div key={p.id} className="flex min-w-0 w-20 flex-col items-center gap-1" title={p.name}>
            <Avatar
              key={isDone ? "done" : "waiting"}
              player={p}
              size={52}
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
