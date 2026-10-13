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
  const top = ranked[0];
  const winners = winnerIds
    ? ranked.filter((p) => winnerIds.includes(p.id))
    : top && top.score > 0
      ? ranked.filter((p) => p.score === top.score)
      : [];
  const title =
    titleOverride ??
    (winners.length === 1
      ? `${winners[0].name} wins!`
      : winners.length > 1
        ? `It's a ${winners.length}-way tie!`
        : "That's a wrap!");
  const eligible = ranked.filter((p) => !disqualifiedIds.includes(p.id));
  const podium = eligible.slice(0, 3);
  const order = [podium[1], podium[0], podium[2]].filter(Boolean);
  const heights: Record<number, string> = { 0: "h-[26vh]", 1: "h-[19vh]", 2: "h-[13vh]" };

  return (
    <div className="tv-scoreboard grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_350px] gap-10 overflow-hidden">
      <Confetti count={90} />
      <div className="flex min-h-0 flex-col gap-6 overflow-auto [scrollbar-width:none]">
        <div>
          <h1 className="anim-stamp font-display text-[clamp(2.5rem,5vw,5rem)] font-extrabold break-words">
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
                  className="flex w-[15vw] max-w-72 min-w-44 flex-col items-center gap-3"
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
}: {
  hub: HubView;
  scores: Record<string, number>;
  detail?: string;
  winnerIds?: string[];
}) {
  const me = hub.me!;
  const score = scores[me.id] ?? 0;
  const rankNo = 1 + Object.values(scores).filter((s) => s > score).length;
  const tied = Object.values(scores).filter((s) => s === score).length > 1;
  const won = winnerIds ? winnerIds.includes(me.id) : rankNo === 1 && score > 0;
  if (!winnerIds?.length && Object.values(scores).every((s) => s <= 0))
    return (
      <Status
        emoji="🎬"
        title="That's a wrap"
        body="Nobody scored this time. Run it back?"
      >
        <p className="text-muted">The host can play again or pick another game.</p>
      </Status>
    );
  return (
    <Status
      emoji={won ? (tied ? "🤝" : "🏆") : "🎬"}
      title={
        won
          ? tied
            ? "You tied for first!"
            : "You won!"
          : winnerIds && rankNo === 1
            ? "The black sheep held you back"
            : `You finished ${tied ? "tied for " : ""}#${rankNo}`
      }
      body={detail ?? `${score} point${score === 1 ? "" : "s"}`}
    >
      {won && !tied && <Buzz />}
      <ol className="panel flex flex-col gap-2 p-3 text-left">
        {rank(hub, scores)
          .slice(0, 5)
          .concat(
            rankNo > 5 ? rank(hub, scores).filter((p) => p.id === me.id) : [],
          )
          .map((p) => (
            <li
              key={p.id}
              className={`flex items-center gap-3 rounded-xl px-2 py-1 ${p.id === me.id ? "bg-white/10" : ""}`}
            >
              <span className="w-6 text-right font-bold text-muted">
                {1 + Object.values(scores).filter((s) => s > p.score).length}
              </span>
              <Avatar player={p} size={30} />
              <span className="min-w-0 flex-1 truncate font-semibold">
                {p.name}
              </span>
              <strong className="tabular-nums">{p.score}</strong>
            </li>
          ))}
      </ol>
    </Status>
  );
}

/** Ranked list of round points on the TV ("+2 Ava"). */
export function RoundPoints({
  hub,
  gains,
}: {
  hub: HubView;
  gains: Record<string, number>;
}) {
  const list = hub.players
    .filter((p) => gains[p.id])
    .sort((a, b) => (gains[b.id] ?? 0) - (gains[a.id] ?? 0));
  if (list.length === 0)
    return <p className="text-2xl text-muted">No points this round.</p>;
  return (
    <div className="flex flex-wrap gap-3">
      {list.map((p, i) => (
        <div
          key={p.id}
          className="anim-pop flex items-center gap-3 rounded-2xl bg-white/5 px-3 py-2"
          style={{ animationDelay: `${300 + i * 100}ms` }}
        >
          <Avatar player={p} size={40} />
          <span className="text-xl font-bold">{p.name}</span>
          <span className="font-display text-2xl font-extrabold text-good">
            +{gains[p.id]}
          </span>
        </div>
      ))}
    </div>
  );
}
