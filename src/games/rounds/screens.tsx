"use client";
import { useEffect, useRef, useState } from "react";
import {
  AnswerBox,
  Choice,
  HostBar,
  OptionList,
  SecondsLeft,
  Status, LockedIn, tv } from "@/components/game";
import {
  PhoneRecap,
  RoundPoints,
  TvRecap,
  type Highlight,
} from "@/components/recap";
import { Avatar, TimerRing } from "@/components/ui";
import type { HubView } from "@/lib/hub/view";
import type { SendFn } from "@/games/screens";
import type { Bet, RoundView, Settings } from "./module";
import { PACKS, QUESTION_COUNTS } from "./packs";
const name = (hub: HubView, id: string) =>
  hub.players.find((p) => p.id === id)?.name ?? "A player";
const letter = (i: number) => String.fromCharCode(65 + i);
/** Answer colors so a phone's "B" matches the TV's "B" at a glance. */
const OPTION_COLORS = ["#ff5fa2", "#6e8bff", "#ffb020", "#3ee0a1", "#b57bff", "#4fd1ff"];
const optColor = (i: number) => OPTION_COLORS[i % OPTION_COLORS.length];
function shortPrompt(text: string, max = 56) {
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}
function formatNames(names: string[]) {
  if (names.length <= 2) return names.join(" & ");
  return `${names.slice(0, -1).join(", ")} & ${names[names.length - 1]}`;
}
function roundHighlights(hub: HubView, g: RoundView): Highlight[] {
  const history = g.history ?? [];
  const highlights: Highlight[] = [];
  const activeIds = new Set(hub.players.map((p) => p.id));

  let maxSinglePts = 0;
  const bestEntries: Array<{ id: string; prompt: string }> = [];
  for (const r of history) {
    for (const [id, pts] of Object.entries(r.gains)) {
      if (!activeIds.has(id) || pts <= 0) continue;
      if (pts > maxSinglePts) {
        maxSinglePts = pts;
        bestEntries.length = 0;
        bestEntries.push({ id, prompt: r.prompt });
      } else if (pts === maxSinglePts) {
        bestEntries.push({ id, prompt: r.prompt });
      }
    }
  }
  if (bestEntries.length > 0) {
    const uniqueNames = [...new Set(bestEntries.map((e) => e.id))].map((id) => name(hub, id));
    const uniquePrompts = [...new Set(bestEntries.map((e) => e.prompt))];
    const detail =
      uniquePrompts.length === 1
        ? `+${maxSinglePts} on “${shortPrompt(uniquePrompts[0])}”`
        : `+${maxSinglePts} in a round`;
    highlights.push({
      icon: g.id === "closecall" ? "💰" : g.id === "trivia" ? "⚡" : "🎭",
      title:
        g.id === "closecall"
          ? "Biggest payday"
          : g.id === "trivia"
            ? "Best single question"
            : "Biggest single round",
      body: `${formatNames(uniqueNames)} (${detail})`,
    });
  }

  const hitCounts = new Map<string, number>();
  for (const r of history) {
    for (const [id, pts] of Object.entries(r.gains)) {
      if (!activeIds.has(id) || pts <= 0) continue;
      hitCounts.set(id, (hitCounts.get(id) ?? 0) + 1);
    }
  }
  const topHits = [...hitCounts.entries()].sort((a, b) => b[1] - a[1]);
  if (topHits.length > 0) {
    const maxHits = topHits[0][1];
    const tied = topHits.filter(([, n]) => n === maxHits).map(([id]) => name(hub, id));
    const who =
      tied.length <= 2
        ? tied.join(" & ")
        : `${tied[0]} & ${tied.length - 1} others`;
    highlights.push({
      icon: "🔥",
      title:
        g.id === "trivia"
          ? "Most questions right"
          : g.id === "closecall"
            ? "Steadiest bettor"
            : "Most consistent",
      body: `${who} (${maxHits} of ${history.length} round${history.length === 1 ? "" : "s"})`,
    });
  }

  if (history.length > 0) {
    const roundTotals = history.map((r) => ({
      r,
      total: Object.entries(r.gains).reduce(
        (sum, [id, pts]) => sum + (activeIds.has(id) ? pts : 0),
        0,
      ),
    }));
    const hardest = [...roundTotals].sort((a, b) => a.total - b.total)[0];
    const wildest = [...roundTotals].sort((a, b) => b.total - a.total)[0];
    if (hardest && (hardest.total === 0 || (wildest && hardest.total < wildest.total))) {
      highlights.push({
        icon: "🤯",
        title:
          hardest.total === 0
            ? "Stumped the whole room"
            : g.id === "bluff"
              ? "Toughest word"
              : g.id === "closecall"
                ? "Toughest estimate"
                : "Toughest question",
        body: `“${shortPrompt(hardest.r.prompt)}”`,
      });
    } else if (wildest && wildest.total > 0) {
      highlights.push({
        icon: "🎉",
        title:
          g.id === "bluff"
            ? "Most points on one word"
            : g.id === "closecall"
              ? "Biggest pot"
              : "Highest-scoring question",
        body: `“${shortPrompt(wildest.r.prompt)}” (+${wildest.total} total)`,
      });
    }
  }

  if (highlights.length === 0 || highlights.length % 2 === 1) {
    const totalPts = history.reduce(
      (sum, r) =>
        sum +
        Object.entries(r.gains).reduce(
          (s, [id, pts]) => s + (activeIds.has(id) ? pts : 0),
          0,
        ),
      0,
    );
    highlights.push({
      icon: g.id === "bluff" ? "📖" : g.id === "trivia" ? "🧠" : "🎯",
      title: `${history.length} round${history.length === 1 ? "" : "s"} played`,
      body:
        totalPts > 0
          ? `${totalPts.toLocaleString("en-US")} total points scored`
          : "Ready for a rematch?",
    });
  }

  return highlights;
}
function betsOn(betsBy: RoundView["betsBy"], optionId: string) {
  return Object.entries(betsBy ?? {}).flatMap(([id, bets]) =>
    bets
      .filter((b) => b.option === optionId)
      .map((b) => ({ id, stake: b.stake })),
  );
}
export function RoundTv({
  hub,
  game: g,
  seconds,
  paused,
}: {
  hub: HubView;
  game: RoundView;
  seconds: number;
  paused: boolean;
}) {
  if (g.phase === "recap")
    return (
      <TvRecap
        hub={hub}
        scores={g.scores}
        highlights={roundHighlights(hub, g)}
      />
    );
  if (g.phase === "ready")
    return <ReadyScreen round={g.round} seconds={seconds} paused={paused} />;
  const reveal = g.phase === "reveal";
  const kicker =
    g.id === "bluff"
      ? g.phase === "answer"
        ? "Invent a convincing definition"
        : "Which definition is real?"
      : g.id === "closecall"
        ? g.phase === "answer"
          ? "What's your best estimate?"
          : g.phase === "bet"
            ? "Place your bets"
            : "The answer is in"
        : (PACKS.find((p) => p.id === g.pack)?.name ?? "Trivia Night");
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-5">
      <div className="flex items-start justify-between gap-8">
        <div className="min-w-0 flex-1">
          <p className="game-kicker mb-3">{kicker}</p>
          <h1
            className={`game-title ${g.id === "bluff" ? "italic" : ""} ${g.id === "bluff" && g.phase === "answer" ? "tv-hero-word" : ""}`}
          >
            {g.prompt}
          </h1>
        </div>
        {!reveal && (
          <aside className="shrink-0 text-center">
            <TimerRing
              seconds={seconds}
              total={(g.meta.timerTotal ?? 30000) / 1000}
              paused={paused}
              size={120}
            />
            <p className="mt-3 text-lg text-muted">
              {g.done}/{g.total} locked in
            </p>
          </aside>
        )}
      </div>
      {g.id === "closecall" && reveal && (
        <div className="anim-stamp flex items-baseline gap-4 border-b border-line pb-4">
          <strong className="font-display text-7xl text-good">
            {Number(g.answer).toLocaleString("en-US")}
          </strong>
          <span className="text-2xl text-muted">{g.unit}</span>
        </div>
      )}
      {g.options.length > 0 && (
        <TvOptions
          stage={g.phaseId}
          count={g.options.length}
          big={g.id === "trivia"}
        >
          {g.options.map((o, i) => (
            <div
              key={o.id}
              className={`tv-option anim-rise ${reveal && (o.truth || o.id === g.winningOption) ? "correct" : ""} ${reveal && g.id === "trivia" && !o.truth ? "dim" : ""}`}
              style={{ animationDelay: `${i * 70}ms`, ["--opt" as string]: optColor(i) }}
            >
              <div className="mb-2 flex items-center justify-between gap-3">
                {g.id === "closecall" ? (
                  <span className="game-kicker">{o.odds}:1 payout</span>
                ) : (
                  <span className="opt-badge">{letter(i)}</span>
                )}
                {reveal && (
                  <span className="text-sm font-bold text-good">
                    {o.truth
                      ? g.id === "bluff"
                        ? "✓ REAL DEFINITION"
                        : "✓ CORRECT"
                      : o.id === g.winningOption
                        ? "✓ WINNING ESTIMATE"
                        : g.id === "bluff"
                          ? `${o.votes} fooled`
                          : g.id === "trivia" && o.truth
                            ? "✓ CORRECT"
                            : ""}
                  </span>
                )}
              </div>
              <div className="option-text">{o.label}</div>
              {o.owners.length > 0 && (
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  {o.owners.map((id) => {
                    const p = hub.players.find((p) => p.id === id);
                    return p ? (
                      <span
                        key={id}
                        className="flex items-center gap-2 text-base text-muted"
                      >
                        <Avatar player={p} size={28} />
                        {p.name}
                      </span>
                    ) : null;
                  })}
                </div>
              )}
              {reveal && g.id !== "closecall" && o.pickedBy.length > 0 && (
                <div className="mt-3 flex flex-wrap items-center gap-1.5">
                  <span className="mr-1 text-sm font-semibold uppercase tracking-wider text-muted">
                    {g.id === "bluff" && !o.truth ? "Fooled" : "Picked by"}
                  </span>
                  {o.pickedBy.map((id) => {
                    const p = hub.players.find((p) => p.id === id);
                    return p ? (
                      <span key={id} className="anim-pop" title={p.name}>
                        <Avatar player={p} size={34} />
                      </span>
                    ) : null;
                  })}
                </div>
              )}
              {reveal &&
                g.id === "closecall" &&
                (() => {
                  const bettors = betsOn(g.betsBy, o.id);
                  if (bettors.length === 0) return null;
                  return (
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <span className="mr-1 text-sm font-semibold uppercase tracking-wider text-muted">
                        Bet by
                      </span>
                      {bettors.map(({ id, stake }) => {
                        const p = hub.players.find((x) => x.id === id);
                        return p ? (
                          <span
                            key={id}
                            className="anim-pop flex items-center gap-1 text-sm font-bold text-muted"
                            title={`${p.name} (${stake} chip${stake > 1 ? "s" : ""})`}
                          >
                            <Avatar player={p} size={30} />
                            <span>×{stake}</span>
                          </span>
                        ) : null;
                      })}
                    </div>
                  );
                })()}
            </div>
          ))}
        </TvOptions>
      )}
      {g.phase === "answer" && g.id !== "trivia" && (
        <div className="flex flex-1 flex-col justify-center gap-10 border-t border-line pt-6">
          <LockedIn
            hub={hub}
            doneIds={g.meta.doneIds}
            working={g.id === "bluff" ? "inventing…" : "guessing…"}
          />
          <div className="text-center">
          <p className="text-3xl font-semibold">
            {g.id === "bluff"
              ? "Make it sound like it belongs in the dictionary."
              : "No searching. Just a good guess."}
          </p>
          <p className="mt-3 text-2xl text-muted">
            {g.id === "bluff"
              ? "Write on your phone. The truth will be hidden among your inventions."
              : "Closest without going over wins. Then bet on the estimate you trust."}
          </p>
          </div>
        </div>
      )}
      {reveal && (
        <div className="flex flex-col gap-4 border-t border-line pt-4">
          <p className="text-xl text-muted">{g.explanation}</p>
          <RoundPoints hub={hub} gains={g.gains} />
          {g.id === "trivia" && g.meta.timerTotal !== null && (
            <p className="text-center text-xl font-bold text-ink">
              {paused
                ? "Next question paused"
                : `${g.round >= g.settings.rounds ? "Final scores" : "Next countdown"} in ${seconds}s`}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
function ReadyScreen({
  round,
  seconds,
  paused,
  phone = false,
}: {
  round: number;
  seconds: number | null;
  paused: boolean;
  phone?: boolean;
}) {
  return (
    <div
      className={`flex min-h-0 flex-1 flex-col items-center justify-center gap-5 text-center ${phone ? "py-12" : ""}`}
    >
      <p className="game-kicker">Question {round} · Get ready</p>
      <div
        aria-live="polite"
        className={`font-display font-extrabold tabular-nums text-accent ${phone ? "text-8xl" : "text-[length:clamp(6rem,calc(18*var(--tv-vh)),14rem)]"}`}
      >
        {paused ? "⏸" : Math.max(1, seconds ?? 1)}
      </div>
      <h1 className={phone ? "text-2xl font-bold" : "game-title"}>
        {paused ? "The host paused the countdown" : "Eyes up. Thumbs ready."}
      </h1>
      <p className="text-muted">
        The question appears when the countdown ends.{" "}
        {seconds === 0 && !paused ? "Opening the question…" : ""}
      </p>
    </div>
  );
}

/** A full room should never need someone to scroll the shared TV by hand. */
function TvOptions({
  children,
  stage,
  count,
  big = false,
}: {
  children: React.ReactNode;
  stage: number;
  count: number;
  /** Few short answers: let the cards fill the screen. */
  big?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [overflow, setOverflow] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.scrollTop = 0;
    const measure = () => setOverflow(el.scrollHeight > el.clientHeight + 2);
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    for (const child of el.children) observer.observe(child);
    measure();
    return () => observer.disconnect();
  }, [stage, count]);
  useEffect(() => {
    if (!overflow) return;
    const timer = setInterval(() => {
      const el = ref.current;
      if (!el) return;
      const bottom = el.scrollHeight - el.clientHeight;
      const top =
        el.scrollTop >= bottom - 2
          ? 0
          : Math.min(bottom, el.scrollTop + el.clientHeight * 0.8);
      el.scrollTo({
        top,
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "instant"
          : "smooth",
      });
    }, 8000);
    return () => clearInterval(timer);
  }, [overflow, stage]);
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <div
        ref={ref}
        className={`tv-options flex-1 ${count > 6 ? "tv-options-many" : ""} ${big ? "tv-options-big" : ""}`}
      >
        {children}
      </div>
      {overflow && (
        <p className="text-center text-sm text-muted">
          More answers · This screen scrolls automatically
        </p>
      )}
    </div>
  );
}

export function RoundPhone({
  hub,
  game: g,
  sendGame,
  seconds,
}: {
  hub: HubView;
  game: RoundView;
  sendGame: SendFn;
  seconds: number | null;
}) {
  if (g.phase === "recap")
    return (
      <PhoneRecap
        hub={hub}
        scores={g.scores}
        highlights={roundHighlights(hub, g)}
      />
    );
  const send = (a: unknown) =>
    sendGame({ ...(a as object), phaseId: g.phaseId });
  const isHost = hub.me?.isHost;
  return (
    <>
      {g.phase === "ready" ? (
        <ReadyScreen
          round={g.round}
          seconds={seconds}
          paused={g.meta.pausedMs !== null}
          phone
        />
      ) : (
        <div>
          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold uppercase tracking-wider text-muted">
              {g.id === "bluff"
                ? "The word"
                : g.id === "closecall"
                  ? g.unit
                  : "Your question"}
            </span>
            <SecondsLeft seconds={seconds} paused={g.meta.pausedMs !== null} />
          </div>
          <h1 className="mt-2 font-display text-3xl font-extrabold break-words">
            {g.prompt}
          </h1>
        </div>
      )}
      {g.phase === "ready" ? null : !g.me?.canPlay && g.phase !== "reveal" ? (
        <Status
          emoji="👋"
          title="You're in for the next round"
          body={`Watch ${tv(hub.noTv)} for now.`}
        />
      ) : g.phase === "answer" ? (
        g.id === "trivia" ? (
          <>
            <OptionList
              options={g.options.map((o, i) => ({
                value: o.id,
                label: (
                  <>
                    <span className="opt-badge sm" style={{ ["--opt" as string]: optColor(i) }}>
                      {letter(i)}
                    </span>
                    {o.label}
                  </>
                ),
              }))}
              value={g.me?.choice ?? null}
              onPick={(choice) => send({ type: "vote", choice })}
              disabled={g.me?.choice !== null || g.meta.pausedMs !== null}
            />
            <p className="text-center text-sm text-muted">
              {g.me?.choice !== null
                ? `🔒 Locked in. Watch ${tv(hub.noTv)} for the answer.`
                : g.meta.pausedMs !== null
                  ? "⏸️ The host paused the question."
                  : g.settings.speed
                  ? "Correct answers score 100 points, plus up to 100 for speed."
                  : "Every correct answer scores 100 points."}
            </p>
          </>
        ) : (
          <AnswerBox
            draftKey={`cp.answer.${hub.code}.${hub.gameNumber}.${g.round}.${hub.me?.id}`}
            key={`${g.round}:answer`}
            label={
              g.id === "bluff" ? "Your invented definition" : "Your estimate"
            }
            placeholder={g.id === "bluff" ? "A person who…" : "Enter a number"}
            maxLength={g.id === "bluff" ? 180 : 20}
            multiline={g.id === "bluff"}
            inputMode={g.id === "closecall" ? "decimal" : "text"}
            submitted={g.me?.answer ?? null}
            seconds={seconds}
            paused={g.meta.pausedMs !== null}
            autoSubmit
            canAutoSubmit={g.id === "closecall" ? isCloseCallEstimate : undefined}
            onSubmit={(text) => send({ type: "answer", text })}
          />
        )
      ) : g.phase === "vote" ? (
        <>
          <p className="text-muted">
            Find the real meaning: +2 points. Each person your fake fools earns
            you +1. Matching the real meaning while writing earns +2.
          </p>
          <OptionList
            options={g.options.map((o, i) => ({
              value: o.id,
              label: (
                <>
                  <span className="opt-badge sm" style={{ ["--opt" as string]: optColor(i) }}>
                    {letter(i)}
                  </span>
                  {o.label}
                </>
              ),
              disabled: o.own,
              hint: o.own ? "You wrote this one" : undefined,
            }))}
            value={g.me?.choice ?? null}
            onPick={(choice) => send({ type: "vote", choice })}
          />
          {g.me?.choice !== null && (
            <p className="text-center font-semibold text-good">
              🔒 Vote locked in
            </p>
          )}
        </>
      ) : g.phase === "bet" ? (
        <Betting
          key={`${g.round}:bets`}
          hub={hub}
          game={g}
          send={send}
          seconds={seconds}
          paused={g.meta.pausedMs !== null}
        />
      ) : (
        <>
          <Status
            emoji={(g.me?.gained ?? 0) > 0 ? "✨" : "🎬"}
            title={
              !g.me?.canPlay
                ? "Round reveal"
                : (g.me?.gained ?? 0) > 0
                  ? `+${g.me!.gained} points!`
                  : "No points this round"
            }
            body={
              g.id === "bluff"
                ? `The real meaning: ${g.answer}`
                : g.id === "closecall"
                  ? `The answer: ${Number(g.answer).toLocaleString("en-US")}${g.unit ? ` ${g.unit}` : ""}`
                  : `${g.answer}${g.explanation ? ` — ${g.explanation}` : ""}`
            }
          />
          {g.options.length > 0 && (
            <section
              className="flex flex-col gap-2.5"
              aria-label="Round reveal"
            >
              {g.options.map((o, i) => {
                const winner = Boolean(o.truth || o.id === g.winningOption);
                const dim = g.id === "trivia" && !o.truth;
                const bettors =
                  g.id === "closecall" ? betsOn(g.betsBy, o.id) : [];
                return (
                  <div
                    key={o.id}
                    className={`panel flex flex-col gap-2 p-3 ${winner ? "border-good" : ""} ${dim ? "opacity-60" : ""}`}
                    style={{
                      background: winner
                        ? "color-mix(in oklab, var(--good) 14%, var(--panel))"
                        : undefined,
                    }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      {g.id === "closecall" ? (
                        <span className="text-xs font-bold uppercase tracking-wider text-side-a">
                          {o.odds}:1 payout
                        </span>
                      ) : (
                        <span
                          className="opt-badge sm"
                          style={{ ["--opt" as string]: optColor(i) }}
                        >
                          {letter(i)}
                        </span>
                      )}
                      <span
                        className={`text-xs font-bold ${winner ? "text-good" : "text-muted"}`}
                      >
                        {o.truth
                          ? g.id === "bluff"
                            ? "✓ REAL DEFINITION"
                            : "✓ CORRECT"
                          : o.id === g.winningOption
                            ? "✓ WINNING ESTIMATE"
                            : g.id === "bluff"
                              ? `${o.votes ?? 0} fooled`
                              : ""}
                      </span>
                    </div>
                    <p className="font-display text-lg font-bold break-words">
                      {o.label}
                    </p>
                    {o.owners.length > 0 && (
                      <div className="flex flex-wrap items-center gap-2 text-sm text-muted">
                        <span className="text-xs font-semibold uppercase tracking-wider">
                          {g.id === "bluff"
                            ? o.truth
                              ? "Matched by"
                              : "Written by"
                            : "By"}
                        </span>
                        {o.owners.map((id) => {
                          const p = hub.players.find((x) => x.id === id);
                          return p ? (
                            <span
                              key={id}
                              className="flex items-center gap-1.5 font-medium"
                            >
                              <Avatar player={p} size={22} />
                              {p.name}
                            </span>
                          ) : null;
                        })}
                      </div>
                    )}
                    {g.id === "closecall" &&
                      o.owners.length === 0 &&
                      o.id === "floor" && (
                        <p className="text-xs text-muted">
                          Below every estimate
                        </p>
                      )}
                    {g.id !== "closecall" && o.pickedBy.length > 0 && (
                      <div className="flex flex-wrap items-center gap-2 text-sm text-muted">
                        <span className="text-xs font-semibold uppercase tracking-wider">
                          {g.id === "bluff" && !o.truth
                            ? "Fooled"
                            : "Picked by"}
                        </span>
                        {o.pickedBy.map((id) => {
                          const p = hub.players.find((x) => x.id === id);
                          return p ? (
                            <span
                              key={id}
                              className="flex items-center gap-1.5 font-medium"
                            >
                              <Avatar player={p} size={22} />
                              {p.name}
                            </span>
                          ) : null;
                        })}
                      </div>
                    )}
                    {g.id === "closecall" && bettors.length > 0 && (
                      <div className="flex flex-wrap items-center gap-2 text-sm text-muted">
                        <span className="text-xs font-semibold uppercase tracking-wider">
                          Bet by
                        </span>
                        {bettors.map(({ id, stake }) => {
                          const p = hub.players.find((x) => x.id === id);
                          return p ? (
                            <span
                              key={id}
                              className="flex items-center gap-1.5 font-medium"
                            >
                              <Avatar player={p} size={22} />
                              {p.name}
                              <strong className="text-ink">×{stake}</strong>
                            </span>
                          ) : null;
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </section>
          )}
          <RoundPoints hub={hub} gains={g.gains} compact />
        </>
      )}
      {g.id === "trivia" &&
        g.phase === "reveal" &&
        g.meta.timerTotal !== null && (
          <p className="text-center font-bold">
            {g.meta.pausedMs !== null
              ? "Next question paused"
              : `${g.round >= g.settings.rounds ? "Final scores" : "Next countdown"} in ${seconds ?? 0}s`}
          </p>
        )}
      {isHost && (
        <HostBar
          primary={
            g.phase === "ready"
              ? null
              : {
                  label:
                    g.phase === "reveal"
                      ? g.round >= g.settings.rounds
                        ? "See final scores"
                        : "Next round →"
                      : g.phase === "answer" && g.id !== "trivia"
                        ? "Close answers →"
                        : "Reveal answers →",
                  onClick: () => send({ type: "advance" }),
                  quiet: g.phase !== "reveal",
                }
          }
          timed={g.meta.timerTotal !== null}
          paused={g.meta.pausedMs !== null}
          send={send}
        />
      )}
    </>
  );
}
function isCloseCallEstimate(raw: string): boolean {
  const clean = raw.replace(/[,\s]/g, "");
  return /^\d+(\.\d{1,3})?$/.test(clean) && Number.isFinite(Number(clean)) && Number(clean) <= 1e9;
}

function nextBetChips(old: string[], optionId: string): string[] {
  if (old.length < 2) return [...old, optionId];
  // Both chips already stacked here: tap again to lift one chip off.
  if (old[0] === optionId && old[1] === optionId) return [optionId];
  // One chip here, one elsewhere: move the other chip here to stack both.
  if (old.includes(optionId)) return [optionId, optionId];
  // Neither chip here: move the oldest chip onto the tapped estimate.
  return [old[1], optionId];
}

function Betting({
  hub,
  game: g,
  send,
  seconds,
  paused,
}: {
  hub: HubView;
  game: RoundView;
  send: SendFn;
  seconds: number | null;
  paused: boolean;
}) {
  const [chips, setChips] = useState<string[]>(
    g.me?.bets?.flatMap((b) => Array(b.stake).fill(b.option)) ?? [],
  );
  const [busy, setBusy] = useState(false);
  const autoSent = useRef(false);
  const locked = g.me?.bets !== null;
  const submitBets = async (placed: string[]) => {
    setBusy(true);
    const bets: Bet[] = Array.from(new Set(placed)).map((option) => ({
      option,
      stake: placed.filter((x) => x === option).length,
    }));
    await send({ type: "bet", bets });
    setBusy(false);
  };
  useEffect(() => {
    if (seconds !== null && seconds > 1) {
      autoSent.current = false;
    }
    if (
      paused ||
      locked ||
      busy ||
      autoSent.current ||
      seconds === null ||
      seconds > 1 ||
      chips.length === 0
    )
      return;
    autoSent.current = true;
    void submitBets(chips);
  });
  return (
    <div className="flex flex-col gap-3">
      <p className="text-muted">
        Use two chips. Stack both on one estimate or split them. The closest
        estimate without going over pays out.
      </p>
      <div className="flex justify-center gap-3 py-2">
        {[0, 1].map((i) => (
          <span
            key={i}
            className={`flex h-12 w-12 items-center justify-center rounded-full border-2 font-bold ${chips[i] ? "border-good bg-good/15 text-good" : "border-side-a text-side-a"}`}
          >
            {chips[i] ? "✓" : "●"}
          </span>
        ))}
      </div>
      {!locked && chips.length === 2 && (
        <p className="text-center text-sm text-muted">
          Both chips placed — tap any estimate to move a chip, or lock in.
        </p>
      )}
      {g.options.map((o) => {
        const n = chips.filter((x) => x === o.id).length;
        return (
          <button
            key={o.id}
            disabled={busy || locked}
            className={`flex min-h-16 items-center gap-3 rounded-xl border-2 p-3 text-left ${n ? "border-good bg-good/10" : "border-line bg-panel"}`}
            onClick={() => setChips((old) => nextBetChips(old, o.id))}
          >
            <span className="flex-1">
              <strong className="block text-xl">{o.label}</strong>
              <span className="text-sm text-muted">
                {o.owners.map((id) => name(hub, id)).join(", ") ||
                  "Below every estimate"}
              </span>
            </span>
            <span className="text-sm text-side-a">{o.odds}:1</span>
            {n > 0 && <span className="font-bold text-good">{n} ●</span>}
          </button>
        );
      })}
      {!locked && (
        <>
          <button className="btn btn-ghost" onClick={() => setChips([])}>
            Reset chips
          </button>
          <button
            className="btn btn-primary"
            disabled={busy || chips.length !== 2}
            onClick={() => void submitBets(chips)}
          >
            {busy ? "Placing bets…" : "Lock in my bets"}
          </button>
          <p className="text-center text-sm text-muted">
            Placed chips are sent when time runs out.
          </p>
        </>
      )}
      {locked && (
        <p className="text-center font-bold text-good">
          🔒 Bets placed. Good luck!
        </p>
      )}
    </div>
  );
}
export function RoundSettings({
  hub,
  settings,
  sendHub,
}: {
  hub: HubView;
  settings: unknown;
  sendHub: SendFn;
}) {
  const s = settings as Settings;
  const id = hub.selectedGame;
  const patch = (p: Partial<Settings>) =>
    sendHub({ type: "gameSettings", patch: p });
  return (
    <div className="flex flex-col gap-5">
      <Choice
        label="Rounds"
        value={s.rounds}
        options={[5, 8, 10, 15].map((value) => ({
          value,
          label: String(value),
        }))}
        onChange={(rounds) => patch({ rounds })}
      />
      <Choice
        label={id === "bluff" ? "Writing time" : "Answer time"}
        value={s.seconds}
        options={(id === "bluff" ? [60, 90, 120] : [15, 25, 35, 45, 60]).map(
          (value) => ({ value, label: `${value}s` }),
        )}
        onChange={(seconds) => patch({ seconds })}
      />
      {id === "trivia" && (
        <>
          <fieldset>
            <legend className="mb-2 text-sm font-semibold uppercase tracking-wider text-muted">
              Mix your packs
            </legend>
            <div className="flex flex-wrap gap-2">
              {PACKS.map((p) => (
                <button
                  key={p.id}
                  className="chip"
                  aria-pressed={s.packs.includes(p.id)}
                  onClick={() =>
                    patch({
                      packs: s.packs.includes(p.id)
                        ? s.packs.filter((x) => x !== p.id)
                        : [...s.packs, p.id],
                    })
                  }
                >
                  {p.icon} {p.name} · {QUESTION_COUNTS[p.id]}
                </button>
              ))}
            </div>
          </fieldset>
          <Choice
            label="Question pace"
            value={s.autoNext ?? true}
            options={[
              { value: true, label: "Automatic" },
              { value: false, label: "Host controls" },
            ]}
            onChange={(autoNext) => patch({ autoNext })}
          />
          {(s.autoNext ?? true) && (
            <Choice
              label="Show each answer for"
              value={s.revealSeconds ?? 7}
              options={[5, 7, 10, 15, 20].map((value) => ({
                value,
                label: `${value}s`,
              }))}
              onChange={(revealSeconds) => patch({ revealSeconds })}
            />
          )}
          <Choice
            label="Get-ready countdown"
            value={s.readySeconds ?? 3}
            options={[3, 5, 7, 10].map((value) => ({
              value,
              label: `${value}s`,
            }))}
            onChange={(readySeconds) => patch({ readySeconds })}
          />
          <Choice
            label="Scoring"
            value={s.speed}
            options={[
              { value: true, label: "Speed bonus" },
              { value: false, label: "Relaxed" },
            ]}
            onChange={(speed) => patch({ speed })}
          />
        </>
      )}
    </div>
  );
}
export const roundSummary = (s: Settings) => [
  `${s.rounds} rounds`,
  `${s.seconds}s to answer`,
];
