"use client";

// House deck list + editor. Works against either /api/house (deck key) or
// /api/rooms/[code]/house (host seat), which share the same request shapes.

import { useEffect, useState } from "react";
import { DECKS } from "@/content/meta";
import type { Card, Heat } from "@/games/sway/types";
import { CardFace } from "@/components/ui";
import { ConfirmDialog } from "@/components/ConfirmDialog";

type HouseCard = Card & { houseCardId: string; createdAt: number };

const SUBJECTS = [{ id: "custom", name: "Room-made" }, ...DECKS.map((d) => ({ id: d.id, name: d.name }))];

export function HouseDeckList({ endpoint, token, compact = false }: { endpoint: string; token: string; compact?: boolean }) {
  const [cards, setCards] = useState<HouseCard[] | null>(null);
  const [reload, setReload] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    fetch(endpoint, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" })
      .then(async (res) => {
        const body = await res.json().catch(() => null);
        if (!live) return;
        if (!res.ok) setError(body?.error ?? "Couldn't load the house deck.");
        else setCards(body?.cards ?? []);
      })
      .catch(() => live && setError("Couldn't load the house deck."));
    return () => {
      live = false;
    };
  }, [endpoint, token, reload]);

  async function call(method: string, body?: object, query = "") {
    try {
      const res = await fetch(`${endpoint}${query}`, {
        method,
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: body ? JSON.stringify(body) : undefined,
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        setError(json?.error ?? "Couldn't update the house deck. Try again.");
        return false;
      }
      setError(null);
      setReload((n) => n + 1);
      return true;
    } catch {
      setError("Couldn't reach the server. Check your connection and try again.");
      return false;
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {error && (
        <p role="alert" className="text-accent">
          {error}
        </p>
      )}
      {cards === null ? (
        <p className="waiting-dots text-muted">Loading</p>
      ) : cards.length === 0 ? (
        <div className={`panel text-center ${compact ? "p-5" : "p-8"}`}>
          <div className="text-5xl">🗃️</div>
          <p className="mt-3 text-lg">No house cards yet.</p>
          <p className="text-muted">Play Crowd mode and vote “Keep” on the best player-written cards.</p>
        </div>
      ) : (
        <ul className="flex flex-col gap-4">
          {cards.map((c) => (
            <li key={c.houseCardId} className="anim-rise">
              {editing === c.houseCardId ? (
                <Editor
                  card={c}
                  onCancel={() => setEditing(null)}
                  onSave={async (card) => {
                    if (await call("PATCH", { id: c.houseCardId, card })) setEditing(null);
                  }}
                />
              ) : (
                <div className="flex flex-col gap-2">
                  <CardFace card={{ ...c, source: "house" }} size="phone" />
                  <div className="flex flex-wrap gap-2 text-sm">
                    <span className="chip">{SUBJECTS.find((s) => s.id === c.deck)?.name ?? c.deck}</span>
                    <span className="chip">{"🔥".repeat(c.heat)}</span>
                    <button className="btn min-h-11 py-1" onClick={() => setEditing(c.houseCardId)}>
                      Edit
                    </button>
                    <button className="btn min-h-11 py-1" onClick={() => call("POST", { id: c.houseCardId })}>
                      Duplicate
                    </button>
                    <button
                      className="btn btn-danger min-h-11 py-1"
                      onClick={() => setRemovingId(c.houseCardId)}
                    >
                      Remove
                    </button>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      <ConfirmDialog
        dialog={
          removingId
            ? {
                kind: "confirm",
                title: "Remove card?",
                message: "Remove this card from the house deck?",
                danger: true,
                onConfirm: () => {
                  void call("DELETE", undefined, `?id=${removingId}`);
                },
              }
            : null
        }
        onClose={() => setRemovingId(null)}
      />
    </div>
  );
}

function Editor({ card, onSave, onCancel }: { card: HouseCard; onSave: (c: Partial<Card>) => void; onCancel: () => void }) {
  const [d, setD] = useState({
    format: card.format,
    text: card.text ?? "",
    sideA: card.sideA ?? "",
    sideB: card.sideB ?? "",
    context: card.context ?? "",
    heat: card.heat,
    deck: card.deck,
  });
  return (
    <div className="panel flex flex-col gap-3 p-4">
      <div className="flex gap-2">
        {(["position", "versus"] as const).map((f) => (
          <button key={f} className="chip" aria-pressed={d.format === f} onClick={() => setD({ ...d, format: f })}>
            {f === "position" ? "Agree / Disagree" : "Versus"}
          </button>
        ))}
      </div>
      {d.format === "position" ? (
        <textarea className="field" value={d.text} maxLength={140} onChange={(e) => setD({ ...d, text: e.target.value })} />
      ) : (
        <div className="grid grid-cols-2 gap-2">
          <input className="field" value={d.sideA} maxLength={60} onChange={(e) => setD({ ...d, sideA: e.target.value })} placeholder="Side A" />
          <input className="field" value={d.sideB} maxLength={60} onChange={(e) => setD({ ...d, sideB: e.target.value })} placeholder="Side B" />
        </div>
      )}
      <input className="field" value={d.context} maxLength={160} onChange={(e) => setD({ ...d, context: e.target.value })} placeholder="Context (optional)" />
      <div className="flex flex-wrap gap-2">
        {([1, 2, 3] as Heat[]).map((h) => (
          <button key={h} className="chip" aria-pressed={d.heat === h} onClick={() => setD({ ...d, heat: h })}>
            {"🔥".repeat(h)}
          </button>
        ))}
        <select className="field w-auto" value={d.deck} onChange={(e) => setD({ ...d, deck: e.target.value })} aria-label="Subject">
          {SUBJECTS.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <button className="btn" onClick={onCancel}>
          Cancel
        </button>
        <button className="btn btn-primary" onClick={() => onSave(d)}>
          Save
        </button>
      </div>
    </div>
  );
}
