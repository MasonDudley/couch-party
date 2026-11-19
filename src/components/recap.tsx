"use client";

// Shared end-of-game screens: a podium and final scores on the TV, and a
// tie-aware "you finished #N" on each phone.

import type { HubView } from "@/lib/hub/view";
import { AnimatedNumber, Avatar, Confetti } from "@/components/ui";
import { Buzz, Status } from "@/components/game";

export interface Highlight {
  icon: string;
  title: string;
  body: string;
}

interface Ranked {
  id: string;
  name: string;
  avatar: string;
  color: string;
  score: number;
}

export function rank(hub: HubView, scores: Record<string, number>): Ranked[] {
  return hub.players
    .map((p) => ({
      id: p.id,
      name: p.name,
      avatar: p.avatar,
      color: p.color,
      score: scores[p.id] ?? 0,
    }))
    .sort((a, b) => b.score - a.score);
}

function resolveWinners(eligible: Ranked[], winnerIds?: string[]): Ranked[] {
  const explicit = winnerIds
    ? eligible.filter((p) => winnerIds.includes(p.id))
    : [];
  if (explicit.length > 0) return explicit;
  const top = eligible[0];
  return top && top.score > 0
    ? eligible.filter((p) => p.score === top.score)
    : [];
}

/** The TV's final screen for any game. */
export function TvRecap({
  hub,
  scores,
  highlights = [],
  subtitle,
  winnerIds,
  unit = "pts",
  title: titleOverride,
  disqualifiedIds = [],
}: {
  hub: HubView;
  scores: Record<string, number>;
  highlights?: Highlight[];
  subtitle?: string;
  /** Override who won (e.g. a team game); defaults to the top score. */
  winnerIds?: string[];
  unit?: string;
  title?: string;
  disqualifiedIds?: string[];
}) {
  const ranked = rank(hub, scores);
  const eligible = ranked.filter((p) => !disqualifiedIds.includes(p.id));
  const top = eligible[0];
  const winners = resolveWinners(eligible, winnerIds);
  const title =
    titleOverride ??
    (winners.length === 1
      ? `${winners[0].name} wins!`
      : winners.length > 1
        ? `It's a ${winners.length}-way tie!`
        : "That's a wrap!");
  const podium = eligible.slice(0, 3);
  const order = [podium[1], podium[0], podium[2]].filter(Boolean);
  const heights: Record<number, string> = {
    0: "h-[calc(26*var(--tv-vh))]",
    1: "h-[calc(19*var(--tv-vh))]",
    2: "h-[calc(13*var(--tv-vh))]",
  };

  return (
    <div className="tv-scoreboard grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_350px] gap-10 overflow-hidden">
      <Confetti count={90} />
      <div className="flex min-h-0 flex-col gap-6 overflow-auto [scrollbar-width:none]">
        <div>
          <h1 className="anim-stamp font-display text-[length:clamp(2.5rem,calc(5*var(--tv-vw)),5rem)] font-extrabold break-words">
            {title}
          </h1>
          <p className="mt-2 text-2xl text-muted">
            {subtitle ??
              "The host can play again or pick another game from their phone."}
          </p>
        </div>
        {top && top.score > 0 && (
          <div className="flex flex-1 items-end justify-center gap-8 pt-2">
            {order.map((p) => {
              const place = podium.indexOf(p);
              const shared =
                1 + eligible.filter((x) => x.score > p.score).length;
              return (
                <div
                  key={p.id}
                  className="flex w-[calc(15*var(--tv-vw))] max-w-72 min-w-44 flex-col items-center gap-3"
                >
                  <Avatar
                    player={p}
                    size={place === 0 ? 132 : 100}
                    className="anim-pop"
                    style={{ animationDelay: `${900 + (2 - place) * 300}ms` }}
                  />
                  <span
                    className="anim-rise max-w-full truncate text-3xl font-extrabold"
                    style={{ animationDelay: `${900 + (2 - place) * 300}ms` }}
                  >
                    {p.name}
                  </span>
                  <div
                    className={`flex w-full origin-bottom items-start justify-center rounded-t-2xl pt-4 font-display text-6xl font-extrabold ${heights[place]}`}
                    style={{
                      background:
                        place === 0
                          ? "var(--side-a)"
                          : place === 1
                            ? "var(--side-b)"
                            : "var(--accent)",
                      color: "var(--bg)",
                      animation: `podium-rise 700ms ${(2 - place) * 300}ms cubic-bezier(0.2,0.9,0.3,1.1) both`,
                    }}
                  >
                    {shared}
                  </div>
                </div>
              );
            })}
          </div>
        )}
        {highlights.length > 0 && (
          <div className="grid grid-cols-2 gap-4 2xl:grid-cols-3">
            {highlights.map((t, i) => (
              <div
                key={t.title}
                className="anim-rise panel p-5"
                style={{ animationDelay: `${1800 + i * 150}ms` }}
              >
                <div className="text-4xl">{t.icon}</div>
                <div className="mt-2 text-lg font-semibold uppercase tracking-wider text-muted">
                  {t.title}
                </div>
                <div className="mt-1 text-2xl font-bold">{t.body}</div>
              </div>
            ))}
          </div>
        )}
      </div>
      <aside className="panel flex min-h-0 flex-col gap-3 overflow-auto p-6 [scrollbar-width:none]">
        <h2 className="font-display text-3xl font-extrabold">Final scores</h2>
        {ranked.map((p, i) => (
          <div
            key={p.id}
            className="anim-rise flex items-center gap-3"
            style={{ animationDelay: `${i * 90}ms` }}
          >
            <span className="w-6 text-xl font-bold text-muted">
              {disqualifiedIds.includes(p.id)
                ? "🐑"
                : 1 + eligible.filter((x) => x.score > p.score).length}
            </span>
            <Avatar player={p} size={44} />
            <span className="min-w-0 flex-1 truncate text-xl font-semibold">
              {p.name}
            </span>
            <span className="font-display text-3xl font-extrabold">
              <AnimatedNumber
                value={p.score}
                from={0}
                duration={1200}
                delay={400}
              />
            </span>
            <span className="text-sm text-muted">{unit}</span>
          </div>
        ))}
      </aside>
    </div>
  );
}

/** Each phone's final screen for any game. */
export function PhoneRecap({
  hub,
  scores,
  detail,
  winnerIds,
  highlights = [],
  disqualifiedIds = [],
}: {
  hub: HubView;
  scores: Record<string, number>;
  detail?: string;
  winnerIds?: string[];
  highlights?: Highlight[];
  disqualifiedIds?: string[];
}) {
  const me = hub.me!;
  const ranked = rank(hub, scores);
  const eligible = ranked.filter((p) => !disqualifiedIds.includes(p.id));
  const activeWinnerIds = resolveWinners(eligible, winnerIds).map((p) => p.id);
  const score = scores[me.id] ?? 0;
  const meDisqualified = disqualifiedIds.includes(me.id);
  const rawRankNo = 1 + ranked.filter((p) => p.score > score).length;
  const rankNo = meDisqualified
    ? rawRankNo
    : 1 + eligible.filter((p) => p.score > score).length;
  const tied =
    !meDisqualified && eligible.filter((p) => p.score === score).length > 1;
  const won = !meDisqualified && activeWinnerIds.includes(me.id);
  const highlightCards =
    highlights.length > 0 ? (
      <div className="flex flex-col gap-2 text-left">
        {highlights.map((t) => (
          <div
            key={t.title}
            className="panel flex items-start gap-3 p-3"
          >
            <span className="shrink-0 text-2xl" aria-hidden>
              {t.icon}
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-xs font-semibold uppercase tracking-wider text-muted">
                {t.title}
              </div>
              <div className="mt-0.5 text-base font-bold break-words">
                {t.body}
              </div>
            </div>
          </div>
        ))}
      </div>
    ) : null;
  if (activeWinnerIds.length === 0 && ranked.every((p) => p.score <= 0))
    return (
      <Status
        emoji="🎬"
        title="That's a wrap"
        body="Nobody scored this time. Run it back?"
      >
        {highlightCards}
        <p className="text-muted">The host can play again or pick another game.</p>
      </Status>
    );
  return (
    <Status
      emoji={won ? (tied ? "🤝" : "🏆") : meDisqualified ? "🐑" : "🎬"}
      title={
        won
          ? tied
            ? "You tied for first!"
            : "You won!"
          : meDisqualified
            ? rawRankNo === 1
              ? "The black sheep held you back"
              : "You ended with the black sheep"
            : `You finished ${tied ? "tied for " : ""}#${rankNo}`
      }
      body={detail ?? `${score} point${score === 1 ? "" : "s"}`}
    >
      {won && !tied && <Buzz />}
      {highlightCards}
      <ol
        className="panel flex max-h-80 flex-col gap-2 overflow-y-auto p-3 text-left"
        aria-label="Final standings"
      >
        {ranked.map((p) => {
          const dq = disqualifiedIds.includes(p.id);
          return (
            <li
              key={p.id}
              className={`flex items-center gap-3 rounded-xl px-2 py-1 ${p.id === me.id ? "bg-white/10" : ""}`}
            >
              <span className="w-6 text-right font-bold text-muted">
                {dq
                  ? "🐑"
                  : 1 + eligible.filter((x) => x.score > p.score).length}
              </span>
              <Avatar player={p} size={30} />
              <span className="min-w-0 flex-1 truncate font-semibold">
                {p.name}
              </span>
              <strong className="tabular-nums">{p.score}</strong>
            </li>
          );
        })}
      </ol>
    </Status>
  );
}

/** Ranked list of round points ("+2 Ava"). */
export function RoundPoints({
  hub,
  gains,
  compact = false,
}: {
  hub: HubView;
  gains: Record<string, number>;
  compact?: boolean;
}) {
  const list = hub.players
    .filter((p) => gains[p.id])
    .sort((a, b) => (gains[b.id] ?? 0) - (gains[a.id] ?? 0));
  if (list.length === 0)
    return (
      <p className={`${compact ? "text-base" : "text-2xl"} text-muted`}>
        No points this round.
      </p>
    );
  return (
    <div className={`flex flex-wrap ${compact ? "gap-2" : "gap-3"}`}>
      {list.map((p, i) => (
        <div
          key={p.id}
          className={`anim-pop flex items-center rounded-2xl bg-white/5 ${compact ? "gap-2 px-2.5 py-1.5" : "gap-3 px-3 py-2"}`}
          style={{ animationDelay: `${300 + i * 100}ms` }}
        >
          <Avatar player={p} size={compact ? 28 : 40} />
          <span className={compact ? "text-base font-bold" : "text-xl font-bold"}>
            {p.name}
          </span>
          <span
            className={`font-display font-extrabold text-good ${compact ? "text-lg" : "text-2xl"}`}
          >
            +{gains[p.id]}
          </span>
        </div>
      ))}
    </div>
  );
}
