"use client";

import { useEffect, useRef, useState } from "react";
import type { HubView } from "@/lib/hub/view";
import { Avatar, TimerRing } from "@/components/ui";
import {
  Choice,
  HostBar,
  OptionList,
  SecondsLeft,
  Status, LockedIn } from "@/components/game";
import {
  PhoneRecap,
  RoundPoints,
  TvRecap,
  type Highlight,
} from "@/components/recap";
import type { Settings, TwoTruthsView } from "./module";

type SendFn = (a: unknown) => Promise<boolean>;
const LETTERS = ["A", "B", "C"];

const player = (hub: HubView, id: string | null) =>
  hub.players.find((p) => p.id === id);

function twoTruthsHighlights(hub: HubView, g: TwoTruthsView): Highlight[] {
  const h = g.history ?? [];
  const highlights: Highlight[] = [];
  const liar = [...h].sort((a, b) => b.fooled - a.fooled)[0];
  if (liar && liar.fooled > 0)
    highlights.push({
      icon: "🤥",
      title: "Smoothest liar",
      body: `${player(hub, liar.author)?.name ?? "Someone"} fooled ${liar.fooled}`,
    });
  const truth = h
    .filter((x) => x.bestTruth)
    .sort((a, b) => b.bestTruth!.votes - a.bestTruth!.votes)[0];
  if (truth)
    highlights.push({
      icon: "😲",
      title: "Truth nobody believed",
      body: `“${truth.bestTruth!.text}” (${player(hub, truth.author)?.name ?? "Someone"})`,
    });
  const obvious = [...h].sort((a, b) => b.caught - a.caught)[0];
  if (obvious && obvious.caught > 0)
    highlights.push({
      icon: "🔍",
      title: "Most obvious lie",
      body: `“${obvious.lie}”`,
    });
  return highlights;
}

// ---------------------------------------------------------------------------
// TV

export function TwoTruthsTv({
  hub,
  game: g,
  seconds,
  paused,
}: {
  hub: HubView;
  game: TwoTruthsView;
  seconds: number;
  paused: boolean;
}) {
  if (g.phase === "recap") {
    return (
      <TvRecap
        hub={hub}
        scores={g.scores}
        highlights={twoTruthsHighlights(hub, g)}
      />
    );
  }

  if (g.phase === "write") {
    return (
      <div className="grid min-h-0 flex-1 grid-cols-[1fr_auto] gap-12">
        <div className="flex min-h-0 flex-col gap-4">
          <h1 className="font-display text-6xl font-extrabold">
            🤥 Write two truths and a lie
          </h1>
          <p className="text-2xl text-muted">
            Three things about yourself on your phone. Make the lie believable
            and the truths surprising.
          </p>
          <div className="flex flex-1 items-center justify-center">
            <LockedIn hub={hub} doneIds={g.meta.doneIds} />
          </div>
        </div>
        <aside className="flex flex-col items-center gap-6 text-center">
          <TimerRing
            seconds={seconds}
            total={g.settings.writeSeconds}
            paused={paused}
          />
          <p className="text-3xl font-bold">
            <span key={g.written} className="anim-bump inline-block text-good">
              {g.written}
            </span>{" "}
            / {g.total} ready
          </p>
        </aside>
      </div>
    );
  }

  const who = player(hub, g.author);
  const revealed = g.phase === "reveal";
  const statements = g.statements ?? [];
  return (
    <div
      className={`grid min-h-0 flex-1 ${revealed ? "grid-cols-1" : "grid-cols-[1fr_auto]"} items-center gap-10`}
    >
      <div className="flex flex-col gap-6">
        <div className="flex items-center gap-5">
          {who && <Avatar player={who} size={88} className="anim-pop" />}
          <div>
            <div className="text-xl font-semibold uppercase tracking-wider text-muted">
              {revealed ? "The lie was…" : "Which one is the lie?"}
            </div>
            <h1 className="font-display text-5xl font-extrabold">
              {who?.name ?? "Someone"}
            </h1>
          </div>
        </div>
        <div className="flex flex-col gap-4">
          {statements.map((text, i) => {
            const isLie = revealed && g.lie === i;
            const pickers = revealed
              ? Object.entries(g.votesBy ?? {})
                  .filter(([, v]) => v === i)
                  .map(([id]) => id)
              : [];
            return (
              <div
                key={i}
                className={`anim-rise panel flex items-center gap-5 p-5 ${isLie ? "border-accent" : ""} ${revealed && !isLie ? "opacity-60" : ""}`}
                style={{
                  animationDelay: `${i * 200}ms`,
                  background: isLie
                    ? "color-mix(in oklab, var(--accent) 18%, var(--panel))"
                    : undefined,
                }}
              >
                <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-white/10 font-display text-3xl font-extrabold">
                  {LETTERS[i]}
                </span>
                <span className="flex-1 text-[length:min(calc(2.6*var(--tv-vw)),calc(4.4*var(--tv-vh)))] leading-snug font-bold">
                  {text}
                </span>
                {isLie && (
                  <span className="anim-stamp shrink-0 rounded-xl bg-accent px-4 py-2 font-display text-2xl font-extrabold text-bg">
                    LIE
                  </span>
                )}
                {revealed && (
                  <div className="flex shrink-0 -space-x-2">
                    {pickers.map((id) => {
                      const p = player(hub, id);
                      return p ? (
                        <Avatar key={id} player={p} size={40} />
                      ) : null;
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
        {revealed && <RoundPoints hub={hub} gains={pointsFor(g)} />}
      </div>
      {!revealed && (
        <aside className="flex flex-col items-center gap-6 text-center">
          <TimerRing
            seconds={seconds}
            total={g.settings.voteSeconds}
            paused={paused}
          />
          <p className="text-3xl font-bold">
            <span key={g.voted} className="anim-bump inline-block text-good">
              {g.voted}
            </span>{" "}
            / {g.voters} voted
          </p>
        </aside>
      )}
    </div>
  );
}

function pointsFor(g: TwoTruthsView) {
  const gains: Record<string, number> = {};
  if (g.lie === null || !g.votesBy) return gains;
  let fooled = 0;
  for (const [id, v] of Object.entries(g.votesBy)) {
    if (v === g.lie) gains[id] = 1;
    else fooled++;
  }
  if (g.author && fooled) gains[g.author] = fooled;
  return gains;
}

// ---------------------------------------------------------------------------
// Phone

export function TwoTruthsPhone({
  hub,
  game: g,
  sendGame,
  seconds,
}: {
  hub: HubView;
  game: TwoTruthsView;
  sendGame: SendFn;
  seconds: number | null;
}) {
  const me = g.me;
  const isHost = hub.me?.isHost;
  const paused = g.meta.pausedMs !== null;

  if (g.phase === "recap")
    return (
      <PhoneRecap
        hub={hub}
        scores={g.scores}
        highlights={twoTruthsHighlights(hub, g)}
      />
    );

  if (g.phase === "write") {
    return (
      <>
        <div className="flex items-center justify-between">
          <h1 className="font-display text-3xl font-extrabold">
            Two truths, one lie
          </h1>
          <SecondsLeft seconds={seconds} paused={paused} />
        </div>
        {me?.entry ? (
          <Status
            emoji="✅"
            title="You're ready!"
            body={`${g.written} of ${g.total} players are done.`}
            waiting
          >
            <Written entry={me.entry} />
          </Status>
        ) : (
          <WriteForm
            draftKey={`cp.truths.${hub.code}.${hub.gameNumber}.${hub.me?.id}`}
            seconds={seconds}
            paused={paused}
            onSubmit={(statements, lie) =>
              sendGame({ type: "write", statements, lie, phaseId: g.phaseId })
            }
          />
        )}
        {isHost && (
          <HostBar
            send={sendGame}
            timed
            paused={paused}
            primary={{
              label: `Start guessing (${g.written}/${g.total} ready)`,
              onClick: () => sendGame({ type: "advance", phaseId: g.phaseId }),
              disabled: g.written === 0,
              quiet: g.written < g.total,
            }}
          />
        )}
      </>
    );
  }

  const who = player(hub, g.author);
  const statements = g.statements ?? [];

  if (g.phase === "guess") {
    return (
      <>
        {me?.isAuthor ? (
          <Status
            emoji="😇"
            title="You're in the spotlight"
            body="Keep a straight face while everyone guesses your lie."
          />
        ) : (
          <>
            <div className="flex items-center justify-between">
              <h1 className="font-display text-2xl font-extrabold">
                {who?.name ? `Which is ${who.name}'s lie?` : "Which one is the lie?"}
              </h1>
              <SecondsLeft seconds={seconds} paused={paused} />
            </div>
            <OptionList
              value={
                me?.vote === null || me?.vote === undefined
                  ? null
                  : String(me.vote)
              }
              onPick={(v) =>
                sendGame({
                  type: "vote",
                  phaseId: g.phaseId,
                  choice: Number(v),
                })
              }
              options={statements.map((text, i) => ({
                value: String(i),
                label: `${LETTERS[i]}. ${text}`,
              }))}
            />
            {me?.vote !== null && me?.vote !== undefined && (
              <p className="text-center text-sm text-muted">
                🔒 Locked in. You can change it until time runs out.
              </p>
            )}
          </>
        )}
        {isHost && (
          <HostBar
            send={sendGame}
            timed
            paused={paused}
            primary={{
              label: `Reveal the lie (${g.voted}/${g.voters})`,
              onClick: () => sendGame({ type: "advance", phaseId: g.phaseId }),
              quiet: g.voted < g.voters,
            }}
          />
        )}
      </>
    );
  }

  // Reveal
  return (
    <>
      {me?.isAuthor ? (
        <Status
          emoji={me.gained ? "😈" : "😅"}
          title={me.gained ? `You fooled ${me.gained}!` : "Nobody fell for it"}
          body="Tell the room the story behind your truths!"
        >
          {me.gained > 0 && (
            <div className="anim-stamp font-display text-7xl font-extrabold text-good">
              +{me.gained}
            </div>
          )}
        </Status>
      ) : me?.caught ? (
        <Status
          emoji="🔍"
          title="You caught the lie!"
          body={`“${statements[g.lie ?? 0]}”`}
        >
          <div className="anim-stamp font-display text-7xl font-extrabold text-good">
            +1
          </div>
        </Status>
      ) : (
        <Status
          emoji="😵"
          title="Fooled!"
          body={`The lie was “${statements[g.lie ?? 0]}”.`}
        />
      )}
      <section className="flex flex-col gap-3" aria-label="Statement reveal">
        <div className="flex items-center gap-2.5">
          {who && <Avatar player={who} size={32} />}
          <h2 className="font-display text-lg font-extrabold">
            {who?.name ?? "Someone"}&apos;s statements
          </h2>
        </div>
        <div className="flex flex-col gap-2.5">
          {statements.map((text, i) => {
            const isLie = g.lie === i;
            const pickers = Object.entries(g.votesBy ?? {})
              .filter(([, v]) => v === i)
              .map(([id]) => id);
            return (
              <div
                key={i}
                className={`panel flex flex-col gap-2 p-3 ${isLie ? "border-accent" : "opacity-75"}`}
                style={{
                  background: isLie
                    ? "color-mix(in oklab, var(--accent) 18%, var(--panel))"
                    : undefined,
                }}
              >
                <div className="flex items-center gap-2.5">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/10 font-display text-base font-extrabold">
                    {LETTERS[i]}
                  </span>
                  <span className="min-w-0 flex-1 text-base font-bold break-words">
                    {text}
                  </span>
                  {isLie && (
                    <span className="anim-stamp shrink-0 rounded-lg bg-accent px-2.5 py-1 font-display text-xs font-extrabold text-bg">
                      LIE
                    </span>
                  )}
                </div>
                {pickers.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2 text-sm text-muted">
                    <span className="text-xs font-semibold uppercase tracking-wider">
                      Picked by
                    </span>
                    {pickers.map((id) => {
                      const p = player(hub, id);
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
              </div>
            );
          })}
        </div>
        <RoundPoints hub={hub} gains={pointsFor(g)} compact />
      </section>
      {isHost && (
        <HostBar
          send={sendGame}
          primary={{
            label: g.turns > 0 && g.turn >= g.turns ? "See final scores" : "Next player",
            onClick: () => sendGame({ type: "advance", phaseId: g.phaseId }),
          }}
        />
      )}
    </>
  );
}

function Written({ entry }: { entry: { statements: string[]; lie: number } }) {
  return (
    <ul className="flex flex-col gap-2 text-left">
      {entry.statements.map((t, i) => (
        <li
          key={i}
          className={`panel p-3 ${i === entry.lie ? "border-accent" : ""}`}
        >
          {i === entry.lie ? "🤥 " : "✅ "}
          {t}
        </li>
      ))}
    </ul>
  );
}

function WriteForm({
  onSubmit,
  draftKey,
  seconds,
  paused,
}: {
  draftKey: string;
  seconds: number | null;
  paused: boolean;
  onSubmit: (statements: string[], lie: number) => Promise<boolean>;
}) {
  const [draft] = useState(() => {
    try {
      const v = JSON.parse(localStorage.getItem(draftKey) ?? "null");
      return Array.isArray(v?.statements) &&
        v.statements.length === 3 &&
        v.statements.every((s: unknown) => typeof s === "string")
        ? (v as { statements: string[]; lie: number | null })
        : null;
    } catch {
      return null;
    }
  });
  const [statements, setStatements] = useState(
    draft?.statements ?? ["", "", ""],
  );
  const [lie, setLie] = useState<number | null>(draft?.lie ?? null);
  const save = (statements: string[], lie: number | null) => {
    try {
      localStorage.setItem(draftKey, JSON.stringify({ statements, lie }));
    } catch {}
  };
  const [busy, setBusy] = useState(false);
  const autoSent = useRef(false);
  const ready = statements.every((s) => s.trim()) && lie !== null;
  const submit = async (list: string[], lieIdx: number) => {
    setBusy(true);
    if (
      await onSubmit(
        list.map((s) => s.trim()),
        lieIdx,
      )
    )
      try {
        localStorage.removeItem(draftKey);
      } catch {}
    setBusy(false);
  };
  useEffect(() => {
    if (seconds !== null && seconds > 1) {
      autoSent.current = false;
    }
    if (
      paused ||
      busy ||
      autoSent.current ||
      seconds === null ||
      seconds > 1 ||
      !ready
    )
      return;
    autoSent.current = true;
    void submit(statements, lie);
  });
  const placeholders = [
    "I've been to 12 countries",
    "I once met a famous athlete",
    "I can't whistle",
  ];
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!ready) return;
        await submit(statements, lie);
      }}
    >
      <p className="text-muted">
        Write three things about yourself, then tap the one that&apos;s the lie.
      </p>
      {statements.map((text, i) => (
        <div
          key={i}
          className={`panel flex flex-col gap-2 p-3 ${lie === i ? "border-accent" : ""}`}
        >
          <input
            className="field"
            maxLength={100}
            value={text}
            placeholder={placeholders[i]}
            aria-label={`Statement ${i + 1}`}
            onChange={(e) => {
              const next = statements.map((s, k) =>
                k === i ? e.target.value : s,
              );
              setStatements(next);
              save(next, lie);
            }}
          />
          <button
            type="button"
            className={`chip justify-center ${lie === i ? "anim-bump" : ""}`}
            aria-pressed={lie === i}
            onClick={() => {
              setLie(i);
              save(statements, i);
            }}
          >
            {lie === i ? "🤥 This is my lie" : "Mark as the lie"}
          </button>
        </div>
      ))}
      <button
        className="btn btn-primary min-h-14 text-lg"
        disabled={!ready || busy}
      >
        {busy
          ? "Sending…"
          : lie === null
            ? "Tap which one is the lie"
            : "Lock it in"}
      </button>
      <p className="text-center text-sm text-muted">
        If all three are filled and a lie is marked, they&apos;re sent when time runs out.
      </p>
    </form>
  );
}

// ---------------------------------------------------------------------------
// Settings

export function TwoTruthsSettings({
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
        label="Writing time"
        value={s.writeSeconds}
        onChange={(writeSeconds) => patch({ writeSeconds })}
        options={[
          { value: 120, label: "2 min" },
          { value: 180, label: "3 min" },
          { value: 300, label: "5 min" },
        ]}
      />
      <Choice
        label="Guessing time"
        value={s.voteSeconds}
        onChange={(voteSeconds) => patch({ voteSeconds })}
        options={[
          { value: 15, label: "15s" },
          { value: 20, label: "20s" },
          { value: 30, label: "30s" },
        ]}
      />
    </section>
  );
}

export function twoTruthsSummary(s: Settings) {
  return [`${s.writeSeconds / 60} min to write`, `${s.voteSeconds}s to guess`];
}
