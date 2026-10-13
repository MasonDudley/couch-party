"use client";

// Sway's screens on each player's phone (and the host's round controls).

import { useEffect, useState } from "react";
import type { HubView } from "@/lib/hub/view";
import { sfx } from "@/lib/client/sound";
import { AnimatedNumber, CardFace, SideMark, SplitBar, sideLabels } from "@/components/ui";
import { Buzz, Status, tv } from "@/components/game";
import { HostReview, SubmitCards } from "./Crowd";
import { toRoomView, type RoomView } from "./adapter";
import type { Side, SwayAction } from "./types";
import type { SwayView } from "./view";

type Send = (a: SwayAction) => Promise<boolean>;

export function SwayPhone({
  hub,
  game,
  sendGame,
  seconds,
}: {
  hub: HubView;
  game: SwayView;
  sendGame: (a: unknown) => Promise<boolean>;
  seconds: number | null;
}) {
  const view = toRoomView(hub, game);
  const send = sendGame as Send;
  return (
    <>
      <PlayerScreen view={view} send={send} seconds={seconds} />
      {view.me?.isHost && <HostPanel view={view} send={send} />}
    </>
  );
}

/** Extra Host-menu items while Sway is running. */
export function SwayHostMenuSection({ hub, game, sendGame, onClose }: { hub: HubView; game: SwayView; sendGame: (a: unknown) => Promise<boolean>; onClose: () => void }) {
  const [peek, setPeek] = useState(false);
  const view = toRoomView(hub, game);
  const inRound = Boolean(view.round) && ["opening_vote", "split", "discussion", "final_vote"].includes(view.phase);
  if (!inRound && !view.host?.nextCard) return null;
  return (
    <section className="flex flex-col gap-3">
      <h3 className="text-sm font-semibold uppercase tracking-wider text-muted">This card</h3>
      {view.host && (view.host.reports > 0 || view.host.skipRequests > 0) && (
        <p className="rounded-2xl bg-accent/15 px-4 py-3 text-accent">
          {view.host.reports > 0 && `🚩 ${view.host.reports} player${view.host.reports > 1 ? "s" : ""} reported this card. `}
          {view.host.skipRequests > 0 && `⏭️ ${view.host.skipRequests} of ${view.round?.skipThreshold} skip requests. `}
        </p>
      )}
      {inRound && (
        <button
          className="btn"
          onClick={() => {
            void sendGame({ type: "skip", phaseId: view.phaseId });
            onClose();
          }}
        >
          ⏭️ Skip this card (no penalty)
        </button>
      )}
      {view.host?.nextCard && (
        <>
          <button className="btn" onClick={() => setPeek(!peek)}>
            {peek ? "Hide next card" : "👁️ Peek at the next card"}
          </button>
          {peek && <CardFace card={view.host.nextCard} size="phone" />}
        </>
      )}
    </section>
  );
}

/** Whether Sway wants the host's attention (reports or skip requests). */
export function swayNeedsAttention(game: SwayView) {
  return Boolean(game.host && (game.host.reports > 0 || game.host.skipRequests > 0));
}

function PlayerScreen({ view, send, seconds }: { view: RoomView; send: Send; seconds: number | null }) {
  const me = view.me!;
  const round = view.round;
  const host = view.players.find((p) => p.isHost);

  switch (view.phase) {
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
      <Status emoji="🍿" title="You'll jump in on the next card" body={`Watch ${tv()} for now. Feel free to join the debate out loud!`} />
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
        <Status emoji="👀" title={`Look at ${tv()}!`} body="Here's how the room split.">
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

  if (!revealed) return <Status emoji="🥁" title="The results are in" body={`Look at ${tv()}!`} waiting />;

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
  if (me.isAuthor && view.settings.authorReveal !== "never") {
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
      <p className="text-muted">Check {tv()} for highlights.</p>
    </Status>
  );
}

function HostPanel({ view, send }: { view: RoomView; send: Send }) {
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
    }
    return null;
  })();

  if (view.phase === "review" || view.phase === "recap") return null;
  const timed = ["opening_vote", "discussion", "final_vote"].includes(view.phase);

  return (
    <section className="flex flex-col gap-2" aria-label="Host controls">

      {primary && (
        <button className="btn btn-primary min-h-16 text-lg" onClick={primary.onClick} disabled={primary.disabled}>
          {primary.label}
        </button>
      )}

      {view.phase === "keep" && round?.keep && (
        <div className="grid grid-cols-2 gap-2">
          {!round.keep.resolved && round.keep.hostDecides ? (
            <>
              <button className="btn" onClick={() => send({ type: "hostKeep", keep: true, phaseId: pid })}>
                💎 Keep it
              </button>
              <button className="btn" onClick={() => send({ type: "hostKeep", keep: false, phaseId: pid })}>
                🗑️ Toss it
              </button>
            </>
          ) : round.keep.resolved && round.keep.kept ? (
            <button className="btn btn-danger col-span-2" onClick={() => send({ type: "hostKeep", keep: false, phaseId: pid })}>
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

    </section>
  );
}
