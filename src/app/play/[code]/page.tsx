"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { Action, Side } from "@/lib/game/types";
import type { RoomView } from "@/lib/game/view";
import { useCountdown, useRoom } from "@/lib/client/useRoom";
import { seats, useStored, type Seat } from "@/lib/client/storage";
import { sfx, unlockAudio } from "@/lib/client/sound";
import { AnimatedNumber, Avatar, CardFace, SideMark, SplitBar, sideLabels } from "@/components/ui";
import { JoinForm } from "./JoinForm";
import { HostLobby } from "./HostLobby";
import { HostReview, SubmitCards } from "./Crowd";

type Send = (a: Action) => Promise<boolean>;

export default function PlayPage() {
  const params = useParams<{ code: string }>();
  const code = params.code.toUpperCase();
  const seat = useStored(() => seats.get(code));
  const [notice, setNotice] = useState<string | undefined>();

  if (seat === undefined) return <main className="min-h-dvh bg-bg" />;
  if (seat === null) {
    return (
      <main className="min-h-dvh bg-bg">
        <JoinForm code={code} notice={notice} />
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
    />
  );
}

function Controller({ code, seat, onLostSeat }: { code: string; seat: Seat; onLostSeat: (msg: string) => void }) {
  const room = useRoom(code, seat.token);
  const { view, error, actionError, clearActionError, offline, send, serverNow } = room;
  const countdown = useCountdown(view, serverNow);

  useEffect(() => {
    if (error?.status === 401) onLostSeat("Your old seat wasn't found, so join again with your name.");
  }, [error, onLostSeat]);

  useEffect(() => {
    if (!actionError) return;
    const t = setTimeout(clearActionError, 4000);
    return () => clearTimeout(t);
  }, [actionError, clearActionError]);

  // Keep the phone awake during play where supported.
  useEffect(() => {
    let lock: WakeLockSentinel | null = null;
    const req = () => navigator.wakeLock?.request("screen").then((l) => (lock = l)).catch(() => {});
    req();
    document.addEventListener("visibilitychange", req);
    return () => {
      document.removeEventListener("visibilitychange", req);
      void lock?.release();
    };
  }, []);

  if (error?.status === 404) {
    return (
      <Shell>
        <div className="flex flex-1 flex-col items-center justify-center gap-4 text-center">
          <div className="text-6xl">🚪</div>
          <h1 className="font-display text-3xl font-bold">Room {code} isn&apos;t open</h1>
          <p className="text-muted">Double-check the code on the big screen. Rooms close after a few idle hours.</p>
          <Link className="btn btn-primary" href="/">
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

  return (
    <Shell>
      <TopBar view={view} />
      {offline && (
        <div role="status" className="mx-4 rounded-xl bg-accent px-4 py-2 text-center font-bold text-black">
          Reconnecting… your seat is saved.
        </div>
      )}
      <div className="flex flex-1 flex-col gap-6 px-4 pt-4 pb-8" onPointerDown={unlockAudio}>
        <div key={`${view.phase}:${view.round?.card.id ?? ""}:${view.gameNumber}`} className="anim-phase flex flex-col gap-6">
          <PlayerScreen view={view} send={send} seconds={countdown?.seconds ?? null} token={seat.token} />
        </div>
        {view.me.isHost && <HostPanel view={view} send={send} />}
        {view.me.isHost && <HostSound view={view} send={send} />}
      </div>
      {actionError && (
        <div
          role="alert"
          className="fixed inset-x-4 bottom-4 z-50 rounded-2xl bg-white px-4 py-3 text-center font-semibold text-bg shadow-2xl"
          onClick={clearActionError}
        >
          {actionError}
        </div>
      )}
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return <main className="mx-auto flex min-h-dvh w-full max-w-lg flex-col bg-bg">{children}</main>;
}

function TopBar({ view }: { view: RoomView }) {
  const me = view.me!;
  return (
    <header className="sticky top-0 z-40 flex items-center gap-3 border-b border-white/10 bg-bg/95 px-4 py-3 backdrop-blur">
      <Avatar player={me} size={40} />
      <div className="min-w-0 flex-1">
        <div className="truncate font-bold">{me.name}</div>
        <div className="text-sm text-muted">
          {me.isHost ? "👑 Host · " : ""}
          <span key={me.score} className="anim-bump inline-block font-semibold text-ink">
            <AnimatedNumber value={me.score} />
          </span>{" "}
          pt{me.score === 1 ? "" : "s"}
        </div>
      </div>
      {view.round && (
        <span className="text-sm text-muted">
          {view.round.number}/{view.round.total}
        </span>
      )}
      <span className="rounded-lg bg-white/10 px-2 py-1 font-display font-bold tracking-widest">{view.code}</span>
    </header>
  );
}

// ---------------------------------------------------------------------------
// What a normal player sees (the host sees this too, above their controls)

function PlayerScreen({ view, send, seconds, token }: { view: RoomView; send: Send; seconds: number | null; token: string }) {
  const me = view.me!;
  const round = view.round;
  const host = view.players.find((p) => p.isHost);

  switch (view.phase) {
    case "lobby":
      if (me.isHost) {
        return (
          <>
            <Status emoji="👑" title="You're the host" body="Set up the game below. You still play like everyone else." />
            <ManagePlayers view={view} send={send} />
            <HostLobby view={view} send={send} token={token} />
          </>
        );
      }
      return (
        <Status
          emoji={me.avatar}
          title="You're in!"
          body={`Waiting for ${host?.name ?? "the host"} to start. Watch the big screen.`}
          waiting
        >
          <PlayerList view={view} />
        </Status>
      );
    case "submit":
      return <SubmitCards view={view} send={send} />;
    case "review":
      return me.isHost ? (
        <HostReview view={view} send={send} />
      ) : (
        <Status emoji="🧐" waiting title="Cards are being reviewed" body={`${host?.name ?? "The host"} is checking everyone's cards. Get ready to debate!`} />
      );
    case "recap":
      return <RecapScreen view={view} />;
  }

  if (!round) return null;
  if (me.spectator && view.phase !== "result") {
    return (
      <Status emoji="🍿" title="You'll jump in on the next card" body="Watch the big screen for now. Feel free to join the debate out loud!" />
    );
  }

  const labels = sideLabels(round.card);
  switch (view.phase) {
    case "opening_vote":
    case "final_vote": {
      const final = view.phase === "final_vote";
      const current = final ? me.finalVote : me.openingVote;
      return (
        <div className="flex flex-col gap-4">
          <CardFace card={round.card} size="phone" />
          <h1 className="font-display text-2xl font-extrabold">
            {final ? "Final vote: did anyone change your mind?" : "Where do you stand?"}
          </h1>
          {final && me.openingVote && (
            <p className="text-muted">
              You first picked <SideMark side={me.openingVote} /> <strong>{labels[me.openingVote]}</strong>. Switching is
              worth a point.
            </p>
          )}
          <VoteButtons labels={labels} current={current} onVote={(side) => send({ type: "vote", phaseId: view.phaseId, side })} />
          <p className="text-center text-sm text-muted" aria-live="polite">
            {current ? (
              <span key={current} className="anim-pop inline-block">
                🔒 <strong className="text-ink">Locked in.</strong> You can still change it{seconds !== null ? ` for ${seconds}s` : ""}.
              </span>
            ) : (
              `${round.voted}/${round.voters} have voted${seconds !== null ? ` · ${seconds}s` : ""}`
            )}
          </p>
          {!final && <QuietControls view={view} send={send} />}
        </div>
      );
    }
    case "split":
      return (
        <Status emoji="👀" title="Look up at the big screen!" body="Here's how the room split.">
          {round.split && <SplitBar a={round.split.a} b={round.split.b} labels={labels} />}
          <QuietControls view={view} send={send} />
        </Status>
      );
    case "discussion":
      return (
        <div className="flex flex-col gap-4">
          <Status
            emoji="🗣️"
            title="Make your case, out loud!"
            body={
              view.pausedRemainingMs !== null
                ? "The clock is paused."
                : `${seconds ?? 0}s left. Convince someone, or let them convince you.`
            }
          />
          {me.openingVote && (
            <p className="panel p-4 text-center text-lg">
              You&apos;re on <SideMark side={me.openingVote} /> <strong>{labels[me.openingVote]}</strong>
            </p>
          )}
          <CardFace card={round.card} size="phone" />
          <QuietControls view={view} send={send} />
        </div>
      );
    case "result":
      return <ResultScreen view={view} />;
    case "keep":
      return <KeepScreen view={view} send={send} />;
  }
  return null;
}

function Status({
  emoji,
  title,
  body,
  waiting = false,
  children,
}: {
  emoji: string;
  title: string;
  body: string;
  /** Adds animated "…" to the title for waiting states. */
  waiting?: boolean;
  children?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-3 py-6 text-center">
      <div className="anim-pop" aria-hidden>
        <div className="anim-bob text-6xl">{emoji}</div>
      </div>
      <h1 className="font-display text-3xl font-extrabold">
        <span className={waiting ? "waiting-dots" : ""}>{title}</span>
      </h1>
      <p className="text-lg text-muted">{body}</p>
      {children && <div className="mt-2 flex w-full flex-col gap-4">{children}</div>}
    </div>
  );
}

function PlayerList({ view }: { view: RoomView }) {
  return (
    <div className="flex flex-wrap justify-center gap-3">
      {view.players.map((p) => (
        <div key={p.id} className="flex items-center gap-2 rounded-full bg-white/5 py-1 pr-3 pl-1">
          <Avatar player={p} size={32} dim={!p.connected} />
          <span className="text-sm font-semibold">
            {p.isHost && "👑 "}
            {p.name}
          </span>
        </div>
      ))}
    </div>
  );
}

function VoteButtons({
  labels,
  current,
  onVote,
}: {
  labels: Record<Side, string>;
  current: Side | null;
  onVote: (s: Side) => void;
}) {
  // Optimistic highlight until the server confirms; it lapses once `current` changes.
  const [pending, setPending] = useState<{ side: Side; was: Side | null } | null>(null);
  const shown = pending && pending.was === current ? pending.side : current;
  const choose = (side: Side) => {
    setPending({ side, was: current });
    if (navigator.vibrate) navigator.vibrate(25);
    sfx.lock();
    onVote(side);
  };
  return (
    <div className="grid grid-cols-1 gap-3" role="group" aria-label="Vote">
      {(["A", "B"] as const).map((side) => {
        const chosen = shown === side;
        const bg = side === "A" ? "var(--side-a)" : "var(--side-b)";
        const ink = side === "A" ? "var(--side-a-ink)" : "var(--side-b-ink)";
        return (
          <button
            key={`${side}:${chosen}`}
            onClick={() => choose(side)}
            aria-pressed={chosen}
            className={`flex min-h-24 items-center gap-4 rounded-3xl border-4 px-5 text-left text-2xl font-extrabold transition-[transform,background-color,color,opacity] duration-200 active:scale-[0.97] ${chosen ? "anim-bump shadow-[0_10px_40px_-10px_var(--glow)]" : ""}`}
            style={{
              background: chosen ? bg : "transparent",
              color: chosen ? ink : bg,
              borderColor: bg,
              opacity: shown && !chosen ? 0.5 : 1,
              ["--glow" as string]: bg,
            }}
          >
            <span className="text-3xl" aria-hidden>
              {side === "A" ? "▲" : "●"}
            </span>
            <span className="flex-1 font-display leading-tight">{labels[side]}</span>
            {chosen && (
              <span className="anim-stamp" aria-label="selected">
                ✓
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/** Discreet skip and report controls. Nobody else sees who used them. */
function QuietControls({ view, send }: { view: RoomView; send: Send }) {
  const me = view.me!;
  return (
    <div className="mt-2 flex justify-center gap-4 text-sm">
      <button
        className="rounded-full px-3 py-2 text-muted underline underline-offset-4 disabled:no-underline"
        disabled={me.skipRequested}
        onClick={() => send({ type: "requestSkip" })}
      >
        {me.skipRequested ? "Skip requested (private)" : "Request skip"}
      </button>
      <button
        className="rounded-full px-3 py-2 text-muted underline underline-offset-4 disabled:no-underline"
        disabled={me.reported}
        onClick={() => send({ type: "report" })}
      >
        {me.reported ? "Reported to host" : "Report card"}
      </button>
    </div>
  );
}

function ResultScreen({ view }: { view: RoomView }) {
  const round = view.round!;
  const r = round.result!;
  const me = view.me!;
  const mine = round.awards.find((a) => a.id === me.id);
  const labels = sideLabels(round.card);
  // Hold the personal result for a beat so it lands with the big-screen reveal.
  const [revealed, setRevealed] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => {
      setRevealed(true);
      if (mine && navigator.vibrate) navigator.vibrate([30, 60, 30]);
    }, 1400);
    return () => clearTimeout(t);
  }, [mine]);

  if (!revealed) return <Status emoji="🥁" title="The results are in" body="Look up at the big screen!" waiting />;

  let title = "No points this round";
  let body = "Nobody joined your side this time.";
  let emoji = "🤷";
  let gained = 0;
  if (mine?.openness) {
    title = "Open mind!";
    body = "You changed sides. That takes guts.";
    emoji = "🧠";
    gained = mine.openness;
  } else if (mine?.persuasion) {
    title = "Persuasion points!";
    body = `Your side won over ${mine.persuasion} ${mine.persuasion === 1 ? "person" : "people"}.`;
    emoji = "🎉";
    gained = mine.persuasion;
  } else if (me.spectator) {
    title = "Ready for the next card";
    body = "You'll be voting from here on.";
    emoji = "🍿";
  } else if (r.movedToA + r.movedToB === 0) {
    body = "Nobody changed their mind.";
    emoji = "🧱";
  }
  return (
    <Status emoji={emoji} title={title} body={body}>
      {gained > 0 && (
        <div className="anim-stamp font-display text-7xl font-extrabold text-good" style={{ animationDelay: "150ms" }}>
          +{gained}
        </div>
      )}
      <div className="panel flex flex-col gap-3 p-4 text-left">
        <div className="text-sm font-semibold uppercase tracking-wider text-muted">Before → after</div>
        <SplitBar a={r.finalA} b={r.finalB} from={{ a: r.openingA, b: r.openingB }} labels={labels} delay={400} />
      </div>
      <p className="text-muted">
        Total score:{" "}
        <strong className="text-ink">
          <AnimatedNumber value={me.score} from={me.score - gained} delay={500} />
        </strong>
      </p>
    </Status>
  );
}

function KeepScreen({ view, send }: { view: RoomView; send: Send }) {
  const k = view.round!.keep!;
  const me = view.me!;
  if (k.resolved) {
    return k.kept ? (
      <Status emoji="💎" title="Kept for the house deck!" body="This card can come back in a future game." />
    ) : (
      <Status emoji="🗑️" title="Card passed" body="It won't be saved." />
    );
  }
  if (me.isAuthor) {
    return <Status emoji="🤫" waiting title="This one's yours!" body="Keep a straight face. The room is deciding whether to keep it." />;
  }
  if (k.hostDecides) {
    return <Status emoji="⚖️" title="Host's call" body="The host decides whether this card joins the house deck." />;
  }
  if (!me.canKeepVote) return <Status emoji="⏳" title="Keep vote in progress" body="Hang tight." />;
  return (
    <div className="flex flex-col gap-4">
      <CardFace card={view.round!.card} size="phone" />
      <h1 className="font-display text-2xl font-extrabold">Keep this card for future games?</h1>
      <div className="grid grid-cols-2 gap-3">
        {[
          { keep: true, label: "💎 Keep" },
          { keep: false, label: "👋 Pass" },
        ].map((o) => (
          <button
            key={`${o.keep}:${me.keepVote === o.keep}`}
            className={`btn min-h-20 text-xl ${me.keepVote === o.keep ? "anim-bump" : ""}`}
            aria-pressed={me.keepVote === o.keep}
            style={me.keepVote === o.keep ? { background: "var(--accent)", color: "#23001a", borderColor: "var(--accent)" } : undefined}
            onClick={() => {
              if (navigator.vibrate) navigator.vibrate(20);
              void send({ type: "keepVote", keep: o.keep });
            }}
          >
            {o.label}
          </button>
        ))}
      </div>
      <p className="text-center text-sm text-muted">
        {me.keepVote !== null ? "🔒 Vote locked. Your choice stays private." : `${k.voted}/${k.eligible} voted`}
      </p>
    </div>
  );
}

function RecapScreen({ view }: { view: RoomView }) {
  const r = view.recap!;
  const me = view.me!;
  const mine = r.scores.find((s) => s.id === me.id);
  const score = mine?.score ?? 0;
  // Ties share a rank.
  const rank = 1 + r.scores.filter((s) => s.score > score).length;
  const tied = r.scores.filter((s) => s.score === score).length > 1;
  const won = rank === 1 && score > 0;
  return (
    <Status
      emoji={won ? (tied ? "🤝" : "🏆") : "🎬"}
      title={won ? (tied ? "You tied for first!" : "You won!") : `You finished ${tied ? "tied for " : ""}#${rank}`}
      body={`${score} points · ${mine?.persuasion ?? 0} persuasion · ${mine?.openness ?? 0} open-minded`}
    >
      {won && !tied && <Buzz />}
      <p className="text-muted">Check the big screen for highlights.</p>
    </Status>
  );
}

function Buzz() {
  useEffect(() => {
    navigator.vibrate?.([40, 80, 40, 80, 120]);
  }, []);
  return null;
}

// ---------------------------------------------------------------------------
// Host controls: compact, contextual, below the host's own player view.

function HostPanel({ view, send }: { view: RoomView; send: Send }) {
  const [more, setMore] = useState(false);
  const [peek, setPeek] = useState(false);
  const round = view.round;
  const pid = view.phaseId;
  const advance = () => send({ type: "advance", phaseId: pid });
  const primary: { label: string; onClick: () => void; disabled?: boolean } | null = (() => {
    switch (view.phase) {
      case "submit": {
        const p = view.submitProgress!;
        return {
          label: p.done < p.total ? `Start review (${p.done}/${p.total} done)` : "Start reviewing cards",
          onClick: () => send({ type: "beginReview", phaseId: pid }),
          disabled: p.submitted === 0,
        };
      }
      case "opening_vote":
        return { label: "Reveal the split now", onClick: advance, disabled: !round?.voted };
      case "split":
        return { label: "Start the debate", onClick: advance };
      case "discussion":
        return { label: "End debate → final vote", onClick: advance };
      case "final_vote":
        return { label: "Reveal results", onClick: advance };
      case "result":
        return {
          label: round?.card.source === "custom" ? "Next: keep vote" : round && round.number >= round.total ? "See the final recap" : "Next card",
          onClick: advance,
        };
      case "keep":
        if (!round?.keep?.resolved) return round?.keep?.hostDecides ? null : { label: "Close keep vote", onClick: advance };
        return { label: round.number >= round.total ? "See the final recap" : "Next card", onClick: advance };
      case "recap":
        return { label: "Play again (same players)", onClick: () => send({ type: "playAgain" }) };
    }
    return null;
  })();

  if (view.phase === "lobby" || view.phase === "review") return null;
  const timed = ["opening_vote", "discussion", "final_vote"].includes(view.phase);
  const inRound = Boolean(round) && ["opening_vote", "split", "discussion", "final_vote"].includes(view.phase);
  const others = view.players.filter((p) => !p.isHost);

  return (
    <section className="panel flex flex-col gap-3 border-side-a/60 p-4" aria-label="Host controls">
      <div className="flex items-center justify-between">
        <h2 className="font-display text-lg font-bold">👑 Host controls</h2>
        {view.host && (view.host.reports > 0 || view.host.skipRequests > 0) && (
          <span className="rounded-full bg-accent/20 px-3 py-1 text-sm font-semibold text-accent">
            {view.host.reports > 0 && `${view.host.reports} report${view.host.reports > 1 ? "s" : ""}`}
            {view.host.reports > 0 && view.host.skipRequests > 0 && " · "}
            {view.host.skipRequests > 0 && `${view.host.skipRequests}/${round?.skipThreshold} skip`}
          </span>
        )}
      </div>

      {primary && (
        <button className="btn btn-primary min-h-16 text-lg" onClick={primary.onClick} disabled={primary.disabled}>
          {primary.label}
        </button>
      )}

      {view.phase === "keep" && round?.keep && (
        <div className="grid grid-cols-2 gap-2">
          {!round.keep.resolved && round.keep.hostDecides ? (
            <>
              <button className="btn" onClick={() => send({ type: "hostKeep", keep: true })}>
                💎 Keep it
              </button>
              <button className="btn" onClick={() => send({ type: "hostKeep", keep: false })}>
                🗑️ Toss it
              </button>
            </>
          ) : round.keep.resolved && round.keep.kept ? (
            <button className="btn btn-danger col-span-2" onClick={() => send({ type: "hostKeep", keep: false })}>
              Don&apos;t save this card
            </button>
          ) : null}
        </div>
      )}

      {timed && (
        <div className="grid grid-cols-2 gap-2">
          {view.pausedRemainingMs !== null ? (
            <button className="btn" onClick={() => send({ type: "resume" })}>
              ▶️ Resume
            </button>
          ) : (
            <button className="btn" onClick={() => send({ type: "pause" })}>
              ⏸️ Pause
            </button>
          )}
          <button className="btn" onClick={() => send({ type: "addTime", seconds: view.phase === "discussion" ? 30 : 15 })}>
            ⏱️ +{view.phase === "discussion" ? 30 : 15}s
          </button>
        </div>
      )}

      {view.phase !== "recap" && (
        <button className="btn btn-ghost" aria-expanded={more} onClick={() => setMore(!more)}>
          {more ? "Fewer options ▲" : "More options ▼"}
        </button>
      )}
      {view.phase === "recap" && (
        <button className="btn btn-ghost" onClick={() => setMore(!more)} aria-expanded={more}>
          {more ? "Fewer options ▲" : "Pass host ▼"}
        </button>
      )}

      {more && (
        <div className="flex flex-col gap-3 border-t border-white/10 pt-3">
          {inRound && (
            <button
              className="btn"
              onClick={() => {
                send({ type: "skip", phaseId: pid });
                setMore(false);
              }}
            >
              ⏭️ Skip this card (no penalty)
            </button>
          )}
          {view.host?.nextCard && view.phase !== "recap" && (
            <div>
              <button className="btn w-full" onClick={() => setPeek(!peek)}>
                {peek ? "Hide next card" : "👁️ Peek at the next card"}
              </button>
              {peek && (
                <div className="mt-2">
                  <CardFace card={view.host.nextCard} size="phone" />
                </div>
              )}
            </div>
          )}
          {others.length > 0 && <ManagePlayers view={view} send={send} />}
          {view.phase !== "recap" && (
            <button
              className="btn btn-danger"
              onClick={() => confirm("End the game now and show the recap?") && send({ type: "endGame" })}
            >
              End game
            </button>
          )}
        </div>
      )}
    </section>
  );
}

/** The TV is hands-off, so its speakers are controlled from here. */
function HostSound({ view, send }: { view: RoomView; send: Send }) {
  const [open, setOpen] = useState(false);
  return (
    <section className="panel p-4" aria-label="TV sound">
      <button className="flex w-full items-center justify-between font-display text-lg font-bold" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span>{view.sound.muted ? "🔇" : "🔊"} TV sound</span>
        <span className="text-sm font-normal text-muted">{open ? "Hide ▲" : "Adjust ▼"}</span>
      </button>
      {open && <SoundSliders initial={view.sound} send={send} />}
    </section>
  );
}

function SoundSliders({ initial, send }: { initial: RoomView["sound"]; send: Send }) {
  const [sound, setLocal] = useState(initial);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const update = (patch: Partial<RoomView["sound"]>) => {
    const next = { ...sound, ...patch };
    setLocal(next);
    if (timer.current) clearTimeout(timer.current);
    // Sliders fire constantly while dragging; send the settled value.
    timer.current = setTimeout(() => void send({ type: "sound", patch: next }), 200);
  };
  return (
    <div className="anim-rise mt-4 flex flex-col gap-4">
      {(
        [
          ["music", "🎵 Music"],
          ["sfx", "🔔 Effects"],
        ] as const
      ).map(([key, label]) => (
        <label key={key} className="flex flex-col gap-2">
          <span className="flex justify-between font-semibold">
            {label} <span className="text-muted">{Math.round(sound[key] * 100)}%</span>
          </span>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={sound[key]}
            disabled={sound.muted}
            className="h-8 accent-[var(--accent)]"
            onChange={(e) => update({ [key]: Number(e.target.value) })}
          />
        </label>
      ))}
      <button className="btn" onClick={() => update({ muted: !sound.muted })}>
        {sound.muted ? "🔊 Unmute the TV" : "🔇 Mute the TV"}
      </button>
    </div>
  );
}

/** Host tools for people: hand over host, or remove someone who left. */
function ManagePlayers({ view, send }: { view: RoomView; send: Send }) {
  const others = view.players.filter((p) => !p.isHost);
  if (others.length === 0) return null;
  const offline = others.filter((p) => !p.connected).length;
  return (
    <section className="panel flex flex-col gap-3 p-4" aria-label="Players">
      <div className="flex items-center justify-between">
        <h2 className="font-display text-lg font-bold">👥 Players</h2>
        {offline > 0 && <span className="text-sm text-muted">{offline} offline</span>}
      </div>
      {others.map((p) => (
        <div key={p.id} className="flex items-center gap-3">
          <Avatar player={p} size={36} dim={!p.connected} />
          <div className="min-w-0 flex-1">
            <div className="truncate font-semibold">{p.name}</div>
            <div className={`text-xs ${p.connected ? "text-good" : "text-muted"}`}>{p.connected ? "Connected" : "Offline"}</div>
          </div>
          <button
            className="btn min-h-11 px-3 py-1 text-sm"
            onClick={() => confirm(`Make ${p.name} the host? You'll become a regular player.`) && send({ type: "passHost", playerId: p.id })}
          >
            👑 Make host
          </button>
          <button
            className="btn btn-danger min-h-11 px-3 py-1 text-sm"
            aria-label={`Remove ${p.name}`}
            onClick={() => confirm(`Remove ${p.name} from the room?`) && send({ type: "removePlayer", playerId: p.id })}
          >
            Remove
          </button>
        </div>
      ))}
    </section>
  );
}

