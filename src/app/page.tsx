"use client";

// Open the site on a TV and a room appears with its QR code. Phones and tablets
// are sent to /join (which has a "This is the TV" button in case we guess wrong).
// Laptops and desktops could be either, so they get two big buttons.

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { AutoHost } from "@/components/AutoHost";
import { Logo } from "@/components/ui";
import { deviceKind, rememberTv } from "@/lib/client/device";
import { initNoTvRoomAudio } from "@/lib/client/phoneAudio";
import { unlockAudio } from "@/lib/client/sound";
import { houseKey } from "@/lib/client/storage";

export default function Home() {
  const router = useRouter();
  const [mode, setMode] = useState<"loading" | "host" | "ask">("loading");
  const [starting, setStarting] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    const kind = deviceKind();
    if (kind === "phone") router.replace("/join");
    else queueMicrotask(() => setMode(kind === "tv" ? "host" : "ask"));
  }, [router]);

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

  if (mode === "host") return <AutoHost />;
  if (mode === "loading") return <main className="stage min-h-dvh" />;
  return (
    <main className="stage stage-blobs flex min-h-dvh flex-col items-center justify-center px-6 py-12 text-center">
      <div className="anim-float">
        <Logo text="Couch Party" animate className="block text-7xl md:text-8xl" />
      </div>
      <p className="mt-3 text-lg text-muted">Party games for the whole group.</p>
      <div className="mt-10 flex w-full max-w-md flex-col gap-4">
        <button
          className="btn btn-primary min-h-20 text-2xl"
          onClick={() => {
            void unlockAudio({ playback: true });
            rememberTv();
            setMode("host");
          }}
        >
          📺 Show the game on this screen
        </button>
        <button
          className="btn min-h-20 border-side-b text-2xl"
          disabled={starting}
          onClick={() => void hostAndPlay()}
        >
          {starting ? "Starting…" : "🎮 Host & play on this device"}
        </button>
        <Link className="btn min-h-20 text-2xl" href="/join">
          📱 Join with a code
        </Link>
        {problem && (
          <p role="alert" className="text-sm font-semibold text-accent">
            {problem}
          </p>
        )}
      </div>
      <p className="mt-6 max-w-md text-sm text-muted">
        Show on a TV for a shared screen, or host &amp; play right on this device and share the invite link.
      </p>
    </main>
  );
}
