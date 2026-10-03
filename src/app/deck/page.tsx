"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { DECKS } from "@/content";
import type { Card, Heat } from "@/lib/game/types";
import { houseKey, readHouseKey, setHouseKey, useStored } from "@/lib/client/storage";
import { CardFace, Logo, QR } from "@/components/ui";

type HouseCard = Card & { houseCardId: string; createdAt: number };

const SUBJECTS = [{ id: "custom", name: "Room-made" }, ...DECKS.map((d) => ({ id: d.id, name: d.name }))];

export default function DeckPage() {
  const key = useStored(readHouseKey);
  const [cards, setCards] = useState<HouseCard[] | null>(null);
  const [reload, setReload] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [share, setShare] = useState(false);

  // Adopt a deck shared via link, or create this device's key on first visit.
  useEffect(() => {
    const fromLink = new URLSearchParams(window.location.hash.slice(1)).get("key");
    if (fromLink) {
      history.replaceState(null, "", "/deck");
      if (fromLink !== readHouseKey() && confirm("Use the shared house deck on this device? This device will switch to that deck.")) {
        setHouseKey(fromLink);
        return;
      }
    }
    houseKey();
  }, []);

  useEffect(() => {
    if (!key) return;
    let live = true;
    fetch("/api/house", { headers: { Authorization: `Bearer ${key}` }, cache: "no-store" })
      .then(async (res) => {
        const body = await res.json();
        if (!live) return;
        if (!res.ok) setError(body.error);
        else setCards(body.cards);
      })
      .catch(() => live && setError("Couldn't load the house deck."));
    return () => {
      live = false;
    };
  }, [key, reload]);

  async function call(method: string, body?: object, query = "") {
    const res = await fetch(`/api/house${query}`, {
      method,
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    });
    const json = await res.json();
    if (!res.ok) setError(json.error);
    else setError(null);
    setReload((n) => n + 1);
    return res.ok;
  }

  const shareUrl = key ? `${window.location.origin}/deck#key=${key}` : "";

  return (
    <main className="stage min-h-dvh px-5 py-8">
      <div className="mx-auto flex max-w-3xl flex-col gap-6">
        <header className="flex items-center gap-4">
          <Link href="/" aria-label="Home">
            <Logo className="text-4xl" />
          </Link>
          <h1 className="font-display text-3xl font-bold">House deck</h1>
          <button className="btn ml-auto" onClick={() => setShare(!share)}>
            {share ? "Hide link" : "📱 Manage on phone"}
          </button>
        </header>
        <p className="text-muted">
          Cards your group voted to keep. This deck belongs to this device. Rooms created here can play from it.
        </p>
        {share && (
          <div className="panel flex flex-col items-center gap-3 p-6 text-center">
            <QR value={shareUrl} size={220} />
            <p className="text-sm text-muted">
              Anyone with this link can edit this house deck. Only share it with people you trust.
            </p>
          </div>
        )}
        {error && (
          <p role="alert" className="text-accent">
            {error}
          </p>
        )}
        {cards === null ? (
          <p className="text-muted">Loading…</p>
        ) : cards.length === 0 ? (
          <div className="panel p-8 text-center">
            <div className="text-5xl">🗃️</div>
            <p className="mt-3 text-lg">No house cards yet.</p>
            <p className="text-muted">Play Crowd mode and vote “Keep” on the best player-written cards.</p>
          </div>
        ) : (
          <ul className="flex flex-col gap-4">
            {cards.map((c) => (
              <li key={c.houseCardId}>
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
                        onClick={() => confirm("Remove this card from the house deck?") && call("DELETE", undefined, `?id=${c.houseCardId}`)}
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
      </div>
    </main>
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
