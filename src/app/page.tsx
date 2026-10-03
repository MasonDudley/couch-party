"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Logo } from "@/components/ui";
import { displays, houseKey } from "@/lib/client/storage";
import { unlockAudio } from "@/lib/client/sound";

export default function Home() {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function create() {
    setBusy(true);
    setError(null);
    unlockAudio();
    try {
      const res = await fetch("/api/rooms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ houseKey: houseKey() }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error);
      displays.set(body.code, body.displayToken);
      router.push(`/tv/${body.code}`);
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : "Couldn't create a room. Check your connection.");
      setBusy(false);
    }
  }

  function join(e: React.FormEvent) {
    e.preventDefault();
    const clean = code.toUpperCase().replace(/[^A-Z]/g, "");
    if (clean.length === 4) router.push(`/play/${clean}`);
  }

  return (
    <main className="stage stage-blobs flex min-h-dvh flex-col items-center justify-center px-6 py-12">
      <div className="w-full max-w-4xl text-center">
        <div className="anim-float">
          <Logo animate className="block text-8xl md:text-[10rem]" />
        </div>
        <p className="mx-auto mt-4 max-w-xl text-xl text-muted md:text-2xl">
          Pick a side. Make your case. See who you can sway.
        </p>

        <div className="mt-12 grid gap-6 md:grid-cols-2">
          <section className="panel flex flex-col gap-4 p-8 text-left">
            <h2 className="font-display text-3xl font-bold">📺 Host on this screen</h2>
            <p className="text-muted">
              Open this on a TV or laptop everyone can see. Players join with their phones. No apps, no accounts.
            </p>
            <button className="btn btn-primary mt-auto text-xl" onClick={create} disabled={busy}>
              {busy ? "Creating room…" : "Create room"}
            </button>
          </section>

          <form onSubmit={join} className="panel flex flex-col gap-4 p-8 text-left">
            <h2 className="font-display text-3xl font-bold">📱 Join a game</h2>
            <label htmlFor="code" className="text-muted">
              Enter the four-letter code from the big screen.
            </label>
            <input
              id="code"
              className="field text-center font-display text-4xl font-bold uppercase tracking-[0.4em]"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 4))}
              placeholder="ABCD"
              autoComplete="off"
              autoCapitalize="characters"
              inputMode="text"
            />
            <button className="btn btn-primary text-xl" disabled={code.length !== 4}>
              Join
            </button>
          </form>
        </div>

        {error && (
          <p role="alert" className="mt-6 text-lg text-accent">
            {error}
          </p>
        )}

        <div className="mt-12 grid gap-4 text-left md:grid-cols-4">
          {[
            ["1", "Vote in secret", "Everyone picks a side on their phone."],
            ["2", "See the split", "The big screen reveals how the room leans."],
            ["3", "Make your case", "Debate out loud before the timer runs out."],
            ["4", "Vote again", "Points for every mind you change, and for changing yours."],
          ].map(([n, title, text]) => (
            <div key={n} className="anim-rise rounded-2xl bg-white/5 p-5" style={{ animationDelay: `${400 + Number(n) * 100}ms` }}>
              <div className="font-display text-3xl font-extrabold text-accent">{n}</div>
              <div className="mt-1 font-bold">{title}</div>
              <div className="text-sm text-muted">{text}</div>
            </div>
          ))}
        </div>

        <Link href="/deck" className="mt-10 inline-block text-muted underline underline-offset-4">
          Manage this device&apos;s house deck
        </Link>
      </div>
    </main>
  );
}
