"use client";

// Mason's post-game feedback inbox (not linked from the app). Newest first,
// filterable by game and type. The admin key is FEEDBACK_ADMIN_KEY, or the
// CRON_SECRET when that isn't set; it's remembered on this device.

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { GAMES } from "@/games/catalog";
import { Logo } from "@/components/ui";

interface Entry {
  id: string;
  gameName: string;
  roomCode: string;
  playerName: string;
  category: string;
  message: string;
  createdAt: string;
}

const CATEGORY_LABELS: Record<string, string> = {
  bug: "🐛 Bug",
  error: "⚠️ Error",
  improvement: "✨ Improvement",
  game_request: "🎲 Game request",
};
const KEY = "cp.feedbackAdminKey";

export default function FeedbackPage() {
  const [key, setKey] = useState<string | null>(null);
  const [keyInput, setKeyInput] = useState("");
  const [game, setGame] = useState("");
  const [category, setCategory] = useState("");
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (adminKey: string, filters: { game: string; category: string }) => {
    setError(null);
    const qs = new URLSearchParams(Object.entries(filters).filter(([, v]) => v));
    const res = await fetch(`/api/feedback?${qs}`, { headers: { Authorization: `Bearer ${adminKey}` }, cache: "no-store" });
    const body = (await res.json().catch(() => ({}))) as { feedback?: Entry[]; error?: string };
    if (!res.ok) {
      setEntries(null);
      // An empty key is just the first visit, not a mistake worth flagging.
      setError(adminKey ? (body.error ?? "Couldn't load feedback.") : null);
      if (res.status === 401) {
        localStorage.removeItem(KEY);
        setKey(null);
      }
      return;
    }
    setEntries(body.feedback ?? []);
  }, []);

  useEffect(() => {
    const saved = localStorage.getItem(KEY) ?? "";
    void Promise.resolve().then(() => setKey(saved));
  }, []);

  useEffect(() => {
    if (key === null) return;
    void Promise.resolve().then(() => load(key, { game, category }));
  }, [key, game, category, load]);

  return (
    <main className="stage min-h-dvh px-5 py-8">
      <div className="mx-auto flex max-w-3xl flex-col gap-5">
        <header className="flex items-center gap-4">
          <Link href="/" aria-label="Home">
            <Logo className="text-4xl" />
          </Link>
          <h1 className="font-display text-3xl font-bold">Player feedback</h1>
          {key !== null && (
            <button className="btn ml-auto" onClick={() => void load(key, { game, category })}>
              ↻ Refresh
            </button>
          )}
        </header>

        {key === null ? (
          <form
            className="panel flex flex-col gap-3 p-5"
            onSubmit={(e) => {
              e.preventDefault();
              localStorage.setItem(KEY, keyInput.trim());
              setKey(keyInput.trim());
            }}
          >
            <label className="font-semibold" htmlFor="admin-key">
              Admin key
            </label>
            <input id="admin-key" className="field" type="password" value={keyInput} onChange={(e) => setKeyInput(e.target.value)} autoComplete="current-password" />
            {error && <p className="text-sm font-semibold text-[#ffb3b3]">{error}</p>}
            <button className="btn btn-primary" disabled={!keyInput.trim()}>
              Open inbox
            </button>
          </form>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <select className="field w-auto" aria-label="Game" value={game} onChange={(e) => setGame(e.target.value)}>
                <option value="">All games</option>
                {GAMES.map((g) => (
                  <option key={g.id} value={g.name}>
                    {g.emoji} {g.name}
                  </option>
                ))}
              </select>
              {["", ...Object.keys(CATEGORY_LABELS)].map((c) => (
                <button key={c || "all"} className="chip" aria-pressed={category === c} onClick={() => setCategory(c)}>
                  {c ? CATEGORY_LABELS[c] : "All types"}
                </button>
              ))}
            </div>
            {error && <p className="text-[#ffb3b3]">{error}</p>}
            {entries === null ? (
              !error && <p className="text-muted">Loading…</p>
            ) : entries.length === 0 ? (
              <p className="text-muted">No feedback yet.</p>
            ) : (
              <>
                <p className="text-sm text-muted">
                  {entries.length} submission{entries.length === 1 ? "" : "s"}
                </p>
                <ul className="flex flex-col gap-3">
                  {entries.map((f) => (
                    <li key={f.id} className="panel flex flex-col gap-1 p-4">
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
                        <span className="font-bold text-ink">{CATEGORY_LABELS[f.category] ?? f.category}</span>
                        <span>{f.gameName}</span>
                        <span>
                          {f.playerName} · room {f.roomCode}
                        </span>
                        <time className="ml-auto" dateTime={f.createdAt}>
                          {new Date(f.createdAt).toLocaleString()}
                        </time>
                      </div>
                      <p className="whitespace-pre-wrap break-words text-lg">{f.message || <span className="text-muted italic">(no message)</span>}</p>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </>
        )}
      </div>
    </main>
  );
}
