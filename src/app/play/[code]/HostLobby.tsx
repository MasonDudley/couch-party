"use client";

import { useState } from "react";
import { HouseDeckList } from "@/components/HouseDeck";
import { DECKS } from "@/content";
import type { Action, SettingsPatch } from "@/lib/game/types";
import type { RoomView } from "@/lib/game/view";

type Send = (a: Action) => Promise<boolean>;

function Choice<T extends string | number | boolean>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: { value: T; label: string; disabled?: boolean }[];
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <fieldset>
      <legend className="mb-2 text-sm font-semibold uppercase tracking-wider text-muted">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => (
          <button
            key={String(o.value)}
            type="button"
            className="chip"
            aria-pressed={o.value === value}
            disabled={o.disabled}
            onClick={() => onChange(o.value)}
          >
            {o.label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

export function HostLobby({ view, send, token }: { view: RoomView; send: Send; token: string }) {
  const s = view.settings;
  const [topic, setTopic] = useState(s.crowd.topic);
  const [deckOpen, setDeckOpen] = useState(false);
  const patch = (p: SettingsPatch) => send({ type: "settings", patch: p });
  const toggleDeck = (id: string) =>
    patch({ decks: s.decks.includes(id) ? s.decks.filter((d) => d !== id) : [...s.decks, id] });
  const usesBuiltIn = s.mode === "classic" || s.mode === "house" || (s.mode === "crowd" && s.crowd.pool === "mixed");
  const canStart =
    view.players.length >= 2 &&
    (s.mode === "crowd" || (s.mode === "house" ? view.houseCount > 0 || s.decks.length > 0 : s.decks.length > 0));

  async function quickPlay(deck: string) {
    if (await patch({ mode: "classic", decks: [deck], rounds: 5, timerPreset: "standard" })) {
      await send({ type: "start" });
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <section className="panel p-4">
        <h2 className="font-display text-xl font-bold">⚡ Quick play</h2>
        <p className="mb-3 text-sm text-muted">Tap a subject to start 5 cards right away.</p>
        <div className="grid grid-cols-2 gap-2">
          {DECKS.map((d) => (
            <button
              key={d.id}
              className="btn min-h-14 justify-start text-left text-base"
              style={{ borderColor: d.accent }}
              disabled={view.players.length < 2}
              onClick={() => quickPlay(d.id)}
            >
              {d.name}
            </button>
          ))}
        </div>
        {view.players.length < 2 && <p className="mt-2 text-sm text-muted">Waiting for at least one more player…</p>}
      </section>

      <section className="panel flex flex-col gap-5 p-4">
        <h2 className="font-display text-xl font-bold">🎛️ Custom game</h2>
        <Choice
          label="Mode"
          value={s.mode}
          onChange={(mode) => patch({ mode, rounds: mode === "crowd" ? 0 : s.rounds === 0 ? 5 : s.rounds })}
          options={[
            { value: "classic", label: "Classic" },
            { value: "crowd", label: "Crowd (write cards)" },
            { value: "house", label: `House deck (${view.houseCount})`, disabled: view.houseCount === 0 },
          ]}
        />

        {s.mode === "crowd" && (
          <>
            <Choice
              label="Cards per player"
              value={s.crowd.cardsPerPlayer}
              onChange={(n) => patch({ crowd: { cardsPerPlayer: n } })}
              options={[
                { value: 1, label: "1" },
                { value: 2, label: "2" },
                { value: 3, label: "3" },
              ]}
            />
            <Choice
              label="Card type"
              value={s.crowd.format}
              onChange={(format) => patch({ crowd: { format } })}
              options={[
                { value: "any", label: "Player's choice" },
                { value: "position", label: "Agree / Disagree" },
                { value: "versus", label: "Versus matchups" },
              ]}
            />
            <Choice
              label="Card pool"
              value={s.crowd.pool}
              onChange={(pool) => patch({ crowd: { pool } })}
              options={[
                { value: "mixed", label: "Mix with built-in decks" },
                { value: "custom", label: "Our cards only" },
              ]}
            />
            <label className="flex flex-col gap-2">
              <span className="text-sm font-semibold uppercase tracking-wider text-muted">Topic (optional)</span>
              <input
                className="field"
                value={topic}
                maxLength={60}
                placeholder="Open topic, or e.g. “superheroes”"
                onChange={(e) => setTopic(e.target.value)}
                onBlur={() => topic !== s.crowd.topic && patch({ crowd: { topic } })}
              />
            </label>
          </>
        )}

        {usesBuiltIn && (
          <fieldset>
            <legend className="mb-2 text-sm font-semibold uppercase tracking-wider text-muted">
              {s.mode === "classic" ? "Decks" : "Built-in decks to mix in"}
            </legend>
            <div className="flex flex-col gap-2">
              {DECKS.map((d) => {
                const on = s.decks.includes(d.id);
                const count = [1, 2, 3].filter((h) => h <= s.maxHeat).reduce((n, h) => n + d.counts[h as 1 | 2 | 3], 0);
                return (
                  <button
                    key={d.id}
                    type="button"
                    aria-pressed={on}
                    onClick={() => toggleDeck(d.id)}
                    className="flex items-center gap-3 rounded-2xl border-2 p-3 text-left"
                    style={{ borderColor: on ? d.accent : "var(--line)", background: on ? `${d.accent}22` : "transparent" }}
                  >
                    <span className="text-xl" aria-hidden>
                      {on ? "☑️" : "⬜"}
                    </span>
                    <span className="flex-1">
                      <span className="block font-bold">{d.name}</span>
                      <span className="block text-sm text-muted">{d.tagline}</span>
                    </span>
                    <span className="text-sm text-muted">{count}</span>
                  </button>
                );
              })}
            </div>
          </fieldset>
        )}

        {s.mode !== "house" && view.houseCount > 0 && (
          <Choice
            label={`Include house deck (${view.houseCount} cards)`}
            value={s.useHouseDeck}
            onChange={(useHouseDeck) => patch({ useHouseDeck })}
            options={[
              { value: true, label: "Yes" },
              { value: false, label: "No" },
            ]}
          />
        )}

        <Choice
          label="Maximum heat"
          value={s.maxHeat}
          onChange={(maxHeat) => patch({ maxHeat })}
          options={[
            { value: 1, label: "🔥 Light" },
            { value: 2, label: "🔥🔥 Lively" },
            { value: 3, label: "🔥🔥🔥 Intense" },
          ]}
        />
        <Choice
          label="Length"
          value={s.rounds}
          onChange={(rounds) => patch({ rounds })}
          options={[
            { value: 3, label: "3 cards" },
            { value: 5, label: "5" },
            { value: 8, label: "8" },
            { value: 10, label: "10" },
            { value: 15, label: "15" },
            { value: 0, label: s.mode === "crowd" ? "Every card" : "All" },
          ]}
        />
        <Choice
          label="Timers"
          value={s.timerPreset}
          onChange={(timerPreset) => patch({ timerPreset })}
          options={[
            { value: "quick", label: "Quick · 60s" },
            { value: "standard", label: "Standard · 90s" },
            { value: "long", label: "Long · 2½ min" },
          ]}
        />

        <details className="rounded-2xl bg-white/5 p-3">
          <summary className="cursor-pointer font-semibold">More options</summary>
          <div className="mt-4 flex flex-col gap-5">
            <Choice
              label="Keep a custom card when"
              value={s.keepThreshold}
              onChange={(keepThreshold) => patch({ keepThreshold })}
              options={[
                { value: "majority", label: "Majority" },
                { value: "sixty", label: "60%" },
                { value: "unanimous", label: "Everyone" },
                { value: "host", label: "Host decides" },
              ]}
            />
            <Choice
              label="Reveal card authors"
              value={s.authorReveal}
              onChange={(authorReveal) => patch({ authorReveal })}
              options={[
                { value: "each", label: "After each card" },
                { value: "end", label: "At the end" },
                { value: "never", label: "Never" },
              ]}
            />
            <Choice
              label="Skip requests needed"
              value={s.skipThreshold}
              onChange={(skipThreshold) => patch({ skipThreshold })}
              options={[
                { value: 0, label: "Auto" },
                { value: 1, label: "1" },
                { value: 2, label: "2" },
                { value: 3, label: "3" },
              ]}
            />
            <Choice
              label="Late joiners"
              value={s.allowLateJoin}
              onChange={(allowLateJoin) => patch({ allowLateJoin })}
              options={[
                { value: true, label: "Allowed" },
                { value: false, label: "Locked" },
              ]}
            />
          </div>
        </details>

        <button className="btn btn-primary text-xl" disabled={!canStart} onClick={() => send({ type: "start" })}>
          {s.mode === "crowd" ? "Start writing cards" : "Start game"}
        </button>
        {!canStart && (
          <p className="-mt-3 text-center text-sm text-muted">
            {view.players.length < 2 ? "Need at least 2 players." : "Pick at least one deck."}
          </p>
        )}
      </section>
      <section className="panel p-4">
        <button className="flex w-full items-center justify-between font-display text-xl font-bold" aria-expanded={deckOpen} onClick={() => setDeckOpen(!deckOpen)}>
          <span>🗃️ House deck ({view.houseCount})</span>
          <span className="text-sm font-normal text-muted">{deckOpen ? "Hide ▲" : "Manage ▼"}</span>
        </button>
        <p className="mt-1 text-sm text-muted">Cards your group voted to keep. They live with this TV.</p>
        {deckOpen && (
          <div className="mt-4">
            <HouseDeckList endpoint={`/api/rooms/${view.code}/house`} token={token} compact />
          </div>
        )}
      </section>
    </div>
  );
}
