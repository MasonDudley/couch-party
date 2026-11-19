"use client";
import { useEffect, useState } from "react";
import {
  AnswerBox,
  Choice,
  HostBar,
  SecondsLeft,
  Status,
} from "@/components/game";
import { DrawingPad, DrawingPicture } from "@/components/drawing";
import { Avatar, TimerRing } from "@/components/ui";
import { seats } from "@/lib/client/storage";
import type { HubView } from "@/lib/hub/view";
import type { SendFn } from "@/games/screens";
import type { Chain, DoodleView, Entry, Settings } from "./module";
const player = (h: HubView, id: string | null) =>
  h.players.find((p) => p.id === id);
function Frame({
  entry,
  hub,
  large = false,
}: {
  entry: Entry;
  hub: HubView;
  large?: boolean;
}) {
  const author = player(hub, entry.author);
  return (
    <div className="flex min-h-0 flex-col gap-3">
      <div className="flex items-center gap-2 text-muted">
        {author && <Avatar player={author} size={32} />}
        <span>
          {entry.kind === "word"
            ? "The original prompt"
            : entry.kind === "pass" && entry.text === "Player left"
              ? "A player left the room"
              : `${author?.name ?? "A former player"} ${entry.kind === "draw" ? "drew" : entry.kind === "guess" ? "guessed" : "missed this pass"}`}
        </span>
      </div>
      {entry.kind === "draw" ? (
        <DrawingPicture
          strokes={entry.strokes ?? []}
          aspect={entry.aspect}
          maxHeight={large ? "calc(45 * var(--tv-vh))" : "calc(32 * var(--tv-vh))"}
        />
      ) : (
        <p
          className={`font-display font-extrabold break-words ${large ? "text-[length:clamp(2rem,calc(4*var(--tv-vw)),5rem)]" : "text-xl"}`}
        >
          {entry.text ?? "No contribution this time"}
        </p>
      )}
    </div>
  );
}
export function DoodleTv({
  hub,
  game: g,
  seconds,
  paused,
}: {
  hub: HubView;
  game: DoodleView;
  seconds: number;
  paused: boolean;
}) {
  if (g.phase === "recap")
    return (
      <div className="flex min-h-0 flex-1 flex-col gap-5">
        <div>
          <p className="game-kicker">
            Every chain, every questionable masterpiece
          </p>
          <h1 className="game-title mt-3">
            A picture was worth… a wild guess.
          </h1>
          <p className="mt-2 text-xl text-muted">
            No winners here. Just excellent evidence that nobody should quit
            their day job.
          </p>
        </div>
        <div className="grid min-h-0 flex-1 grid-cols-2 gap-5 overflow-y-auto">
          {g.allChains?.map((c) => (
            <div key={c.owner} className="tv-option">
              <p className="mb-4 text-xl font-bold">
                {player(hub, c.owner)?.name ?? "A former player"}&apos;s chain
              </p>
              <div className="grid grid-cols-2 gap-4">
                {c.entries.map((e, i) => (
                  <Frame key={i} entry={e} hub={hub} />
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  if (g.phase === "replay" && g.chain) {
    const entries = g.chain.entries;
    const current = entries[entries.length - 1];
    return (
      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_280px] gap-8">
        <div className="flex min-h-0 flex-col gap-5">
          <div>
            <p className="game-kicker">
              {player(hub, g.chain.owner)?.name ?? "A former player"}&apos;s telephone chain
            </p>
            <h1 className="game-title mt-2">
              {current.kind === "word"
                ? "It started with…"
                : current.kind === "draw"
                  ? "Then someone drew…"
                  : "Which became…"}
            </h1>
          </div>
          <div className="anim-pop min-h-0 flex-1">
            <Frame entry={current} hub={hub} large />
          </div>
          <p className="text-lg text-muted">
            Frame {g.replayEntry + 1} of {g.chain.length} · The host controls
            the replay.
          </p>
        </div>
        <aside className="flex min-h-0 flex-col gap-4 overflow-y-auto border-l border-line pl-6">
          {entries.slice(0, -1).map((e, i) => (
            <div key={i} className="border-b border-line pb-4">
              <Frame entry={e} hub={hub} />
            </div>
          ))}
          {entries.length === 1 && (
            <p className="text-muted">
              Watch this perfectly reasonable idea unravel.
            </p>
          )}
        </aside>
      </div>
    );
  }
  return (
    <div className="flex min-h-0 flex-1 items-center justify-between gap-10">
      <div className="max-w-4xl">
        <p className="game-kicker mb-5">Doodle Telephone · Pass {g.step + 1}</p>
        <div className="mb-5 text-8xl">{g.phase === "draw" ? "✏️" : "💭"}</div>
        <h1 className="game-title">
          {g.phase === "draw"
            ? "Draw what you were given."
            : "What on earth is that?"}
        </h1>
        <p className="mt-6 text-2xl text-muted">
          {g.phase === "draw"
            ? "Your secret prompt is on your phone. Draw with your finger, then pass it on. No words or letters."
            : "Study the drawing on your phone. Write what you think it is, then pass it on."}
        </p>
        <p className="mt-4 text-xl text-muted">
          Keep it secret. The big reveal comes at the end.
        </p>
        <ol className="mt-10 flex flex-wrap items-center gap-2" aria-label="Chain progress">
          {Array.from({ length: g.steps }, (_, i) => (
            <li
              key={i}
              className={`doodle-step ${i < g.step ? "done" : i === g.step ? "now" : ""}`}
            >
              {i % 2 === 0 ? "✏️" : "💭"}
            </li>
          ))}
        </ol>
      </div>
      <aside className="shrink-0 text-center">
        <TimerRing
          seconds={seconds}
          total={(g.meta.timerTotal ?? 90000) / 1000}
          paused={paused}
        />
        <p className="mt-5 text-2xl font-bold">
          {g.done} / {g.total} ready
        </p>
      </aside>
    </div>
  );
}
function DoodlePhoneRecap({
  hub,
  game: g,
  token,
}: {
  hub: HubView;
  game: DoodleView;
  token?: string;
}) {
  const allChains = g.allChains;
  const count = allChains?.length ?? g.chainCount;
  const [selectedTab, setSelectedTab] = useState(0);
  const [cachedChains, setCachedChains] = useState<Record<number, Chain>>({});
  const [failedTab, setFailedTab] = useState<{
    index: number;
    message: string;
  } | null>(null);
  const [retryTick, setRetryTick] = useState(0);

  const activeIndex = count > 0 ? Math.min(selectedTab, count - 1) : 0;
  const activeChain: Chain | null = allChains
    ? (allChains[activeIndex] ?? null)
    : (cachedChains[activeIndex] ??
      (g.chain && g.chain.index === activeIndex
        ? { owner: g.chain.owner, entries: g.chain.entries }
        : null));
  const hasChain = activeChain !== null;
  const error = failedTab?.index === activeIndex ? failedTab.message : null;
  const loading = !allChains && count > 0 && !hasChain && !error;

  useEffect(() => {
    if (allChains || count === 0 || hasChain) return;
    const controller = new AbortController();
    const authToken = token ?? seats.get(hub.code)?.token ?? null;
    const headers: Record<string, string> = {};
    if (authToken) headers.Authorization = `Bearer ${authToken}`;
    (async () => {
      try {
        const res = await fetch(
          `/api/rooms/${hub.code}/chain?i=${activeIndex}`,
          {
            headers,
            cache: "no-store",
            signal: controller.signal,
          },
        );
        const body = (await res.json().catch(() => ({}))) as {
          chain?: Chain;
          error?: string;
        };
        if (controller.signal.aborted) return;
        if (!res.ok || !body.chain) {
          setFailedTab({
            index: activeIndex,
            message: body.error ?? "Couldn't load this chain.",
          });
          return;
        }
        const loaded = body.chain;
        setFailedTab((cur) => (cur?.index === activeIndex ? null : cur));
        setCachedChains((prev) =>
          prev[activeIndex] ? prev : { ...prev, [activeIndex]: loaded },
        );
      } catch {
        if (controller.signal.aborted) return;
        setFailedTab({
          index: activeIndex,
          message: "Couldn't load this chain.",
        });
      }
    })();
    return () => controller.abort();
  }, [allChains, count, hasChain, hub.code, activeIndex, token, retryTick]);

  return (
    <div className="flex flex-col gap-4">
      <div className="text-center">
        <div className="text-5xl" aria-hidden>
          🎨
        </div>
        <h1 className="mt-2 font-display text-3xl font-extrabold">
          A room full of masterpieces
        </h1>
        <p className="mt-1 text-base text-muted">
          No winners here. Tap any chain to see how it unraveled.
        </p>
      </div>
      {count > 0 && (
        <div
          className="flex flex-wrap gap-2"
          role="tablist"
          aria-label="Telephone chains"
        >
          {Array.from({ length: count }, (_, i) => {
            const ownerId =
              g.chainOwners?.[i] ?? allChains?.[i]?.owner ?? null;
            const ownerName = player(hub, ownerId)?.name;
            const selected = activeIndex === i;
            return (
              <button
                key={i}
                type="button"
                role="tab"
                aria-selected={selected}
                className="chip"
                onClick={() => {
                  if (failedTab?.index === i) {
                    setFailedTab(null);
                    setRetryTick((n) => n + 1);
                  }
                  setSelectedTab(i);
                }}
              >
                {ownerName ? `${i + 1}. ${ownerName}` : `Chain ${i + 1}`}
              </button>
            );
          })}
        </div>
      )}
      {loading ? (
        <p className="panel p-4 text-center text-muted" aria-live="polite">
          Loading chain…
        </p>
      ) : error ? (
        <div className="panel flex flex-col items-center gap-3 p-4 text-center">
          <p className="text-muted">{error}</p>
          <button
            type="button"
            className="btn btn-ghost min-h-10 px-4 text-sm"
            onClick={() => {
              setFailedTab(null);
              setRetryTick((n) => n + 1);
            }}
          >
            Try again
          </button>
        </div>
      ) : activeChain && activeChain.entries.length > 0 ? (
        <section
          className="flex flex-col gap-3"
          aria-label={`${player(hub, activeChain.owner)?.name ?? "A former player"}'s chain`}
        >
          <h2 className="font-display text-xl font-extrabold">
            {player(hub, activeChain.owner)?.name ?? "A former player"}&apos;s
            chain
          </h2>
          {activeChain.entries.map((entry, i) => (
            <div key={i} className="panel p-4">
              <Frame entry={entry} hub={hub} />
            </div>
          ))}
        </section>
      ) : (
        <p className="panel p-4 text-center text-muted">
          No drawings were recorded this game.
        </p>
      )}
    </div>
  );
}
export function DoodlePhone({
  hub,
  game: g,
  sendGame,
  seconds,
  token,
}: {
  hub: HubView;
  game: DoodleView;
  sendGame: SendFn;
  seconds: number | null;
  token?: string;
}) {
  const send = (a: unknown) =>
    sendGame({ ...(a as object), phaseId: g.phaseId });
  const replay = g.phase === "replay";
  if (g.phase === "recap")
    return (
      <DoodlePhoneRecap
        key={`${hub.code}:${hub.gameNumber}`}
        hub={hub}
        game={g}
        token={token}
      />
    );
  const replayEntries = replay ? (g.chain?.entries ?? []) : [];
  const currentEntry = replayEntries[replayEntries.length - 1] ?? null;
  const earlierEntries = replayEntries.slice(0, -1);
  return (
    <>
      <div className="flex items-center justify-between">
        <span className="text-sm font-semibold text-muted">
          {replay
            ? `Chain ${g.replayChain + 1} of ${g.chainCount}`
            : `Pass ${g.step + 1} of ${g.steps}`}
        </span>
        <SecondsLeft seconds={seconds} paused={g.meta.pausedMs !== null} />
      </div>
      {replay ? (
        <>
          {g.chain && currentEntry ? (
            <div className="flex flex-col gap-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-muted">
                  {player(hub, g.chain.owner)?.name ?? "A former player"}&apos;s
                  telephone chain
                </p>
                <h1 className="mt-1 font-display text-2xl font-extrabold">
                  {currentEntry.kind === "word"
                    ? "It started with…"
                    : currentEntry.kind === "draw"
                      ? "Then someone drew…"
                      : "Which became…"}
                </h1>
              </div>
              <div
                key={`${g.replayChain}:${g.replayEntry}`}
                className="anim-pop panel p-4"
              >
                <Frame entry={currentEntry} hub={hub} />
              </div>
              <p className="text-sm text-muted">
                Frame {g.replayEntry + 1} of {g.chain.length}
                {hub.me?.isHost ? "" : " · The host controls the replay."}
              </p>
              {earlierEntries.length > 0 && (
                <section
                  className="flex flex-col gap-3 border-t border-line pt-3"
                  aria-label="Earlier in this chain"
                >
                  <p className="text-xs font-bold uppercase tracking-wider text-muted">
                    Earlier in this chain
                  </p>
                  {earlierEntries.map((entry, i) => (
                    <div key={i} className="panel p-3">
                      <Frame entry={entry} hub={hub} />
                    </div>
                  ))}
                </section>
              )}
            </div>
          ) : (
            <Status
              emoji="🍿"
              title="Watch the chain unravel"
              body="Waiting for the next frame."
            />
          )}
          {hub.me?.isHost && (
            <div className="flex flex-wrap gap-2">
              {Array.from({ length: g.chainCount }, (_, i) => {
                const ownerName = player(hub, g.chainOwners?.[i] ?? null)?.name;
                return (
                  <button
                    key={i}
                    className="chip"
                    aria-pressed={g.replayChain === i}
                    onClick={() => send({ type: "replay", chain: i, entry: 0 })}
                  >
                    {ownerName ? `${i + 1}. ${ownerName}` : `Chain ${i + 1}`}
                  </button>
                );
              })}
            </div>
          )}
        </>
      ) : !g.me?.canPlay ? (
        <Status
          emoji="👋"
          title="Enjoy the art show"
          body="You joined after the drawing chains began. You'll draw in the next game."
        />
      ) : g.me.submission ? (
        <Status
          emoji="📨"
          title="Passed on!"
          body="Your contribution is locked in. Wait for the next mysterious masterpiece."
        />
      ) : (
        <>
          <h1 className="font-display text-3xl font-extrabold">
            {g.phase === "draw" ? "Draw this" : "What's this drawing?"}
          </h1>
          {g.me.prompt?.kind === "draw" ? (
            <DrawingPicture
              strokes={g.me.prompt.strokes ?? []}
              aspect={g.me.prompt.aspect}
              maxHeight="55svh"
            />
          ) : (
            <p className="border-l-4 border-side-a bg-panel p-4 text-2xl font-bold break-words">
              {g.me.prompt?.kind === "pass"
                ? "The last person missed their turn. Invent something funny!"
                : g.me.prompt?.text}
            </p>
          )}
          {g.phase === "draw" ? (
            <DrawingPad
              key={g.step}
              draftKey={`cp.drawing.${hub.code}.${hub.gameNumber}.${g.step}.${hub.me?.id}`}
              prompt={
                g.me.prompt?.kind === "pass"
                  ? "Anything funny! (The last person missed their turn.)"
                  : (g.me.prompt?.text ?? "")
              }
              seconds={seconds}
              paused={g.meta.pausedMs !== null}
              onSubmit={(strokes, aspect) =>
                send({ type: "draw", strokes, aspect })
              }
            />
          ) : (
            <AnswerBox
              draftKey={`cp.guess.${hub.code}.${hub.gameNumber}.${g.step}.${hub.me?.id}`}
              label="Your best guess"
              placeholder="I think it's…"
              maxLength={100}
              submitted={null}
              onSubmit={(text) => send({ type: "guess", text })}
              seconds={seconds}
              paused={g.meta.pausedMs !== null}
              autoSubmit
            />
          )}
        </>
      )}
      {hub.me?.isHost && (
        <HostBar
          primary={{
            label: replay
              ? g.replayEntry + 1 === g.chain?.length
                ? g.replayChain + 1 === g.chainCount
                  ? "Show all the chains"
                  : "Next chain →"
                : "Reveal the next frame →"
              : `Pass everyone's work (${g.done}/${g.total} ready)`,
            onClick: () => send({ type: "advance" }),
            quiet: !replay && g.done < g.total,
          }}
          timed={g.meta.timerTotal !== null}
          paused={g.meta.pausedMs !== null}
          send={send}
        />
      )}
    </>
  );
}
export function DoodleSettings({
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
      <Choice
        label="Chain length"
        value={s.steps}
        options={[
          { value: 0, label: "A pass per player" },
          { value: 4, label: "Up to 4 passes" },
          { value: 6, label: "Up to 6 passes" },
          { value: 8, label: "Up to 8 passes" },
        ]}
        onChange={(steps) => patch({ steps })}
      />
      <p className="-mt-2 text-sm text-muted">
        Chains always end on a guess, so an odd number of players skips one
        pass.
      </p>
      <Choice
        label="Drawing time"
        value={s.drawSeconds}
        options={[60, 90, 120].map((value) => ({ value, label: `${value}s` }))}
        onChange={(drawSeconds) => patch({ drawSeconds })}
      />
      <Choice
        label="Guessing time"
        value={s.guessSeconds}
        options={[30, 45, 60].map((value) => ({ value, label: `${value}s` }))}
        onChange={(guessSeconds) => patch({ guessSeconds })}
      />
    </div>
  );
}
export const doodleSummary = (s: Settings) => [
  s.steps ? `Up to ${s.steps} passes` : "A pass per player",
  `${s.drawSeconds}s to draw`,
  "Just for laughs",
];
