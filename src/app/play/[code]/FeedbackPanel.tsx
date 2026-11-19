"use client";

import { useState } from "react";
import type { GameId } from "@/lib/hub/types";

const CATEGORIES = [
  { id: "bug", label: "🐛 Bug" },
  { id: "error", label: "⚠️ Error" },
  { id: "improvement", label: "✨ Improvement" },
  { id: "game_request", label: "🎲 Game request" },
] as const;

/** Optional, non-blocking feedback form tucked inside menus (never auto-pops). */
export function FeedbackPanel({
  code,
  token,
  gameId,
}: {
  code: string;
  token: string;
  gameId: GameId;
}) {
  const [open, setOpen] = useState(false);
  const [category, setCategory] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [status, setStatus] = useState<"idle" | "sending" | "sent">("idle");
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!category || status !== "idle") return;
    setStatus("sending");
    setError(null);
    try {
      const res = await fetch(`/api/rooms/${code}/feedback`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ game: gameId, category, message }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error ?? "Couldn't send. Try again.");
      }
      setStatus("sent");
      setCategory(null);
      setMessage("");
    } catch (err) {
      setStatus("idle");
      setError(err instanceof Error ? err.message : "Couldn't send. Try again.");
    }
  };

  if (!open) {
    return (
      <button
        type="button"
        className="btn btn-ghost w-full text-sm text-muted"
        onClick={() => {
          setStatus("idle");
          setError(null);
          setOpen(true);
        }}
      >
        Send feedback / Report an issue
      </button>
    );
  }

  return (
    <div className="panel flex flex-col gap-3 p-4">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-bold">Send feedback</span>
        <button
          type="button"
          className="text-sm font-semibold text-muted"
          onClick={() => setOpen(false)}
        >
          Close
        </button>
      </div>
      {status === "sent" ? (
        <p role="status" className="text-sm font-semibold text-good">
          Thanks for the feedback!
        </p>
      ) : (
        <form className="flex flex-col gap-3" onSubmit={(e) => void submit(e)}>
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Feedback type">
            {CATEGORIES.map((c) => {
              const on = category === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => setCategory(on ? null : c.id)}
                  className={`chip text-sm ${on ? "border-accent bg-accent/20 text-ink" : ""}`}
                >
                  {c.label}
                </button>
              );
            })}
          </div>
          <textarea
            className="field min-h-20 resize-none text-base"
            placeholder="Tell us what happened or what you'd like to see (optional)"
            maxLength={500}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            aria-label="Feedback message"
          />
          {error && (
            <p role="alert" className="text-sm font-semibold text-[#ffb3b3]">
              {error}
            </p>
          )}
          <button
            type="submit"
            disabled={!category || status === "sending"}
            className="btn btn-primary"
          >
            {status === "sending" ? "Sending…" : "Send feedback"}
          </button>
        </form>
      )}
    </div>
  );
}
