"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { DECK_NAMES } from "@/content";
import { KEEP_MS, TIMER_PRESETS } from "@/lib/game/engine";
import type { RoomView } from "@/lib/game/view";
import { useCountdown, useRoom } from "@/lib/client/useRoom";
import { displays, useStored } from "@/lib/client/storage";
import { audioReady, setSound, sfx, soundSettings, unlockAudio } from "@/lib/client/sound";
import { Avatar, CardFace, Confetti, deckInfo, Logo, QR, SideMark, SplitBar, TimerRing, sideLabels } from "@/components/ui";

export default function TvPage() {
  const { code } = useParams<{ code: string }>();
  const token = useStored(() => displays.get(code));

  if (token === undefined) return <main className="stage min-h-dvh" />;
  if (token === null) {
    return (
      <Centered>
        <h1 className="font-display text-5xl font-bold">This screen isn&apos;t hosting room {code}</h1>
        <p className="mt-4 text-xl text-muted">
          Players join at <strong>/play/{code}</strong>. To host a new game here, create a room.
        </p>
        <Link className="btn btn-primary mt-8 text-xl" href="/">
          Create a room
        </Link>
      </Centered>
    );
  }
  return <Display code={code} token={token} />;
}

function Centered({ children }: { children: React.ReactNode }) {
  return (
    <main className="stage flex min-h-dvh flex-col items-center justify-center p-10 text-center">{children}</main>
  );
}

function Display({ code, token }: { code: string; token: string }) {
  const { view, error, offline, serverNow, joinOrigin } = useRoom(code, token);
  const countdown = useCountdown(view, serverNow);
  useSoundCues(view, countdown?.seconds ?? null);

  if (error?.status === 404) {
    return (
      <Centered>
        <h1 className="font-display text-5xl font-bold">Room {code} has ended</h1>
        <p className="mt-4 text-xl text-muted">Rooms close after a few hours without activity.</p>
        <Link className="btn btn-primary mt-8 text-xl" href="/">
          Start a new room
        </Link>
      </Centered>
    );
  }
  if (!view) {
    return (
      <Centered>
        <Logo className="anim-float text-8xl" />
        <p className="mt-6 text-xl text-muted">{error ? error.message : "Opening the room…"}</p>
      </Centered>
    );
  }

  const joinUrl = `${joinOrigin ?? (typeof window !== "undefined" ? window.location.origin : "")}/play/${code}`;
  const accent = view.round ? deckInfo(view.round.card.source === "builtin" ? view.round.card.deck : view.round.card.source).accent : undefined;

  return (
    <main className="stage flex h-dvh flex-col overflow-hidden" style={{ ["--deck-accent" as string]: accent }}>
      <Header view={view} joinUrl={joinUrl} />
      {offline && (
        <div role="status" className="bg-accent/90 px-6 py-2 text-center font-bold text-black">
          Reconnecting to the room…
        </div>
      )}
      <section className="flex min-h-0 flex-1 flex-col px-10 pb-6">
        <Phase view={view} joinUrl={joinUrl} seconds={countdown?.seconds ?? 0} paused={countdown?.paused ?? false} />
      </section>
      {!["lobby", "result", "recap"].includes(view.phase) && <PlayerStrip view={view} />}
    </main>
  );
}

function Header({ view, joinUrl }: { view: RoomView; joinUrl: string }) {
  const [sound, setSoundState] = useState(soundSettings);
  const [ready, setReady] = useState(true);
  useEffect(() => {
    const t = setInterval(() => setReady(audioReady()), 1000);
    return () => clearInterval(t);
  }, []);
  const host = view.players.find((p) => p.isHost);
  return (
    <header className="flex items-center gap-6 px-10 py-5">
      <Logo className="text-4xl" />
      {view.phase !== "lobby" && (
        <div className="text-lg text-muted">
          Join at <span className="font-semibold text-ink">{joinUrl.replace(/^https?:\/\//, "")}</span>
        </div>
      )}
      <div className="ml-auto flex items-center gap-4">
        {view.round && (
          <span className="rounded-full bg-white/10 px-4 py-2 text-lg font-bold">
            Card {view.round.number} of {view.round.total}
          </span>
        )}
        {host && view.phase !== "lobby" && (
          <span className="text-lg text-muted">
            👑 {host.name}
            {!host.connected && " (reconnecting)"}
          </span>
        )}
        {!ready && !sound.muted ? (
          <button className="btn" onClick={() => (unlockAudio(), setReady(true))}>
            🔈 Enable sound
          </button>
        ) : (
          <div className="flex items-center gap-2">
            <button
              className="btn btn-ghost min-h-0 px-3 py-2"
              aria-label={sound.muted ? "Unmute" : "Mute"}
              onClick={() => {
                unlockAudio();
                const next = { ...sound, muted: !sound.muted };
                setSound(next);
                setSoundState(next);
              }}
            >
              {sound.muted ? "🔇" : "🔊"}
            </button>
            {!sound.muted && (
              <input
                type="range"
                min={0}
                max={1}
                step={0.1}
                value={sound.volume}
                aria-label="Volume"
                className="w-24 accent-[var(--accent)]"
                onChange={(e) => {
                  const next = { ...sound, volume: Number(e.target.value) };
                  setSound(next);
                  setSoundState(next);
                }}
              />
            )}
          </div>
        )}
        <span className="rounded-xl bg-white px-4 py-2 font-display text-3xl font-extrabold tracking-[0.2em] text-bg">
          {view.code}
        </span>
      </div>
    </header>
  );
}

function useSoundCues(view: RoomView | null, seconds: number | null) {
  const lastPhase = useRef<string | null>(null);
  const lastSecond = useRef<number | null>(null);
  const lastPlayers = useRef(0);
  useEffect(() => {
    if (!view) return;
    const key = `${view.phase}:${view.phaseId}`;
    if (lastPhase.current && lastPhase.current !== key) {
      if (view.phase === "opening_vote" || view.phase === "split") sfx.reveal();
      if (view.phase === "result") {
        const r = view.round?.result;
        if (r && r.movedToA + r.movedToB > 0) sfx.sting();
        else sfx.reveal();
      }
      if (view.phase === "keep" && view.round?.keep?.resolved && view.round.keep.kept) sfx.sting();
    }
    lastPhase.current = key;
    if (view.players.length > lastPlayers.current && lastPlayers.current > 0) sfx.join();
    lastPlayers.current = view.players.length;
  }, [view]);
  useEffect(() => {
    if (seconds === null || seconds === lastSecond.current) return;
    lastSecond.current = seconds;
    if (!view || view.pausedRemainingMs !== null) return;
    if (!["opening_vote", "discussion", "final_vote"].includes(view.phase)) return;
    if (seconds > 0 && seconds <= 5) sfx.urgent();
    else if (view.phase === "discussion" && seconds === 10) sfx.tick();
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
          <div className="anim-float text-8xl">🧐</div>
          <h1 className="mt-6 font-display text-6xl font-extrabold">{host?.name ?? "The host"} is reviewing the cards</h1>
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
        <div className="anim-pop" key={round.card.id}>
          {round.number === 1 && !final && <ComfortNote />}
          <CardFace card={round.card} />
        </div>
        <aside className="flex flex-col items-center gap-6 text-center">
          <h2 className="font-display text-4xl font-extrabold">{final ? "Final vote!" : "Vote in secret"}</h2>
          <p className="max-w-xs text-xl text-muted">
            {final ? "Stay put or switch sides. It's on your phone." : "Pick a side on your phone."}
          </p>
          <TimerRing seconds={seconds} total={final ? t.final : t.opening} paused={paused} />
          <p className="text-3xl font-bold tabular-nums">
            {round.voted} / {round.voters} locked in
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
          <h1 className="anim-pop mt-12 font-display text-7xl font-extrabold">{headline}</h1>
          <div className="mt-10">
            <SplitBar a={s.a} b={s.b} labels={labels} big />
          </div>
          <p className="mt-8 text-2xl text-muted">Debate starts in {Math.max(0, seconds)}…</p>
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
            <SplitBar a={s.a} b={s.b} labels={labels} big />
          </div>
        </div>
        <aside className="flex flex-col items-center gap-6 text-center">
          <h2 className="font-display text-5xl font-extrabold">Make your case!</h2>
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
    <p className="mb-6 rounded-2xl bg-white/5 px-6 py-4 text-xl text-muted">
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
        <QR value={joinUrl} size={340} />
        <p className="text-2xl font-bold">Scan to join</p>
        <p className="text-xl text-muted">
          or go to <span className="font-semibold text-ink">{joinUrl.replace(/^https?:\/\//, "").replace(/\/play\/.*/, "")}</span>
          <br />
          and enter
        </p>
        <span className="rounded-2xl bg-white px-8 py-3 font-display text-7xl font-extrabold tracking-[0.25em] text-bg">
          {view.code}
        </span>
      </div>
      <div className="flex min-h-0 flex-col gap-6">
        <h1 className="font-display text-6xl font-extrabold">
          {view.players.length === 0 ? "Waiting for players…" : `${view.players.length} in the room`}
        </h1>
        {view.players.length === 0 ? (
          <p className="text-2xl text-muted">The first person to join becomes the host and runs the game from their phone.</p>
        ) : (
          <div className="grid grid-cols-2 gap-4 xl:grid-cols-3">
            {view.players.map((p) => (
              <div key={p.id} className="anim-pop panel flex items-center gap-4 p-4">
                <Avatar player={p} size={64} dim={!p.connected} />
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
      <div className="anim-float text-8xl">✍️</div>
      <h1 className="mt-6 font-display text-6xl font-extrabold">Write your cards</h1>
      <p className="mt-4 text-2xl text-muted">
        {p.perPlayer} {format === "versus" ? "matchup" : format === "position" ? "statement" : "card"}
        {p.perPlayer > 1 ? "s" : ""} each{topic ? ` about “${topic}”` : ""}. They play anonymously.
      </p>
      <div className="mt-10 flex flex-wrap justify-center gap-6">
        {view.players.map((pl) => (
          <div key={pl.id} className="flex flex-col items-center gap-2">
            <Avatar player={pl} size={80} dim={!pl.done} badge={pl.done ? <Check /> : null} />
            <span className="text-lg font-semibold">{pl.name}</span>
          </div>
        ))}
      </div>
      <p className="mt-8 text-3xl font-bold">
        {p.done} of {p.total} finished
      </p>
    </Middle>
  );
}

function Check() {
  return (
    <span className="flex h-7 w-7 items-center justify-center rounded-full bg-good text-sm font-black text-black" aria-label="done">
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
  const sorted = [...view.players].filter((p) => !p.spectator).sort((a, b) => b.score - a.score);
  return (
    <div className="grid min-h-0 flex-1 grid-cols-[1fr_380px] gap-10">
      {moved > 0 && <Confetti />}
      <div className="flex min-h-0 flex-col justify-center gap-6">
        <h1 className="anim-pop font-display text-[min(4.5vw,7vh)] leading-none font-extrabold">{headline}</h1>
        {round.card.author && <p className="text-2xl text-muted">Card written by {round.card.author}</p>}
        <div className="panel flex flex-col gap-4 p-6">
          <div>
            <div className="mb-2 text-lg font-semibold uppercase tracking-wider text-muted">Before</div>
            <SplitBar a={r.openingA} b={r.openingB} labels={labels} big />
          </div>
          <div>
            <div className="mb-2 text-lg font-semibold uppercase tracking-wider text-muted">After</div>
            <SplitBar a={r.finalA} b={r.finalB} labels={labels} big />
          </div>
          {moved > 0 && (
            <div className="flex gap-8 text-2xl font-bold">
              {r.movedToA > 0 && (
                <span className="text-side-a">
                  <SideMark side="A" /> +{r.movedToA} to {labels.A}
                </span>
              )}
              {r.movedToB > 0 && (
                <span className="text-side-b">
                  <SideMark side="B" /> +{r.movedToB} to {labels.B}
                </span>
              )}
            </div>
          )}
        </div>
        {round.awards.length > 0 && (
          <div className="flex flex-wrap gap-3">
            {round.awards.map((a) =>
              byId[a.id] ? (
                <div key={a.id} className="anim-rise flex items-center gap-3 rounded-2xl bg-white/5 px-3 py-2">
                  <Avatar player={byId[a.id]} size={36} />
                  <div>
                    <div className="font-bold">{byId[a.id].name}</div>
                    <div className="text-muted">
                      {a.persuasion > 0 && `+${a.persuasion} persuasion`}
                      {a.openness > 0 && "+1 open mind 🧠"}
                    </div>
                  </div>
                </div>
              ) : null,
            )}
          </div>
        )}
      </div>
      <Scoreboard players={sorted} />
    </div>
  );
}

function Scoreboard({ players }: { players: RoomView["players"] }) {
  return (
    <aside className="panel flex min-h-0 flex-col gap-3 overflow-hidden p-6">
      <h2 className="font-display text-3xl font-extrabold">Scores</h2>
      {players.map((p, i) => (
        <div key={p.id} className="flex items-center gap-3">
          <span className="w-6 text-xl font-bold text-muted">{i + 1}</span>
          <Avatar player={p} size={40} />
          <span className="flex-1 truncate text-xl font-semibold">{p.name}</span>
          <span className="font-display text-3xl font-extrabold tabular-nums">{p.score}</span>
        </div>
      ))}
    </aside>
  );
}

function Keep({ view, seconds }: { view: RoomView; seconds: number }) {
  const round = view.round!;
  const k = round.keep!;
  return (
    <Middle>
      {k.resolved && k.kept && <Confetti />}
      <div className="w-full max-w-5xl">
        <CardFace card={round.card} />
        {!k.resolved ? (
          <>
            <h1 className="mt-10 font-display text-6xl font-extrabold">Keep this card for your house deck?</h1>
            <p className="mt-4 text-2xl text-muted">
              {k.hostDecides
                ? "The host decides this one."
                : `${k.voted} of ${k.eligible} voted · ${Math.max(0, seconds)}s left of ${KEEP_MS / 1000}`}
            </p>
          </>
        ) : k.kept ? (
          <h1 className="anim-pop mt-10 font-display text-7xl font-extrabold text-good">Kept! Added to the house deck 🎉</h1>
        ) : (
          <h1 className="anim-pop mt-10 font-display text-6xl font-extrabold text-muted">Passed. Into the shredder it goes.</h1>
        )}
        {k.resolved && !k.hostDecides && k.yes + k.no > 0 && (
          <p className="mt-4 text-2xl text-muted">
            {Math.round((k.yes / (k.yes + k.no)) * 100)}% voted to keep
          </p>
        )}
      </div>
    </Middle>
  );
}

function Recap({ view }: { view: RoomView }) {
  const r = view.recap!;
  const top = r.scores[0];
  const tiles: { icon: string; title: string; body: string }[] = [];
  if (r.mostPersuasive.length)
    tiles.push({
      icon: "🗣️",
      title: "Most persuasive",
      body: `${r.mostPersuasive.map((x) => x.name).join(" & ")} · ${r.mostPersuasive[0].points} pts`,
    });
  if (r.mostOpen.length)
    tiles.push({
      icon: "🧠",
      title: "Most open-minded",
      body: `${r.mostOpen.map((x) => x.name).join(" & ")} · changed sides ${r.mostOpen[0].points}×`,
    });
  if (r.biggestSwing)
    tiles.push({ icon: "🌪️", title: "Biggest swing", body: `${cardTitle(r.biggestSwing.card)} · ${r.biggestSwing.moved} moved` });
  if (r.closestSplit)
    tiles.push({ icon: "⚖️", title: "Most divided", body: `${cardTitle(r.closestSplit.card)} · ${r.closestSplit.a}–${r.closestSplit.b}` });
  if (r.bestKept) tiles.push({ icon: "💎", title: "Room favorite", body: `${cardTitle(r.bestKept.card)} · ${r.bestKept.percent}% keep` });
  if (r.kept.length) tiles.push({ icon: "🗃️", title: "New house cards", body: `${r.kept.length} added to your house deck` });

  return (
    <div className="grid min-h-0 flex-1 grid-cols-[1fr_400px] gap-10 overflow-hidden">
      <Confetti count={90} />
      <div className="flex min-h-0 flex-col gap-6 overflow-auto">
        <h1 className="anim-pop font-display text-7xl font-extrabold">
          {top && top.score > 0 ? `${top.avatar} ${top.name} wins!` : "That's a wrap!"}
        </h1>
        <p className="text-2xl text-muted">
          {r.roundsPlayed} card{r.roundsPlayed === 1 ? "" : "s"} debated. The host can start another game from their phone, no rescanning needed.
        </p>
        <div className="grid grid-cols-2 gap-4">
          {tiles.map((t, i) => (
            <div key={t.title} className="anim-rise panel p-5" style={{ animationDelay: `${i * 120}ms` }}>
              <div className="text-4xl">{t.icon}</div>
              <div className="mt-2 text-lg font-semibold uppercase tracking-wider text-muted">{t.title}</div>
              <div className="mt-1 text-2xl font-bold">{t.body}</div>
            </div>
          ))}
        </div>
        {r.authors.length > 0 && (
          <div className="panel p-5">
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
      </div>
      <aside className="panel flex min-h-0 flex-col gap-3 overflow-auto p-6">
        <h2 className="font-display text-3xl font-extrabold">Final scores</h2>
        {r.scores.map((p, i) => (
          <div key={p.id} className="flex items-center gap-3">
            <span className="w-6 text-xl font-bold text-muted">{i + 1}</span>
            <Avatar player={p} size={44} />
            <div className="min-w-0 flex-1">
              <div className="truncate text-xl font-semibold">{p.name}</div>
              <div className="text-sm text-muted">
                {p.persuasion} persuasion · {p.openness} open
              </div>
            </div>
            <span className="font-display text-3xl font-extrabold tabular-nums">{p.score}</span>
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
      {view.players.map((p) => (
        <div key={p.id} className="flex flex-col items-center gap-1" title={p.name}>
          <Avatar player={p} size={52} dim={!p.connected || p.spectator} badge={showDone && p.done ? <Check /> : null} />
          <span className="max-w-24 truncate text-sm font-semibold">
            {p.isHost && "👑 "}
            {p.name}
          </span>
          {view.phase !== "submit" && <span className="text-xs text-muted tabular-nums">{p.score} pts</span>}
        </div>
      ))}
    </footer>
  );
}
