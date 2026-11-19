"use client";

import { useState } from "react";
import type { HubView } from "@/lib/hub/view";
import { Avatar, TimerRing } from "@/components/ui";
import {
  AnswerBox,
  Choice,
  HostBar,
  SecondsLeft,
  Status, LockedIn, tv } from "@/components/game";
import {
  PhoneRecap,
  RoundPoints,
  TvRecap,
  type Highlight,
} from "@/components/recap";
import type { Settings, ThinkView } from "./module";

type SendFn = (a: unknown) => Promise<boolean>;

function nameOf(hub: HubView, id: string | null) {
  return hub.players.find((p) => p.id === id)?.name ?? "Someone";
}

function thinkHighlights(hub: HubView, g: ThinkView): Highlight[] {
  const highlights: Highlight[] = [];
  const best = g.history?.reduce(
    (a, b) => (b.herdSize > a.herdSize ? b : a),
    g.history[0],
  );
  if (best && best.herdSize > 1)
    highlights.push({
      icon: "🐑",
      title: "Biggest herd",
      body: `“${best.prompt}” · ${best.herdSize} matched`,
    });
  const wild = g.history?.reduce(
    (a, b) => (b.groups > a.groups ? b : a),
    g.history[0],
  );
  if (wild)
    highlights.push({
      icon: "🌪️",
      title: "Least alike",
      body: `“${wild.prompt}” · ${wild.groups} different answers`,
    });
  if (g.sheep)
    highlights.push({
      icon: "🐑",
      title: "Black sheep at the end",
      body: `${nameOf(hub, g.sheep)} (can't win holding it)`,
    });
  return highlights;
}

// ---------------------------------------------------------------------------
// TV

export function ThinkTv({
  hub,
  game: g,
  seconds,
  paused,
}: {
  hub: HubView;
  game: ThinkView;
  seconds: number;
  paused: boolean;
}) {
  if (g.phase === "recap") {
    return (
      <TvRecap
        hub={hub}
        scores={g.scores}
        highlights={thinkHighlights(hub, g)}
        winnerIds={g.winnerIds}
        disqualifiedIds={g.sheep ? [g.sheep] : []}
      />
    );
  }

  if (g.phase === "answer") {
    return (
      <div className="grid min-h-0 flex-1 grid-cols-[1fr_auto] items-center gap-12">
        <div className="flex flex-col gap-6">
          <div className="text-2xl font-semibold uppercase tracking-wider text-muted">
            Think like the herd…
          </div>
          <h1 className="anim-card font-display text-[length:min(calc(6*var(--tv-vw)),calc(10*var(--tv-vh)))] leading-tight font-extrabold">
            {g.prompt}
          </h1>
          <p className="text-2xl text-muted">
            Answer on your phone. Match the most popular answer to score.
          </p>
          {g.sheep && <SheepHolder hub={hub} id={g.sheep} />}
          <div className="mt-6">
            <LockedIn hub={hub} doneIds={g.meta.doneIds} working="thinking…" />
          </div>
        </div>
        <aside className="flex flex-col items-center gap-6 text-center">
          <TimerRing
            seconds={seconds}
            total={g.settings.seconds}
            paused={paused}
          />
          <p className="text-3xl font-bold">
            <span key={g.answered} className="anim-bump inline-block text-good">
              {g.answered}
            </span>{" "}
            / {g.total} answered
          </p>
        </aside>
      </div>
    );
  }

  if (g.phase === "group") {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-6 text-center">
        <div className="anim-bob text-9xl">🐑</div>
        <h1 className="font-display text-6xl font-extrabold">
          <span className="waiting-dots">Herding the answers</span>
        </h1>
        <p className="text-2xl text-muted">
          The host is matching up answers that mean the same thing.
        </p>
      </div>
    );
  }

  // Reveal
  const groups = g.groups ?? [];
  const herd = groups.find((x) => x.herd);
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-6">
      <div className="flex flex-wrap items-baseline justify-between gap-6">
        <h1 className="font-display text-4xl font-extrabold text-muted">
          {g.prompt}
        </h1>
        <h2
          className="anim-stamp font-display text-4xl break-words font-extrabold"
          style={{ animationDelay: "500ms" }}
        >
          {herd ? `🐑 The herd says “${herd.label}”` : "No herd this time!"}
        </h2>
      </div>
      <div className="grid min-h-0 flex-1 auto-rows-min grid-cols-3 gap-4 overflow-y-auto">
        {groups.map((grp, i) => (
          <div
            key={grp.key}
            className={`anim-pop panel flex flex-col gap-3 p-5 ${grp.herd ? "col-span-3 border-good" : ""}`}
            style={{
              animationDelay: `${i * 120}ms`,
              background: grp.herd
                ? "color-mix(in oklab, var(--good) 15%, var(--panel))"
                : undefined,
            }}
          >
            <div className="flex items-baseline justify-between gap-3">
              <span
                className={`font-display font-extrabold ${grp.herd ? "text-5xl" : "text-3xl"}`}
              >
                {grp.label}
              </span>
              <span className="text-2xl font-bold text-muted">
                ×{grp.members.length}
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              {grp.members.map((id) => {
                const p = hub.players.find((x) => x.id === id);
                return p ? (
                  <Avatar key={id} player={p} size={grp.herd ? 56 : 40} />
                ) : null;
              })}
            </div>
          </div>
        ))}
      </div>
      <div className="flex items-center gap-6">
        <RoundPoints hub={hub} gains={g.gains ?? {}} />
        {g.sheepTo && (
          <div className="anim-pop ml-auto flex items-center gap-3 rounded-2xl bg-white/10 px-4 py-2 text-xl font-bold">
            🐑 Black sheep goes to {nameOf(hub, g.sheepTo)}
          </div>
        )}
      </div>
    </div>
  );
}

function SheepHolder({ hub, id }: { hub: HubView; id: string }) {
  const p = hub.players.find((x) => x.id === id);
  if (!p) return null;
  return (
    <div className="flex items-center gap-3 text-xl text-muted">
      <span className="text-3xl">🐑</span>
      <Avatar player={p} size={36} /> {p.name} has the black sheep. They
      can&apos;t win while holding it.
    </div>
  );
}

// ---------------------------------------------------------------------------
// Phone

export function ThinkPhone({
  hub,
  game: g,
  sendGame,
  seconds,
}: {
  hub: HubView;
  game: ThinkView;
  sendGame: SendFn;
  seconds: number | null;
}) {
  const me = g.me;
  const isHost = hub.me?.isHost;
  const paused = g.meta.pausedMs !== null;

  if (g.phase === "recap") {
    const sheep =
      g.sheep === hub.me?.id ? " · 🐑 You ended with the black sheep" : "";
    return (
      <PhoneRecap
        hub={hub}
        scores={g.scores}
        winnerIds={g.winnerIds}
        highlights={thinkHighlights(hub, g)}
        disqualifiedIds={g.sheep ? [g.sheep] : []}
        detail={`${g.scores[hub.me!.id] ?? 0} points${sheep}`}
      />
    );
  }

  if (g.phase === "answer") {
    return (
      <>
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold uppercase tracking-wider text-muted">
              Round {g.round}
            </span>
            <SecondsLeft seconds={seconds} paused={paused} />
          </div>
          <h1 className="font-display text-3xl font-extrabold">{g.prompt}</h1>
          <p className="text-muted">
            Answer what you think most people will say.
          </p>
        </div>
        {me?.canAnswer ? (
          <AnswerBox
            key={g.round}
            draftKey={`cp.answer.${hub.code}.${hub.gameNumber}.${g.round}.${hub.me?.id}`}
            label="Your answer"
            placeholder="Think like the herd…"
            maxLength={40}
            submitted={me.answer}
            seconds={seconds}
            paused={paused}
            autoSubmit
            onSubmit={(text) =>
              sendGame({ type: "answer", text, phaseId: g.phaseId })
            }
          />
        ) : (
          <Status
            emoji="🍿"
            title="You'll jump in next round"
            body={`Watch ${tv(hub.noTv)} for now.`}
          />
        )}
        {isHost && (
          <HostBar
            send={sendGame}
            timed
            paused={paused}
            primary={{
              label: `Close answers (${g.answered}/${g.total})`,
              onClick: () => sendGame({ type: "advance", phaseId: g.phaseId }),
              disabled: g.answered === 0,
              quiet: g.answered < g.total,
            }}
          />
        )}
      </>
    );
  }

  if (g.phase === "group") {
    if (!isHost)
      return (
        <Status
          emoji="🐑"
          title="Herding the answers"
          body="The host is matching answers that mean the same thing."
          waiting
        />
      );
    return <MergeAnswers g={g} sendGame={sendGame} />;
  }

  // Reveal
  const groups = g.groups ?? [];
  const herd = groups.find((x) => x.herd);
  return (
    <>
      {me?.inHerd ? (
        <Status
          emoji="🐑"
          title="You're in the herd!"
          body="Great minds think alike."
        >
          <div className="anim-stamp font-display text-7xl font-extrabold text-good">
            +{me.gained}
          </div>
        </Status>
      ) : g.sheepTo === hub.me?.id ? (
        <Status
          emoji="🐑"
          title="You got the black sheep!"
          body="You were the only one with that answer. You can't win while you hold it."
        />
      ) : (
        <Status
          emoji="🙃"
          title="Not with the herd"
          body={
            me?.answer
              ? `You said “${me.answer}”.`
              : "You didn't answer this one."
          }
        />
      )}
      <section className="flex flex-col gap-3" aria-label="Round reveal">
        <div>
          <p className="text-sm font-semibold text-muted">{g.prompt}</p>
          <h2 className="mt-1 font-display text-xl font-extrabold break-words">
            {herd ? `🐑 The herd says “${herd.label}”` : "No herd this time!"}
          </h2>
        </div>
        {groups.length > 0 && (
          <div className="flex flex-col gap-2">
            {groups.map((grp) => (
              <div
                key={grp.key}
                className={`panel flex flex-col gap-2 p-3 ${grp.herd ? "border-good" : ""}`}
                style={{
                  background: grp.herd
                    ? "color-mix(in oklab, var(--good) 15%, var(--panel))"
                    : undefined,
                }}
              >
                <div className="flex items-baseline justify-between gap-2">
                  <span className="font-display text-xl font-extrabold break-words">
                    {grp.label}
                  </span>
                  <span className="shrink-0 text-sm font-bold text-muted">
                    {grp.herd ? "🐑 Herd · " : ""}×{grp.members.length}
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {grp.members.map((id) => {
                    const p = hub.players.find((x) => x.id === id);
                    return p ? (
                      <span
                        key={id}
                        className="flex items-center gap-1.5 text-sm font-medium text-muted"
                      >
                        <Avatar player={p} size={24} />
                        {p.name}
                      </span>
                    ) : null;
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
        {g.sheepTo && (
          <div className="panel flex items-center gap-2 border-accent/60 bg-white/10 px-3 py-2 text-base font-bold">
            <span>🐑</span>
            <span>Black sheep goes to {nameOf(hub, g.sheepTo)}</span>
          </div>
        )}
        <RoundPoints hub={hub} gains={g.gains ?? {}} compact />
      </section>
      {isHost && (
        <HostBar
          send={sendGame}
          primary={{
            label:
              g.round >= g.settings.rounds
                ? "See the results"
                : "Next question",
            onClick: () => sendGame({ type: "advance", phaseId: g.phaseId }),
          }}
        />
      )}
    </>
  );
}

/** Host-only: merge answers that mean the same thing before the reveal. */
function MergeAnswers({ g, sendGame }: { g: ThinkView; sendGame: SendFn }) {
  const [from, setFrom] = useState<string | null>(null);
  const groups = g.groups ?? [];
  return (
    <>
      <div>
        <h1 className="font-display text-3xl font-extrabold">
          Match up answers
        </h1>
        <p className="text-muted">
          {from
            ? "Now tap the answer it matches."
            : "Same answer spelled differently? Tap one, then tap its match. Then reveal."}
        </p>
      </div>
      <div className="flex flex-col gap-2">
        {groups.map((grp) => {
          const picked = from === grp.key;
          return (
            <div key={grp.key} className="flex items-center gap-2">
              <button
                className={`flex min-h-14 flex-1 items-center justify-between rounded-2xl border-2 px-4 text-left text-lg font-semibold ${picked ? "anim-bump border-accent bg-accent/20" : "border-line bg-panel"}`}
                onClick={() => {
                  if (!from) setFrom(grp.key);
                  else if (from === grp.key) setFrom(null);
                  else {
                    void sendGame({
                      type: "merge",
                      from,
                      to: grp.key,
                      phaseId: g.phaseId,
                    });
                    setFrom(null);
                  }
                }}
              >
                <span className="truncate">{grp.label}</span>
                <span className="text-muted">×{grp.members.length}</span>
              </button>
              {grp.members.length > 1 && !from && (
                <button
                  className="btn min-h-14 px-3 text-sm"
                  onClick={() =>
                    sendGame({
                      type: "split",
                      key: grp.key,
                      phaseId: g.phaseId,
                    })
                  }
                >
                  Split
                </button>
              )}
            </div>
          );
        })}
      </div>
      <HostBar
        send={sendGame}
        primary={{
          label: "🐑 Reveal the herd",
          onClick: () => sendGame({ type: "advance", phaseId: g.phaseId }),
        }}
      />
    </>
  );
}

// ---------------------------------------------------------------------------
// Settings

export function ThinkSettings({
  settings,
  sendHub,
}: {
  hub: HubView;
  settings: unknown;
  sendHub: SendFn;
}) {
  const s = settings as Settings;
  const patch = (p: Partial<Settings>) =>
    sendHub({ type: "gameSettings", patch: p });
  return (
    <section className="panel flex flex-col gap-5 p-4">
      <Choice
        label="Questions"
        value={s.rounds}
        onChange={(rounds) => patch({ rounds })}
        options={[5, 8, 10, 15].map((n) => ({ value: n, label: String(n) }))}
      />
      <Choice
        label="First to win"
        value={s.target}
        onChange={(target) => patch({ target })}
        options={[
          { value: 5, label: "5 points" },
          { value: 8, label: "8" },
          { value: 10, label: "10" },
          { value: 0, label: "Play every question" },
        ]}
      />
      <Choice
        label="Answer time"
        value={s.seconds}
        onChange={(seconds) => patch({ seconds })}
        options={[
          { value: 30, label: "30s" },
          { value: 45, label: "45s" },
          { value: 60, label: "60s" },
        ]}
      />
      <Choice
        label="Black sheep 🐑"
        value={s.sheep}
        onChange={(sheep) => patch({ sheep })}
        options={[
          { value: true, label: "On: lone answers get it" },
          { value: false, label: "Off" },
        ]}
      />
    </section>
  );
}

export function thinkSummary(s: Settings) {
  return [
    `${s.rounds} questions`,
    s.target ? `First to ${s.target}` : "Every question",
    `${s.seconds}s to answer`,
    s.sheep ? "🐑 Black sheep on" : "No black sheep",
  ];
}
