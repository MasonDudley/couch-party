"use client";

import { useState } from "react";
import { LIMITS } from "@/lib/game/engine";
import type { Action, Card, Format, Heat } from "@/lib/game/types";
import type { PublicCard, RoomView } from "@/lib/game/view";
import { CardFace } from "@/components/ui";

type Send = (a: Action) => Promise<boolean>;
type Draft = { format: Format; text: string; sideA: string; sideB: string; context: string; heat: Heat };

const emptyDraft = (format: Format): Draft => ({ format, text: "", sideA: "", sideB: "", context: "", heat: 1 });

function draftValid(d: Draft) {
  return d.format === "versus" ? d.sideA.trim() && d.sideB.trim() : d.text.trim();
}

function CardFields({ draft, setDraft, lockFormat }: { draft: Draft; setDraft: (d: Draft) => void; lockFormat: boolean }) {
  return (
    <div className="flex flex-col gap-4">
      {!lockFormat && (
        <div className="grid grid-cols-2 gap-2">
          {(["position", "versus"] as const).map((f) => (
            <button
              key={f}
              type="button"
              className="chip justify-center"
              aria-pressed={draft.format === f}
              onClick={() => setDraft({ ...draft, format: f })}
            >
              {f === "position" ? "Agree / Disagree" : "Versus"}
            </button>
          ))}
        </div>
      )}
      {draft.format === "position" ? (
        <label className="flex flex-col gap-2">
          <span className="font-semibold">Statement</span>
          <textarea
            className="field min-h-28"
            maxLength={LIMITS.statement}
            value={draft.text}
            placeholder="e.g. Cereal is a soup."
            onChange={(e) => setDraft({ ...draft, text: e.target.value })}
          />
          <span className="self-end text-xs text-muted">
            {draft.text.length}/{LIMITS.statement}
          </span>
        </label>
      ) : (
        <div className="grid grid-cols-2 gap-3">
          <label className="flex flex-col gap-2">
            <span className="font-semibold text-side-a">▲ Side A</span>
            <input
              className="field"
              maxLength={LIMITS.side}
              value={draft.sideA}
              placeholder="e.g. Batman"
              onChange={(e) => setDraft({ ...draft, sideA: e.target.value })}
            />
          </label>
          <label className="flex flex-col gap-2">
            <span className="font-semibold text-side-b">● Side B</span>
            <input
              className="field"
              maxLength={LIMITS.side}
              value={draft.sideB}
              placeholder="e.g. 50 angry geese"
              onChange={(e) => setDraft({ ...draft, sideB: e.target.value })}
            />
          </label>
        </div>
      )}
      <label className="flex flex-col gap-2">
        <span className="font-semibold">
          {draft.format === "versus" ? "Scenario or rules" : "Context"} <span className="font-normal text-muted">(optional)</span>
        </span>
        <input
          className="field"
          maxLength={LIMITS.context}
          value={draft.context}
          placeholder={draft.format === "versus" ? "Where, how, and what counts as winning" : "Any condition that sharpens it"}
          onChange={(e) => setDraft({ ...draft, context: e.target.value })}
        />
      </label>
      <fieldset>
        <legend className="mb-2 font-semibold">How spicy is it?</legend>
        <div className="flex gap-2">
          {([1, 2, 3] as const).map((h) => (
            <button
              key={h}
              type="button"
              className="chip"
              aria-pressed={draft.heat === h}
              onClick={() => setDraft({ ...draft, heat: h })}
            >
              {"🔥".repeat(h)}
            </button>
          ))}
        </div>
      </fieldset>
    </div>
  );
}

export function SubmitCards({ view, send }: { view: RoomView; send: Send }) {
  const s = view.settings.crowd;
  const lockFormat = s.format !== "any";
  const [draft, setDraft] = useState<Draft>(emptyDraft(s.format === "versus" ? "versus" : "position"));
  const [busy, setBusy] = useState(false);
  const mine = view.me?.submissions ?? [];
  const remaining = s.cardsPerPlayer - mine.length;
  const p = view.submitProgress!;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!draftValid(draft)) return;
    setBusy(true);
    const ok = await send({ type: "submit", id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`, card: draft });
    setBusy(false);
    if (ok) {
      if (navigator.vibrate) navigator.vibrate(20);
      setDraft(emptyDraft(draft.format));
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h1 className="font-display text-3xl font-extrabold">
          {remaining > 0 ? `Write ${remaining} more card${remaining > 1 ? "s" : ""}` : "All done! ✅"}
        </h1>
        <p className="text-muted">
          {s.topic ? `Topic: “${s.topic}”. ` : ""}
          Cards play anonymously. Make them debatable, with no single right answer.
        </p>
      </div>

      {remaining > 0 && (
        <form onSubmit={submit} className="panel flex flex-col gap-4 p-4">
          <CardFields draft={draft} setDraft={setDraft} lockFormat={lockFormat} />
          <button className="btn btn-primary text-lg" disabled={busy || !draftValid(draft)}>
            {busy ? "Sending…" : "Submit card"}
          </button>
        </form>
      )}

      {mine.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="font-semibold text-muted">Your cards</h2>
          {mine.map((m) => (
            <div key={m.id} className="relative">
              <CardFace card={m.card} size="phone" />
              <button
                className="btn btn-ghost absolute top-2 right-2 min-h-0 px-3 py-1 text-sm"
                onClick={() => send({ type: "unsubmit", id: m.id })}
              >
                Remove
              </button>
            </div>
          ))}
        </section>
      )}

      <p className="text-center text-muted">
        {p.done} of {p.total} players finished
      </p>
    </div>
  );
}

export function HostReview({ view, send }: { view: RoomView; send: Send }) {
  const items = view.host?.review ?? [];
  const pending = items.filter((i) => i.status === "pending").length;
  const approved = items.filter((i) => i.status === "approved").length;
  const [editing, setEditing] = useState<string | null>(null);

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="font-display text-3xl font-extrabold">Review cards</h1>
        <p className="text-muted">Only you can see who wrote each card. {pending > 0 ? `${pending} left to review.` : "All reviewed!"}</p>
      </div>
      {pending > 0 && (
        <button
          className="btn"
          onClick={async () => {
            for (const i of items.filter((x) => x.status === "pending")) await send({ type: "review", id: i.id, status: "approved" });
          }}
        >
          ✓ Approve all remaining
        </button>
      )}
      {items.map((item) =>
        editing === item.id ? (
          <EditCard
            key={item.id}
            card={item.card}
            onCancel={() => setEditing(null)}
            onSave={async (edits) => {
              if (await send({ type: "review", id: item.id, status: "approved", edits })) setEditing(null);
            }}
          />
        ) : (
          <div
            key={item.id}
            className={`flex flex-col gap-2 ${item.status === "rejected" || item.status === "duplicate" ? "opacity-50" : ""}`}
          >
            <div className="flex items-center justify-between text-sm">
              <span className="text-muted">by {item.author}</span>
              <span
                className={`font-bold uppercase ${item.status === "approved" ? "text-good" : item.status === "pending" ? "text-side-a" : "text-muted"}`}
              >
                {item.status}
              </span>
            </div>
            <CardFace card={item.card} size="phone" />
            <div className="grid grid-cols-4 gap-2">
              <button className="btn min-h-12 px-2 text-sm" onClick={() => send({ type: "review", id: item.id, status: "approved" })}>
                ✓ OK
              </button>
              <button className="btn min-h-12 px-2 text-sm" onClick={() => setEditing(item.id)}>
                ✏️ Edit
              </button>
              <button className="btn min-h-12 px-2 text-sm" onClick={() => send({ type: "review", id: item.id, status: "duplicate" })}>
                Dupe
              </button>
              <button className="btn btn-danger min-h-12 px-2 text-sm" onClick={() => send({ type: "review", id: item.id, status: "rejected" })}>
                ✕ No
              </button>
            </div>
          </div>
        ),
      )}
      <button
        className="btn btn-primary sticky bottom-4 text-lg shadow-2xl"
        disabled={pending > 0 || (approved === 0 && view.settings.crowd.pool === "custom" && !view.settings.useHouseDeck)}
        onClick={() => send({ type: "finishReview", phaseId: view.phaseId })}
      >
        {pending > 0 ? `Review ${pending} more to start` : `Start the game with ${approved} card${approved === 1 ? "" : "s"}`}
      </button>
    </div>
  );
}

function EditCard({
  card,
  onSave,
  onCancel,
}: {
  card: PublicCard;
  onSave: (edits: Partial<Card>) => void;
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState<Draft>({
    format: card.format,
    text: card.text ?? "",
    sideA: card.sideA ?? "",
    sideB: card.sideB ?? "",
    context: card.context ?? "",
    heat: card.heat,
  });
  return (
    <div className="panel flex flex-col gap-4 p-4">
      <CardFields draft={draft} setDraft={setDraft} lockFormat={false} />
      <div className="grid grid-cols-2 gap-2">
        <button className="btn" onClick={onCancel}>
          Cancel
        </button>
        <button className="btn btn-primary" disabled={!draftValid(draft)} onClick={() => onSave(draft)}>
          Save &amp; approve
        </button>
      </div>
    </div>
  );
}
