"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { AutoHost } from "@/components/AutoHost";
import { Logo } from "@/components/ui";
import { GAMES, type GameInfo } from "@/games/catalog";
import { deviceKind, rememberTv } from "@/lib/client/device";
import { initNoTvRoomAudio } from "@/lib/client/phoneAudio";
import { unlockAudio } from "@/lib/client/sound";
import { houseKey } from "@/lib/client/storage";

const LANDING_CATEGORIES: { label: string; ids: string[] | null }[] = [
  { label: "All", ids: null },
  { label: "Party", ids: ["sway", "thinkalike", "twotruths", "bluff", "mafia", "doodle"] },
  { label: "Quiz", ids: ["trivia", "closecall", "riskit"] },
  { label: "Words", ids: ["wordrush", "tiletangle", "categorysprint", "oneletter"] },
  { label: "Puzzles", ids: ["codebreak", "quicksort", "memorydash"] },
  { label: "Speed", ids: ["taptarget", "patternpanic"] },
  { label: "Sports", ids: ["minigolf", "pool"] },
];

export function LandingShell({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [hostingTv, setHostingTv] = useState(false);
  const [starting, setStarting] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    if (deviceKind() === "tv") {
      queueMicrotask(() => setHostingTv(true));
    }
  }, []);

  async function hostAndPlay() {
    void unlockAudio({ playback: true });
    setStarting(true);
    setProblem(null);
    try {
      const res = await fetch("/api/rooms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ noTv: true, houseKey: houseKey() }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? "Couldn't start a room.");
      initNoTvRoomAudio(body.code);
      router.push(`/play/${body.code}`);
    } catch (e) {
      setProblem(e instanceof Error ? e.message : "Couldn't reach the server.");
      setStarting(false);
    }
  }

  if (hostingTv) return <AutoHost />;

  return (
    <main className="stage stage-blobs min-h-dvh px-5 py-10 pb-[calc(3rem+env(safe-area-inset-bottom))] sm:px-6 sm:py-14">
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-12 sm:gap-16">
        <header className="flex flex-col items-center text-center">
          <div className="anim-float">
            <Logo text="Couch Party" animate className="block text-5xl sm:text-7xl md:text-8xl" />
          </div>
          <p className="mt-3 max-w-xl text-lg text-muted sm:text-xl">
            {GAMES.length} party games for 1–12 players. No apps, no accounts — just open a link and play on a TV,
            phones-only, or remote.
          </p>

          <div className="mt-8 grid w-full max-w-2xl grid-cols-1 gap-3 sm:grid-cols-3">
            <Link className="btn btn-primary min-h-16 text-lg" href="/join">
              📱 Join with a code
            </Link>
            <button
              type="button"
              className="btn min-h-16 border-side-b text-lg"
              disabled={starting}
              onClick={() => void hostAndPlay()}
            >
              {starting ? "Starting…" : "🎮 Host & play on this device"}
            </button>
            <button
              type="button"
              className="btn min-h-16 text-lg"
              onClick={() => {
                void unlockAudio({ playback: true });
                rememberTv();
                setHostingTv(true);
              }}
            >
              📺 Show the game on this screen
            </button>
          </div>
          {problem && (
            <p role="alert" className="mt-3 text-sm font-semibold text-accent">
              {problem}
            </p>
          )}
        </header>

        {children}
      </div>
    </main>
  );
}

export function GameCatalogPreview({ games }: { games: GameInfo[] }) {
  const [category, setCategory] = useState("All");
  const active = LANDING_CATEGORIES.find((c) => c.label === category);
  const visible = active?.ids ? games.filter((g) => active.ids!.includes(g.id)) : games;

  return (
    <section aria-labelledby="games-heading" className="flex flex-col gap-5">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-accent">What&apos;s inside</p>
          <h2 id="games-heading" className="font-display text-3xl font-extrabold sm:text-4xl">
            All {games.length} games included
          </h2>
        </div>
        <p className="text-sm text-muted">Tap any game to preview how it plays.</p>
      </div>

      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Game categories">
        {LANDING_CATEGORIES.map((c) => {
          const selected = category === c.label;
          return (
            <button
              key={c.label}
              type="button"
              role="tab"
              aria-selected={selected}
              className="chip text-sm"
              onClick={() => setCategory(c.label)}
            >
              {c.label}
              {c.ids === null ? ` · ${games.length}` : ` · ${c.ids.length}`}
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {visible.map((g) => (
          <article
            key={g.id}
            className="panel flex flex-col gap-2.5 p-4"
            style={{ borderColor: `color-mix(in oklab, ${g.accent} 40%, var(--line))` }}
          >
            <div className="flex items-start gap-3">
              <span className="text-3xl leading-none" aria-hidden>
                {g.emoji}
              </span>
              <div className="min-w-0 flex-1">
                <h3 className="font-display text-lg font-extrabold leading-tight">{g.name}</h3>
                <p className="mt-0.5 text-xs font-semibold text-muted">
                  {g.minPlayers}–{g.maxPlayers} players · {g.minutes} min
                </p>
              </div>
            </div>
            <p className="text-sm text-muted">{g.tagline}</p>
            {g.voiceRecommended && (
              <span className="inline-flex w-fit items-center gap-1 rounded-full bg-white/10 px-2.5 py-0.5 text-[11px] font-semibold text-ink/90">
                🗣️ Best in person or on voice call
              </span>
            )}
            <details className="mt-auto pt-1 text-sm">
              <summary className="cursor-pointer font-semibold text-muted hover:text-ink">
                How to play
              </summary>
              <ol className="mt-2 list-inside list-decimal space-y-1 text-xs text-muted">
                {g.howTo.map((step) => (
                  <li key={step}>{step}</li>
                ))}
              </ol>
            </details>
          </article>
        ))}
      </div>
    </section>
  );
}
