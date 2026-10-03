"use client";

import { useParams, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { DECK_NAMES } from "@/content";
import { KEEP_MS, TIMER_PRESETS } from "@/lib/game/engine";
import type { RoomView } from "@/lib/game/view";
import { useCountdown, useRoom } from "@/lib/client/useRoom";
import { displays, lastDisplay, useStored } from "@/lib/client/storage";
import { rememberTv } from "@/lib/client/device";
import { audioReady, setSound, sfx, unlockAudio } from "@/lib/client/sound";
import { duck, moodForPhase, resumeMusic, setMood, setPaused, setUrgent } from "@/lib/client/music";
import {
  AnimatedNumber,
  Avatar,
  CardFace,
  Confetti,
  deckInfo,
  Logo,
  QR,
  SideMark,
  SplitBar,
  TimerRing,
  sideLabels,
  useFlip,
} from "@/components/ui";

export default function TvPage() {
  const { code } = useParams<{ code: string }>();
  const token = useStored(() => displays.get(code));

  if (token === undefined) return <main className="stage min-h-dvh" />;
  if (token === null) return <Restart message={`This screen isn't hosting room ${code}.`} />;
  return <Display code={code} token={token} />;
}

/** Hands off to the landing page, which resumes or creates a room by itself. */
function Restart({ message, forget = false }: { message: string; forget?: boolean }) {
  const router = useRouter();
  useEffect(() => {
    if (forget) lastDisplay.clear();
    const t = setTimeout(() => router.replace("/tv"), 2500);
    return () => clearTimeout(t);
  }, [router, forget]);
  return (
    <Centered>
      <Logo className="anim-float text-7xl" />
      <h1 className="mt-8 font-display text-5xl font-bold">{message}</h1>
      <p className="mt-4 text-2xl text-muted">
        <span className="waiting-dots">Setting up a fresh room</span>
      </p>
    </Centered>
  );
}

function Centered({ children }: { children: React.ReactNode }) {
  return (
    <main className="stage stage-blobs flex min-h-dvh flex-col items-center justify-center p-10 text-center">{children}</main>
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

  useEffect(() => {
    lastDisplay.set(code);
    // A device that's showing a room is the TV, so skip the join screen next time.
    rememberTv();
  }, [code]);
  useKeepAwake();

  if (error?.status === 404 || error?.status === 401) {
    return <Restart message={`Room ${code} has closed.`} forget />;
  }
  if (!view) {
    return (
      <Centered>
        <Logo className="anim-float text-8xl" />
        <p className="mt-6 text-xl text-muted">{error ? error.message : <span className="waiting-dots">Opening the room</span>}</p>
      </Centered>
    );
  }

  const joinUrl = `${joinOrigin ?? (typeof window !== "undefined" ? window.location.origin : "")}/play/${code}`;
  const accent = view.round ? deckInfo(view.round.card.source === "builtin" ? view.round.card.deck : view.round.card.source).accent : undefined;
  const seconds = countdown?.seconds ?? 0;
  const paused = countdown?.paused ?? false;
  const urgent = ["opening_vote", "discussion", "final_vote"].includes(view.phase) && !paused && seconds > 0 && seconds <= 10;
  // Re-key per phase *and* card so a skipped card re-plays its entrance.
  const phaseKey = `${view.phase}:${view.round?.card.id ?? ""}:${view.gameNumber}`;

  return (
    <main className="stage stage-blobs flex h-dvh flex-col overflow-hidden" style={{ ["--deck-accent" as string]: accent }}>
      <Header view={view} joinUrl={joinUrl} audioBlocked={audioBlocked} token={token} />
      {offline && (
        <div role="status" className="anim-rise bg-accent/90 px-6 py-2 text-center font-bold text-black">
          Reconnecting to the room…
        </div>
      )}
      <section key={phaseKey} className="anim-phase flex min-h-0 flex-1 flex-col px-10 pb-6">
        <Phase view={view} joinUrl={joinUrl} seconds={seconds} paused={paused} />
      </section>
      {!["lobby", "result", "recap"].includes(view.phase) && <PlayerStrip view={view} />}
      {urgent && <div className="urgent-edge" aria-hidden />}
      {view.phase === "opening_vote" && view.round && (
        <CardIntro key={view.round.card.id} number={view.round.number} total={view.round.total} />
      )}
    </main>
  );
}

/** A quick "Card 3 of 5" swoosh before each new card deals in. */
function CardIntro({ number, total }: { number: number; total: number }) {
  return (
    <div className="card-intro" aria-hidden>
      <div className="card-intro__band" />
      <div className="card-intro__text font-display text-[min(9vw,14vh)] font-extrabold text-white drop-shadow-[0_6px_24px_rgba(0,0,0,0.5)]">
        {number === total ? "Final card!" : `Card ${number}`}
      </div>
    </div>
  );
}
const INTRO_MS = 900;

function Header({ view, joinUrl, audioBlocked, token }: { view: RoomView; joinUrl: string; audioBlocked: boolean; token: string }) {
  const host = view.players.find((p) => p.isHost);
  return (
    <header className="flex items-center gap-6 px-10 py-5">
      <Logo className="text-4xl" />
      {view.phase !== "lobby" && (
        <div className="text-lg text-muted">
          Join at <span className="font-semibold text-ink">{siteOf(joinUrl)}/join</span>
        </div>
      )}
      <div className="ml-auto flex items-center gap-4">
        {view.round && (
          <span key={view.round.number} className="anim-pop rounded-full bg-white/10 px-4 py-2 text-lg font-bold">
            Card {view.round.number} of {view.round.total}
          </span>
        )}
        {host && view.phase !== "lobby" && (
          <span className="text-lg text-muted">
            👑 {host.name}
            {!host.connected && " (reconnecting)"}
          </span>
        )}
        <NewRoomButton code={view.code} token={token} />
        <SoundStatus sound={view.sound} blocked={audioBlocked} />
        <span className="rounded-xl bg-white px-4 py-2 font-display text-3xl font-extrabold tracking-[0.2em] text-bg">
          {view.code}
        </span>
      </div>
    </header>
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
      className={`btn min-h-0 px-4 py-2 text-base ${armed ? "btn-primary anim-pop" : "btn-ghost text-muted"}`}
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
function useTvAudio(sound: RoomView["sound"] | undefined) {
  const [blocked, setBlocked] = useState(false);
  useEffect(() => {
    const tryStart = () => {
      unlockAudio();
      resumeMusic();
      setBlocked(!audioReady());
    };
    const first = setTimeout(tryStart, 300);
    const retry = setInterval(tryStart, 3000);
    // If anyone does happen to click the TV, that unlocks audio immediately.
    window.addEventListener("pointerdown", tryStart);
    window.addEventListener("keydown", tryStart);
    return () => {
      clearTimeout(first);
      clearInterval(retry);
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
function SoundStatus({ sound, blocked }: { sound: RoomView["sound"]; blocked: boolean }) {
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

function useSoundCues(view: RoomView | null, seconds: number | null) {
  const lastPhase = useRef<string | null>(null);
  const lastSecond = useRef<number | null>(null);
  const lastPlayers = useRef(0);
  const lastVoted = useRef(0);
  const lastKeepResolved = useRef(false);

  const phase = view?.phase;
  const paused = view ? view.pausedRemainingMs !== null : false;
  useEffect(() => {
    if (phase) setMood(moodForPhase(phase));
  }, [phase]);
  useEffect(() => setPaused(paused), [paused]);
  useEffect(() => {
    setUrgent(phase === "discussion" && seconds !== null && seconds <= 15 && !paused);
  }, [phase, seconds, paused]);

  useEffect(() => {
    if (!view) return;
    const key = `${view.phase}:${view.round?.card.id ?? ""}`;
    if (lastPhase.current && lastPhase.current !== key) {
      if (view.phase === "opening_vote") {
        sfx.card();
        duck(1.2);
      }
      if (view.phase === "split") {
        sfx.reveal();
        duck();
      }
      if (view.phase === "result") {
        const r = view.round?.result;
        duck(1.2);
        if (r && r.movedToA + r.movedToB > 0) sfx.sting();
        else sfx.thud();
      }
      if (view.phase === "recap") {
        sfx.fanfare();
        duck(1.5);
      }
    }
    lastPhase.current = key;

    const resolved = Boolean(view.round?.keep?.resolved);
    if (view.phase === "keep" && resolved && !lastKeepResolved.current) {
      if (view.round?.keep?.kept) sfx.sting();
      else sfx.thud();
      duck();
    }
    lastKeepResolved.current = resolved;

    if (view.players.length > lastPlayers.current && lastPlayers.current > 0) sfx.join();
    lastPlayers.current = view.players.length;

    const voted = view.round?.voted ?? 0;
    if ((view.phase === "opening_vote" || view.phase === "final_vote") && voted > lastVoted.current) sfx.pop();
    lastVoted.current = voted;
  }, [view]);

  useEffect(() => {
    if (seconds === null || seconds === lastSecond.current) return;
    lastSecond.current = seconds;
    if (!view || view.pausedRemainingMs !== null) return;
    if (!["opening_vote", "discussion", "final_vote"].includes(view.phase)) return;
    if (seconds > 0 && seconds <= 5) sfx.urgent();
    else if (view.phase === "discussion" && seconds <= 10 && seconds > 5) sfx.tick();
  }, [seconds, view]);
}

function Phase({ view, joinUrl, seconds, paused }: { view: RoomView; joinUrl: string; seconds: number; paused: boolean }) {
  const t = TIMER_PRESETS[view.settings.timerPreset];
  const round = view.round;
  switch (view.phase) {
    case "lobby":
      return <Lobby view={view} joinUrl={joinUrl} />;
    case "submit":
      return <Submitting view={view} />;
    case "review": {
      const host = view.players.find((p) => p.isHost);
      return (
        <Middle>
          <div className="anim-bob text-8xl">🧐</div>
          <h1 className="mt-6 font-display text-6xl font-extrabold">
            <span className="waiting-dots">{host?.name ?? "The host"} is reviewing the cards</span>
          </h1>
          <p className="mt-4 text-2xl text-muted">
            {view.reviewCount} card{view.reviewCount === 1 ? "" : "s"} submitted. Authors stay secret until the end.
          </p>
        </Middle>
      );
    }
    case "recap":
      return <Recap view={view} />;
  }
  if (!round) return null;
  const labels = sideLabels(round.card);

  if (view.phase === "opening_vote" || view.phase === "final_vote") {
    const final = view.phase === "final_vote";
    return (
      <div className="grid min-h-0 flex-1 grid-cols-[1fr_auto] items-center gap-12">
        <div>
          {round.number === 1 && !final && <ComfortNote />}
          <CardFace card={round.card} animate={!final} delay={INTRO_MS} />
        </div>
        <aside className="flex flex-col items-center gap-6 text-center">
          <h2 className="font-display text-4xl font-extrabold">{final ? "Final vote!" : "Vote in secret"}</h2>
          <p className="max-w-xs text-xl text-muted">
            {final ? "Stay put or switch sides. It's on your phone." : "Pick a side on your phone."}
          </p>
          <TimerRing seconds={seconds} total={final ? t.final : t.opening} paused={paused} />
          <p className="text-3xl font-bold">
            <span key={round.voted} className="anim-bump inline-block text-good">
              {round.voted}
            </span>{" "}
            / {round.voters} locked in
          </p>
        </aside>
      </div>
    );
  }

  if (view.phase === "split") {
    const s = round.split!;
    const gap = Math.abs(s.a - s.b);
    const headline =
      s.a === 0 || s.b === 0
        ? "Everyone agrees… for now."
        : gap === 0
          ? "A perfect split!"
          : gap === 1
            ? "Razor thin!"
            : `The room leans ${labels[s.a > s.b ? "A" : "B"]}`;
    return (
      <Middle>
        <div className="w-full max-w-6xl">
          <CardFace card={round.card} />
          <h1 className="anim-stamp mt-12 font-display text-7xl font-extrabold" style={{ animationDelay: "900ms" }}>
            {headline}
          </h1>
          <div className="mt-10">
            <SplitBar a={s.a} b={s.b} labels={labels} big delay={350} />
          </div>
          <p className="mt-8 text-2xl text-muted">
            Debate starts in <span className="font-bold text-ink tabular-nums">{Math.max(0, seconds)}</span>…
          </p>
        </div>
      </Middle>
    );
  }

  if (view.phase === "discussion") {
    const s = round.split!;
    return (
      <div className="grid min-h-0 flex-1 grid-cols-[1fr_auto] items-center gap-12">
        <div>
          <CardFace card={round.card} />
          <div className="mt-8">
            <SplitBar a={s.a} b={s.b} labels={labels} big from={s} />
          </div>
        </div>
        <aside className="flex flex-col items-center gap-6 text-center">
          <h2 className="anim-stamp font-display text-5xl font-extrabold">{seconds <= 10 && !paused ? "Final arguments!" : "Make your case!"}</h2>
          <TimerRing seconds={seconds} total={t.discussion} paused={paused} size={300} />
          <p className="max-w-xs text-xl text-muted">
            {paused ? "The host paused the clock." : "Talk it out. Final vote when the clock hits zero."}
          </p>
        </aside>
      </div>
    );
  }

  if (view.phase === "result") return <Result view={view} />;
  if (view.phase === "keep") return <Keep view={view} seconds={seconds} />;
  return null;
}

function Middle({ children }: { children: React.ReactNode }) {
  return <div className="flex flex-1 flex-col items-center justify-center text-center">{children}</div>;
}

function ComfortNote() {
  return (
    <p className="anim-rise mb-6 rounded-2xl bg-white/5 px-6 py-4 text-xl text-muted">
      💬 Friendly reminder: you can always change your vote, you never have to explain a personal reason, and anyone can
      quietly request a skip.
    </p>
  );
}

function Lobby({ view, joinUrl }: { view: RoomView; joinUrl: string }) {
  const s = view.settings;
  const modeText =
    s.mode === "crowd"
      ? `Crowd mode · ${s.crowd.cardsPerPlayer} card${s.crowd.cardsPerPlayer > 1 ? "s" : ""} each${s.crowd.pool === "mixed" ? " + built-in decks" : ""}`
      : s.mode === "house"
        ? "House deck"
        : "Classic";
  const decks = s.mode === "crowd" && s.crowd.pool === "custom" ? [] : s.decks.map((d) => DECK_NAMES[d]);
  return (
    <div className="grid flex-1 grid-cols-[auto_1fr] items-center gap-16">
      <div className="flex flex-col items-center gap-5 text-center">
        <div className="rounded-3xl p-2 shadow-[0_0_80px_-10px_var(--accent)]">
          <QR value={joinUrl} size={340} />
        </div>
        <p className="text-2xl font-bold">Scan to join</p>
        <p className="text-xl text-muted">
          or go to <span className="font-semibold text-ink">{siteOf(joinUrl)}/join</span>
          <br />
          and enter
        </p>
        <span className="rounded-2xl bg-white px-8 py-3 font-display text-7xl font-extrabold tracking-[0.25em] text-bg">
          {view.code}
        </span>
      </div>
      <div className="flex min-h-0 flex-col gap-6">
        <h1 className="font-display text-6xl font-extrabold">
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
          <p className="text-2xl text-muted">The first person to join becomes the host and runs the game from their phone.</p>
        ) : (
          <div className="grid grid-cols-2 gap-4 xl:grid-cols-3">
            {view.players.map((p, i) => (
              <div key={p.id} className="anim-pop panel flex items-center gap-4 p-4">
                <Avatar player={p} size={64} dim={!p.connected} className="anim-bob" style={{ animationDelay: `${(i % 5) * -0.6}s` }} />
                <div className="min-w-0">
                  <div className="truncate text-2xl font-bold">{p.name}</div>
                  {p.isHost && <div className="text-lg text-side-a">👑 Host</div>}
                </div>
              </div>
            ))}
          </div>
        )}
        <div className="mt-4 flex flex-wrap gap-3 text-lg">
          <span className="chip">{modeText}</span>
          {decks.map((d) => (
            <span key={d} className="chip">
              {d}
            </span>
          ))}
          <span className="chip">Up to {"🔥".repeat(s.maxHeat)}</span>
          <span className="chip">{s.rounds === 0 ? "Every card" : `${s.rounds} cards`}</span>
        </div>
        <ComfortNote />
      </div>
    </div>
  );
}

function Submitting({ view }: { view: RoomView }) {
  const p = view.submitProgress!;
  const topic = view.settings.crowd.topic;
  const format = view.settings.crowd.format;
  return (
    <Middle>
      <div className="anim-bob text-8xl">✍️</div>
      <h1 className="mt-6 font-display text-6xl font-extrabold">Write your cards</h1>
      <p className="mt-4 text-2xl text-muted">
        {p.perPlayer} {format === "versus" ? "matchup" : format === "position" ? "statement" : "card"}
        {p.perPlayer > 1 ? "s" : ""} each{topic ? ` about “${topic}”` : ""}. They play anonymously.
      </p>
      <div className="mt-10 flex flex-wrap justify-center gap-6">
        {view.players.map((pl, i) => (
          <div key={pl.id} className="flex flex-col items-center gap-2">
            <Avatar
              player={pl}
              size={80}
              dim={!pl.done}
              badge={pl.done ? <Check /> : null}
              className={pl.done ? "" : "anim-bob"}
              style={{ animationDelay: `${i * -0.5}s` }}
            />
            <span className="text-lg font-semibold">{pl.name}</span>
          </div>
        ))}
      </div>
      <div className="mt-8 h-3 w-full max-w-xl overflow-hidden rounded-full bg-black/40">
        <div className="h-full rounded-full bg-good transition-[width] duration-700" style={{ width: `${(p.done / Math.max(1, p.total)) * 100}%` }} />
      </div>
      <p className="mt-4 text-3xl font-bold">
        {p.done} of {p.total} finished
      </p>
    </Middle>
  );
}

function Check() {
  return (
    <span className="anim-pop flex h-7 w-7 items-center justify-center rounded-full bg-good text-sm font-black text-black" aria-label="done">
      ✓
    </span>
  );
}

function Result({ view }: { view: RoomView }) {
  const round = view.round!;
  const r = round.result!;
  const labels = sideLabels(round.card);
  const moved = r.movedToA + r.movedToB;
  let headline: string;
  if (moved === 0) headline = "Nobody budged. The room holds firm!";
  else if (r.movedToA && r.movedToB) headline = `Split exchange! ${moved} minds changed`;
  else headline = `${moved} mind${moved > 1 ? "s" : ""} changed to ${labels[r.movedToA ? "A" : "B"]}!`;
  const byId = Object.fromEntries(view.players.map((p) => [p.id, p]));
  const gains = Object.fromEntries(round.awards.map((a) => [a.id, a.persuasion + a.openness]));

  // Show the opening split first, then morph into the final split.
  const [after, setAfter] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setAfter(true), 1300);
    return () => clearTimeout(t);
  }, []);

  return (
    <div className="grid min-h-0 flex-1 grid-cols-[1fr_380px] gap-10">
      {moved > 0 && after && <Confetti />}
      <div className="flex min-h-0 flex-col justify-center gap-6">
        <h1 className="anim-stamp font-display text-[min(4.5vw,7vh)] leading-none font-extrabold">{headline}</h1>
        {round.card.author && <p className="anim-rise text-2xl text-muted">Card written by {round.card.author}</p>}
        <div className="panel flex flex-col gap-4 p-6">
          <div className="flex items-center gap-3 text-lg font-semibold uppercase tracking-wider">
            <span className={after ? "text-muted" : "text-ink"}>Before</span>
            <span className="text-muted">→</span>
            <span className={after ? "text-ink" : "text-muted"}>After</span>
          </div>
          <SplitBar
            a={after ? r.finalA : r.openingA}
            b={after ? r.finalB : r.openingB}
            from={{ a: r.openingA, b: r.openingB }}
            labels={labels}
            big
            delay={0}
          />
          {moved > 0 && after && (
            <div className="flex gap-8 text-2xl font-bold">
              {r.movedToA > 0 && (
                <span className="anim-pop text-side-a">
                  <SideMark side="A" /> +{r.movedToA} to {labels.A}
                </span>
              )}
              {r.movedToB > 0 && (
                <span className="anim-pop text-side-b" style={{ animationDelay: "150ms" }}>
                  <SideMark side="B" /> +{r.movedToB} to {labels.B}
                </span>
              )}
            </div>
          )}
        </div>
        {after && round.awards.length > 0 && (
          <div className="flex flex-wrap gap-3">
            {round.awards.map((a, i) =>
              byId[a.id] ? (
                <div
                  key={a.id}
                  className="anim-pop flex items-center gap-3 rounded-2xl bg-white/5 px-3 py-2"
                  style={{ animationDelay: `${300 + i * 120}ms` }}
                >
                  <Avatar player={byId[a.id]} size={36} />
                  <div>
                    <div className="font-bold">{byId[a.id].name}</div>
                    <div className="text-muted">
                      {a.persuasion > 0 && `+${a.persuasion} persuasion 🗣️`}
                      {a.openness > 0 && "+1 open mind 🧠"}
                    </div>
                  </div>
                </div>
              ) : null,
            )}
          </div>
        )}
      </div>
      <Scoreboard players={view.players.filter((p) => !p.spectator)} gains={gains} revealed={after} />
    </div>
  );
}

/** Starts in the pre-round order, then glides into the new standings. */
function Scoreboard({
  players,
  gains,
  revealed,
}: {
  players: RoomView["players"];
  gains: Record<string, number>;
  revealed: boolean;
}) {
  const ref = useFlip<HTMLDivElement>();
  const before = (p: RoomView["players"][number]) => p.score - (gains[p.id] ?? 0);
  const sorted = [...players].sort((a, b) => (revealed ? b.score - a.score : before(b) - before(a)));
  return (
    <aside className="panel flex min-h-0 flex-col gap-3 overflow-hidden p-6">
      <h2 className="font-display text-3xl font-extrabold">Scores</h2>
      <div ref={ref} className="flex flex-col gap-3">
        {sorted.map((p, i) => (
          <div key={p.id} data-flip={p.id} className="relative flex items-center gap-3">
            <span className="w-6 text-xl font-bold text-muted">{i + 1}</span>
            <Avatar player={p} size={40} />
            <span className="flex-1 truncate text-xl font-semibold">{p.name}</span>
            {revealed && gains[p.id] ? (
              <span className="anim-float-up absolute right-12 font-bold text-good">+{gains[p.id]}</span>
            ) : null}
            <span className="font-display text-3xl font-extrabold">
              <AnimatedNumber value={revealed ? p.score : before(p)} from={before(p)} delay={200} />
            </span>
          </div>
        ))}
      </div>
    </aside>
  );
}

function Keep({ view, seconds }: { view: RoomView; seconds: number }) {
  const round = view.round!;
  const k = round.keep!;
  return (
    <Middle>
      {k.resolved && k.kept && <Confetti />}
      <div className="relative w-full max-w-5xl">
        <div className={k.resolved && !k.kept ? "anim-drop" : ""}>
          <CardFace card={round.card} />
        </div>
        {k.resolved && k.kept && (
          <div className="anim-stamp absolute -top-6 -right-6 rotate-6 rounded-2xl border-4 border-good bg-bg px-6 py-2 font-display text-4xl font-extrabold text-good shadow-2xl">
            KEPT 💎
          </div>
        )}
        {!k.resolved ? (
          <>
            <h1 className="mt-10 font-display text-6xl font-extrabold">Keep this card for your house deck?</h1>
            <p className="mt-4 text-2xl text-muted">
              {k.hostDecides ? (
                <span className="waiting-dots">The host decides this one</span>
              ) : (
                `${k.voted} of ${k.eligible} voted · ${Math.max(0, seconds)}s left of ${KEEP_MS / 1000}`
              )}
            </p>
          </>
        ) : k.kept ? (
          <h1 className="anim-stamp mt-10 font-display text-7xl font-extrabold text-good">Added to the house deck 🎉</h1>
        ) : (
          <h1 className="anim-shake mt-10 font-display text-6xl font-extrabold text-muted">Passed. Into the shredder it goes.</h1>
        )}
        {k.resolved && !k.hostDecides && k.yes + k.no > 0 && (
          <p className="anim-rise mt-4 text-2xl text-muted">
            <AnimatedNumber value={Math.round((k.yes / (k.yes + k.no)) * 100)} from={0} />% voted to keep
          </p>
        )}
      </div>
    </Middle>
  );
}

function Recap({ view }: { view: RoomView }) {
  const r = view.recap!;
  const top = r.scores[0];
  const winners = top && top.score > 0 ? r.scores.filter((p) => p.score === top.score) : [];
  const names = (list: { name: string }[]) =>
    list.length === r.scores.length && list.length > 2
      ? "Everyone"
      : list.length > 3
        ? `${list
            .slice(0, 3)
            .map((x) => x.name)
            .join(", ")} +${list.length - 3}`
        : list.map((x) => x.name).join(" & ");
  const tiles: { icon: string; title: string; body: string }[] = [];
  if (r.mostPersuasive.length)
    tiles.push({
      icon: "🗣️",
      title: "Most persuasive",
      body: `${names(r.mostPersuasive)} · ${r.mostPersuasive[0].points} pt${r.mostPersuasive[0].points === 1 ? "" : "s"}`,
    });
  if (r.mostOpen.length)
    tiles.push({
      icon: "🧠",
      title: "Most open-minded",
      body: `${names(r.mostOpen)} · changed sides ${r.mostOpen[0].points}×`,
    });
  if (r.biggestSwing)
    tiles.push({ icon: "🌪️", title: "Biggest swing", body: `${cardTitle(r.biggestSwing.card)} · ${r.biggestSwing.moved} moved` });
  if (r.closestSplit)
    tiles.push({ icon: "⚖️", title: "Most divided", body: `${cardTitle(r.closestSplit.card)} · ${r.closestSplit.a}–${r.closestSplit.b}` });
  if (r.bestKept) tiles.push({ icon: "💎", title: "Room favorite", body: `${cardTitle(r.bestKept.card)} · ${r.bestKept.percent}% keep` });
  if (r.kept.length) tiles.push({ icon: "🗃️", title: "New house cards", body: `${r.kept.length} added to your house deck` });

  const podium = r.scores.slice(0, 3);
  // Display order: 2nd, 1st, 3rd.
  const order = [podium[1], podium[0], podium[2]].filter(Boolean);
  const heights: Record<number, string> = { 0: "h-40", 1: "h-28", 2: "h-20" };

  return (
    <div className="grid min-h-0 flex-1 grid-cols-[1fr_400px] gap-10 overflow-hidden">
      <Confetti count={90} />
      <div className="flex min-h-0 flex-col gap-6 overflow-auto [scrollbar-width:none]">
        <h1 className="anim-stamp font-display text-7xl font-extrabold">
          {winners.length === 1 ? `${top.name} wins!` : winners.length > 1 ? `It's a ${winners.length}-way tie!` : "That's a wrap!"}
        </h1>
        {top && top.score > 0 && (
          <div className="flex items-end justify-center gap-6 pt-2">
            {order.map((p) => {
              const place = podium.indexOf(p);
              // Tied players share a place number.
              const rank = 1 + r.scores.filter((x) => x.score > p.score).length;
              return (
                <div key={p.id} className="flex w-44 flex-col items-center gap-2">
                  <Avatar
                    player={p}
                    size={place === 0 ? 96 : 72}
                    className="anim-pop"
                    style={{ animationDelay: `${900 + (2 - place) * 300}ms` }}
                  />
                  <span className="anim-rise truncate text-xl font-bold" style={{ animationDelay: `${900 + (2 - place) * 300}ms` }}>
                    {p.name}
                  </span>
                  <div
                    className={`flex w-full origin-bottom items-start justify-center rounded-t-2xl pt-3 font-display text-4xl font-extrabold ${heights[place]}`}
                    style={{
                      background: place === 0 ? "var(--side-a)" : place === 1 ? "var(--side-b)" : "var(--accent)",
                      color: "var(--bg)",
                      animation: `podium-rise 700ms ${(2 - place) * 300}ms cubic-bezier(0.2,0.9,0.3,1.1) both`,
                    }}
                  >
                    {rank}
                  </div>
                </div>
              );
            })}
          </div>
        )}
        <div className="grid grid-cols-2 gap-4 2xl:grid-cols-3">
          {tiles.map((t, i) => (
            <div key={t.title} className="anim-rise panel p-5" style={{ animationDelay: `${1800 + i * 150}ms` }}>
              <div className="text-4xl">{t.icon}</div>
              <div className="mt-2 text-lg font-semibold uppercase tracking-wider text-muted">{t.title}</div>
              <div className="mt-1 text-2xl font-bold">{t.body}</div>
            </div>
          ))}
        </div>
        {r.authors.length > 0 && (
          <div className="anim-rise panel p-5" style={{ animationDelay: `${1800 + tiles.length * 150}ms` }}>
            <h2 className="mb-3 font-display text-2xl font-bold">Who wrote what</h2>
            <ul className="space-y-2 text-xl">
              {r.authors.map((a) => (
                <li key={a.card.id}>
                  <span className="font-bold">{a.author}</span> <span className="text-muted">wrote</span> {cardTitle(a.card)}
                </li>
              ))}
            </ul>
          </div>
        )}
        <p className="text-xl text-muted">
          {r.roundsPlayed} card{r.roundsPlayed === 1 ? "" : "s"} debated. The host can start another game from their phone, no rescanning
          needed.
        </p>
      </div>
      <aside className="panel flex min-h-0 flex-col gap-3 overflow-auto p-6 [scrollbar-width:none]">
        <h2 className="font-display text-3xl font-extrabold">Final scores</h2>
        {r.scores.map((p, i) => (
          <div key={p.id} className="anim-rise flex items-center gap-3" style={{ animationDelay: `${i * 90}ms` }}>
            <span className="w-6 text-xl font-bold text-muted">{i + 1}</span>
            <Avatar player={p} size={44} />
            <div className="min-w-0 flex-1">
              <div className="truncate text-xl font-semibold">{p.name}</div>
              <div className="text-sm text-muted">
                {p.persuasion} persuasion · {p.openness} open
              </div>
            </div>
            <span className="font-display text-3xl font-extrabold">
              <AnimatedNumber value={p.score} from={0} duration={1200} delay={400} />
            </span>
          </div>
        ))}
      </aside>
    </div>
  );
}

function cardTitle(card: { format: string; text?: string; sideA?: string; sideB?: string }) {
  return card.format === "versus" ? `${card.sideA} vs ${card.sideB}` : `“${card.text}”`;
}

function PlayerStrip({ view }: { view: RoomView }) {
  const showDone = ["submit", "opening_vote", "final_vote", "keep"].includes(view.phase);
  return (
    <footer className="flex items-center justify-center gap-5 border-t border-white/10 bg-black/20 px-10 py-4">
      {view.players.map((p) => {
        const done = showDone && p.done;
        return (
          <div key={p.id} className="flex flex-col items-center gap-1" title={p.name}>
            <Avatar
              key={done ? "done" : "waiting"}
              player={p}
              size={52}
              dim={!p.connected || p.spectator}
              badge={done ? <Check /> : null}
              className={done ? "anim-bump" : ""}
            />
            <span className="max-w-24 truncate text-sm font-semibold">
              {p.isHost && "👑 "}
              {p.name}
            </span>
            {view.phase !== "submit" && <span className="text-xs text-muted tabular-nums">{p.score} pts</span>}
          </div>
        );
      })}
    </footer>
  );
}
