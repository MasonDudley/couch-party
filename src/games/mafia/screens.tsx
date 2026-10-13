"use client";
import { useState } from "react";
import {
  Choice,
  HostBar,
  OptionList,
  SecondsLeft,
  Status,
} from "@/components/game";
import { TvRecap } from "@/components/recap";
import { Avatar, TimerRing } from "@/components/ui";
import type { HubView } from "@/lib/hub/view";
import type { SendFn } from "@/games/screens";
import type { MafiaView, Role, Settings } from "./module";
const ROLES: Record<Role, { name: string; icon: string; body: string }> = {
  mafia: {
    name: "Mafia",
    icon: "🕵️",
    body: "Choose a victim each night. Blend in during the day. You win when Mafia equal or outnumber the town.",
  },
  doctor: {
    name: "Doctor",
    icon: "🩺",
    body: "Protect one person each night, including yourself. You win with the town when every Mafia is gone.",
  },
  detective: {
    name: "Detective",
    icon: "🔎",
    body: "Investigate one person each night. Your private result arrives in the morning. You win with the town.",
  },
  villager: {
    name: "Villager",
    icon: "🏘️",
    body: "Listen closely, question the stories, and vote out the Mafia. Your power is reading the room.",
  },
};
const player = (h: HubView, id: string | null) =>
  h.players.find((p) => p.id === id);
const NARRATION = {
  roles: [
    "Keep your identity close",
    "Check your secret role on your phone. Don't show anyone.",
  ],
  night: [
    "The town falls asleep",
    "No talking. Everyone makes their private choice on their phone.",
  ],
  dawn: ["Morning comes", "Open your eyes. The night has left its mark."],
  discuss: [
    "Who can you trust?",
    "Talk it out. Who is hiding something? Who has a convincing story?",
  ],
  vote: [
    "The town decides",
    "Vote secretly on your phone. The most votes wins; a tie spares everyone.",
  ],
  verdict: [
    "The votes are in",
    "Watch the reveal, then get ready for another night.",
  ],
  recap: ["Case closed", ""],
};
export function MafiaTv({
  hub,
  game: g,
  seconds,
  paused,
}: {
  hub: HubView;
  game: MafiaView;
  seconds: number;
  paused: boolean;
}) {
  if (g.phase === "recap")
    return (
      <TvRecap
        title={
          g.winner
            ? `${g.winner === "mafia" ? "The Mafia" : "The town"} wins!`
            : "Case closed early"
        }
        hub={hub}
        scores={g.scores}
        winnerIds={Object.keys(g.scores).filter((id) => g.scores[id] > 0)}
        unit="win"
        subtitle={
          g.winner
            ? `${g.winner === "mafia" ? "The Mafia" : "The town"} wins. Everyone's roles are revealed.`
            : "Game ended early. No trophies awarded."
        }
        highlights={hub.players
          .filter((p) => g.publicRoles[p.id])
          .map((p) => ({
            icon: ROLES[g.publicRoles[p.id]].icon,
            title: p.name,
            body: ROLES[g.publicRoles[p.id]].name,
          }))}
      />
    );
  const eliminated = player(hub, g.eliminated);
  const [title, body] = NARRATION[g.phase];
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-6">
      <div className="flex items-start justify-between gap-8">
        <div>
          <p className="game-kicker mb-4">
            {g.phase === "night" ? `Night ${g.day}` : "Mafia · Trust no one"}
          </p>
          <h1 className="game-title">{title}</h1>
          <p className="mt-4 max-w-4xl text-2xl text-muted">{body}</p>
        </div>
        {g.meta.timerTotal !== null && (
          <TimerRing
            seconds={seconds}
            total={g.meta.timerTotal / 1000}
            paused={paused}
            size={140}
          />
        )}
      </div>
      {g.phase === "night" ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-4">
          <span className="anim-float text-9xl">🌒</span>
          <p className="text-2xl text-muted">
            Choices stay secret. Watch your own phone.
          </p>
        </div>
      ) : (
        <>
          {(g.phase === "dawn" || g.phase === "verdict") && (
            <div className="anim-stamp flex items-center gap-6 border-y border-line py-6">
              {eliminated ? (
                <>
                  <Avatar player={eliminated} size={90} />
                  <div>
                    <h2 className="font-display text-4xl font-extrabold">
                      {eliminated.name} is out
                    </h2>
                    <p className="mt-2 text-xl text-muted">
                      {g.publicRoles[eliminated.id]
                        ? `${ROLES[g.publicRoles[eliminated.id]].icon} ${ROLES[g.publicRoles[eliminated.id]].name}`
                        : "Their role stays secret."}
                    </p>
                  </div>
                </>
              ) : (
                <h2 className="font-display text-4xl font-extrabold">
                  {g.message}
                </h2>
              )}
            </div>
          )}
          <div className="mafia-town min-h-0 flex-1 overflow-y-auto">
            {hub.players.map((p) => {
              const alive = g.alive.includes(p.id),
                votes = g.votes
                  ? Object.values(g.votes).filter((id) => id === p.id).length
                  : 0;
              return (
                <div key={p.id} className={`mafia-card ${alive ? "" : "out"}`}>
                  <div className="relative">
                    <Avatar player={p} size={hub.players.length > 8 ? 64 : 84} />
                    {!alive && <span className="mafia-out">OUT</span>}
                  </div>
                  <p className="w-full truncate text-xl font-bold">{p.name}</p>
                  <p className="text-base text-muted">
                    {alive
                      ? "Still in town"
                      : g.publicRoles[p.id]
                        ? `${ROLES[g.publicRoles[p.id]].icon} ${ROLES[g.publicRoles[p.id]].name}`
                        : "Watching quietly"}
                  </p>
                  {g.votes && alive && (
                    <p className={`font-bold ${votes ? "text-side-a" : "text-muted"}`}>
                      {votes} {votes === 1 ? "vote" : "votes"}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
export function MafiaPhone({
  hub,
  game: g,
  sendGame,
  seconds,
}: {
  hub: HubView;
  game: MafiaView;
  sendGame: SendFn;
  seconds: number | null;
}) {
  const [show, setShow] = useState(false);
  const send = (a: unknown) =>
    sendGame({ ...(a as object), phaseId: g.phaseId });
  const me = g.me;
  const r = me?.role;
  const role = r ? ROLES[r] : null;
  const targets = hub.players.filter((p) => g.alive.includes(p.id));
  if (g.phase === "recap")
    return (
      <Status
        emoji={g.winner === "mafia" ? "🕵️" : "🏘️"}
        title={
          g.winner
            ? `${g.winner === "mafia" ? "The Mafia" : "The town"} wins!`
            : "Game ended"
        }
        body={
          g.winner && r
            ? (r === "mafia") === (g.winner === "mafia")
              ? "Your team won a trophy!"
              : "Your team was outsmarted. There's always the next game."
            : "Your host ended the game early."
        }
      />
    );
  const controls = hub.me?.isHost ? (
    <HostBar
      primary={{
        label:
          g.phase === "roles"
            ? "Start the first night →"
            : g.phase === "night"
              ? "Bring on the morning →"
              : g.phase === "dawn"
                ? "Start the discussion →"
                : g.phase === "discuss"
                  ? "Open the vote →"
                  : g.phase === "vote"
                    ? "Reveal the vote →"
                    : "Continue →",
        onClick: () => send({ type: "advance" }),
      }}
      timed={g.meta.timerTotal !== null}
      paused={g.meta.pausedMs !== null}
      send={send}
    />
  ) : null;
  return (
    <>
      <div className="flex items-center justify-between">
        <span className="font-semibold">
          {g.phase === "night"
            ? `Night ${g.day}`
            : g.day
              ? `Day ${g.day}`
              : "Your secret role"}
        </span>
        <SecondsLeft seconds={seconds} paused={g.meta.pausedMs !== null} />
      </div>
      {me?.spectator ? (
        <Status
          emoji="👀"
          title="Enjoy the mystery"
          body="You joined after the roles were dealt. You'll play in the next game."
        />
      ) : g.phase === "roles" && role ? (
        <>
          {!show ? (
            <button
              className="btn btn-primary min-h-24"
              onClick={() => setShow(true)}
            >
              🔒 Tap privately to see your role
            </button>
          ) : (
            <div className="anim-pop border-y border-line py-6 text-center">
              <span className="text-6xl">{role.icon}</span>
              <h1 className="mt-3 font-display text-4xl font-extrabold">
                {role.name}
              </h1>
              <p className="mt-4 text-lg text-muted">{role.body}</p>
              {me?.teammates.length !== 0 && (
                <p className="mt-3 font-bold text-accent">
                  Your Mafia:{" "}
                  {me?.teammates.map((id) => player(hub, id)?.name).join(", ")}
                </p>
              )}
              <button
                className="btn btn-ghost mt-4"
                onClick={() => setShow(false)}
              >
                Hide my role
              </button>
            </div>
          )}
          <button
            className="btn btn-primary"
            disabled={me?.ready || !show}
            onClick={() => send({ type: "ready" })}
          >
            {me?.ready
              ? "✓ Ready. Keep your role secret."
              : "I understand my role"}
          </button>
        </>
      ) : !me?.alive ? (
        <Status
          emoji="🤫"
          title="You're out, but the mystery isn't"
          body="Keep your role and suspicions to yourself. Watch the town try to solve it."
        />
      ) : g.phase === "night" && role ? (
        <>
          <h1 className="font-display text-3xl font-extrabold">
            {r === "mafia"
              ? "Who should disappear?"
              : r === "doctor"
                ? "Who will you protect?"
                : r === "detective"
                  ? "Who will you investigate?"
                  : "Close your eyes"}
          </h1>
          <p className="text-muted">
            {r === "mafia"
              ? "Your team's most popular target is chosen. A tie means no attack."
              : r === "doctor"
                ? "You may protect yourself or someone else."
                : r === "detective"
                  ? "Your result arrives privately in the morning."
                  : "Tap below, then wait quietly for morning."}
          </p>
          {r === "villager" ? (
            <button
              className="btn btn-primary"
              disabled={me?.ready}
              onClick={() => send({ type: "nightAction" })}
            >
              {me?.ready ? "🌙 Sleeping…" : "🌙 I'm asleep"}
            </button>
          ) : (
            <OptionList
              options={targets
                .filter((p) =>
                  r === "mafia"
                    ? ![hub.me!.id, ...(me?.teammates ?? [])].includes(p.id)
                    : r === "detective"
                      ? p.id !== hub.me!.id
                      : true,
                )
                .map((p) => {
                  const by = Object.entries(me?.teamPicks ?? {})
                    .filter(([, target]) => target === p.id)
                    .map(([id]) => player(hub, id)?.name ?? "A teammate");
                  return {
                    value: p.id,
                    label: (
                      <span>
                        {p.avatar} {p.name}
                      </span>
                    ),
                    hint: by.length ? `🕵️ ${by.join(", ")} picked this` : undefined,
                  };
                })}
              value={me?.target ?? null}
              onPick={(target) => send({ type: "nightAction", target })}
            />
          )}
          {r === "mafia" && (me?.teammates.length ?? 0) > 0 && (
            <p className="text-center text-sm text-muted">
              {Object.keys(me?.teamPicks ?? {}).length
                ? "Agree on one target: a split vote means no attack."
                : "Your teammates' picks show up here as they choose."}
            </p>
          )}
          {me?.ready && (
            <p className="text-center font-semibold text-good">
              🔒 Your choice is secret. Stay quiet.
            </p>
          )}
        </>
      ) : g.phase === "vote" ? (
        <>
          <h1 className="font-display text-3xl font-extrabold">
            Who is the Mafia?
          </h1>
          <OptionList
            options={[
              ...targets
                .filter((p) => p.id !== hub.me!.id)
                .map((p) => ({
                  value: p.id,
                  label: (
                    <>
                      {p.avatar} {p.name}
                    </>
                  ),
                })),
              { value: "skip", label: <>🕊️ Spare everyone</> },
            ]}
            value={me?.vote ?? null}
            onPick={(target) => send({ type: "vote", target })}
          />
        </>
      ) : (
        <>
          <Status
            emoji={g.phase === "discuss" ? "💬" : "🌅"}
            title={NARRATION[g.phase][0]}
            body={
              g.phase === "discuss"
                ? "Talk together. Ask questions. Keep your story straight."
                : g.eliminated
                  ? `${player(hub, g.eliminated)?.name ?? "A player"} is out.`
                  : g.message
            }
          />
          {me?.intel && (
            <div className="border-l-4 border-side-a bg-panel p-4">
              <p className="text-xs font-bold uppercase tracking-wider text-side-a">
                For the detective only
              </p>
              <p className="mt-2 font-semibold">
                {player(hub, me.intel.target)?.name ?? "That player"}{" "}
                {me.intel.mafia ? "is Mafia." : "is not Mafia."}
              </p>
              {me.intelHistory.length > 1 && (
                <ul className="mt-3 flex flex-col gap-1 border-t border-line pt-3 text-sm text-muted">
                  {me.intelHistory.slice(0, -1).map((h) => (
                    <li key={h.day}>
                      Night {h.day}: {player(hub, h.target)?.name ?? "A former player"}{" "}
                      {h.mafia ? "is Mafia" : "is not Mafia"}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </>
      )}
      {controls}
    </>
  );
}
export function MafiaSettings({
  settings,
  sendHub,
}: {
  hub: HubView;
  settings: unknown;
  sendHub: SendFn;
}) {
  const s = settings as Settings;
  const patch = (patch: Partial<Settings>) =>
    sendHub({ type: "gameSettings", patch });
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted">
        5–7 players: one Mafia. 8–12: two Mafia. Every game includes a doctor
        and detective.
      </p>
      <Choice
        label="Night"
        value={s.nightSeconds}
        options={[30, 45, 60].map((value) => ({ value, label: `${value}s` }))}
        onChange={(nightSeconds) => patch({ nightSeconds })}
      />
      <Choice
        label="Discussion"
        value={s.discussionSeconds}
        options={[60, 90, 120, 180].map((value) => ({
          value,
          label: `${value}s`,
        }))}
        onChange={(discussionSeconds) => patch({ discussionSeconds })}
      />
      <Choice
        label="Voting"
        value={s.voteSeconds}
        options={[20, 30, 45].map((value) => ({ value, label: `${value}s` }))}
        onChange={(voteSeconds) => patch({ voteSeconds })}
      />
      <Choice
        label="Reveal eliminated roles"
        value={s.revealRoles}
        options={[
          { value: true, label: "Yes" },
          { value: false, label: "Keep the mystery" },
        ]}
        onChange={(revealRoles) => patch({ revealRoles })}
      />
    </div>
  );
}
export const mafiaSummary = (s: Settings) => [
  "Secret roles",
  `${s.discussionSeconds}s discussions`,
  s.revealRoles ? "Roles revealed on elimination" : "Roles stay secret",
];
