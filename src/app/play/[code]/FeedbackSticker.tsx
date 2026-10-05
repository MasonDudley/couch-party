"use client";

// A small story-sticker style feedback card that floats over the bottom of
// every phone once a game ends. One tap on a type, an optional line, send.
// It never blocks the leaderboard: the page gets matching space below it, and
// it closes with ✕. Once someone starts typing it stays put even if the host
// moves on, so a half-written note isn't lost.

import { useState } from "react";
import { GAME_INFO } from "@/games/catalog";
import type { GameId } from "@/lib/hub/types";

const CATEGORIES = [
  { id: "bug", label: "🐛 Bug" },
  { id: "error", label: "⚠️ Error" },
  { id: "improvement", label: "✨ Improvement" },
  { id: "game_request", label: "🎲 Game request" },
] as const;

type Target = { id: GameId; number: number };
type Draft = Target & { category: string | null; message: string };

const doneKey = (code: string, number: number) => `cp.feedback.${code}.${number}`;

function wasDone(code: string, number: number) {
  try {
    return sessionStorage.getItem(doneKey(code, number)) === "1";
  } catch {
    return false;
  }
}

export function FeedbackSticker({ code, token, finished }: { code: string; token: string; finished: Target | null }) {
  const [done, setDone] = useState<number[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [status, setStatus] = useState<"idle" | "sending" | "sent">("idle");
  const [error, setError] = useState<string | null>(null);

  const isDone = (n: number) => done.includes(n) || wasDone(code, n);
  const touched = draft && (draft.category || draft.message) && !isDone(draft.number) ? draft : null;
  const target: Target | null = touched ?? (finished && !isDone(finished.number) ? finished : null);
  if (!target) return null;
  const form: Draft = draft?.number === target.number ? draft : { ...target, category: null, message: "" };
  const edit = (patch: Partial<Draft>) => setDraft({ ...form, ...patch });

  const close = () => {
    try {
      sessionStorage.setItem(doneKey(code, target.number), "1");
    } catch {}
    setDone((d) => [...d, target.number]);
    setDraft(null);
    setStatus("idle");
    setError(null);
  };

  const submit = async () => {
    if (!form.category || status !== "idle") return;
    setStatus("sending");
    setError(null);
    try {
      const res = await fetch(`/api/rooms/${code}/feedback`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ game: form.id, category: form.category, message: form.message }),
      });
      if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? "Couldn't send. Try again.");
      setStatus("sent");
      setTimeout(close, 1400);
    } catch (e) {
      setStatus("idle");
      setError(e instanceof Error ? e.message : "Couldn't send. Try again.");
    }
  };

  const name = GAME_INFO[target.id].name;
  return (
    <>
      {/* Matching room under the page content, so nothing stays hidden behind the sticker. */}
      <div className="h-52 shrink-0" aria-hidden />
      <section
        aria-label={`Feedback on ${name}`}
        className="feedback-sticker safe-bottom pointer-events-none fixed inset-x-0 bottom-0 z-[45] mx-auto max-w-lg px-3"
      >
        <div className="anim-pop pointer-events-auto overflow-hidden rounded-3xl bg-white text-[#1b1530] shadow-[0_12px_40px_rgba(0,0,0,0.45)]">
          <div className="flex items-center gap-2 bg-[linear-gradient(90deg,#833ab4,#fd1d1d,#fcb045)] px-4 py-2 text-white">
            <p className="min-w-0 flex-1 truncate font-display font-extrabold">
              {status === "sent" ? "Thanks! Sent to Mason 💌" : `How was ${name}?`}
            </p>
            {status !== "sent" && (
              <button
                type="button"
                onClick={close}
                aria-label="Skip feedback"
                className="-mr-2 flex h-9 shrink-0 items-center rounded-full px-3 text-sm font-bold text-white/90 active:bg-white/20"
              >
                Skip ✕
              </button>
            )}
          </div>
          {status !== "sent" && (
            <form
              className="flex flex-col gap-2 p-3"
              onSubmit={(e) => {
                e.preventDefault();
                void submit();
              }}
            >
              <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Feedback type">
                {CATEGORIES.map((c) => {
                  const on = form.category === c.id;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      onClick={() => edit({ category: on ? null : c.id })}
                      className={`min-h-9 rounded-full border-2 px-3 text-sm font-bold transition-transform active:scale-95 ${on ? "border-[#d6249f] bg-[#d6249f] text-white" : "border-[#e4def5] bg-[#f6f3ff]"}`}
                    >
                      {c.label}
                    </button>
                  );
                })}
              </div>
              <div className="flex items-center gap-2">
                <input
                  className="min-h-11 min-w-0 flex-1 rounded-full border-2 border-[#e4def5] bg-[#f6f3ff] px-4 text-base outline-none placeholder:text-[#8a83a3] focus:border-[#d6249f]"
                  placeholder={form.category ? "Tell us more (optional)" : "Pick one, add a note…"}
                  maxLength={500}
                  value={form.message}
                  onChange={(e) => edit({ message: e.target.value })}
                  aria-label="Feedback message"
                  enterKeyHint="send"
                />
                <button
                  type="submit"
                  disabled={!form.category || status === "sending"}
                  className="min-h-11 shrink-0 rounded-full bg-[#d6249f] px-4 font-bold text-white disabled:opacity-35"
                >
                  {status === "sending" ? "…" : "Send"}
                </button>
              </div>
              {error && (
                <p role="alert" className="text-sm font-semibold text-[#c0182f]">
                  {error}
                </p>
              )}
            </form>
          )}
        </div>
      </section>
    </>
  );
}
