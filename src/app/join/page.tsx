"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Logo } from "@/components/ui";
import { rememberTv } from "@/lib/client/device";
import { initNoTvRoomAudio } from "@/lib/client/phoneAudio";
import { extractRoomCode } from "@/lib/client/roomCode";
import { unlockAudio } from "@/lib/client/sound";
import { houseKey } from "@/lib/client/storage";

export default function Join() {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [joining, setJoining] = useState(false);
  const [joinProblem, setJoinProblem] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  // Phones-only room: whoever starts it joins first and becomes the host.
  async function startWithoutTv() {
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

  async function join(e: React.FormEvent) {
    e.preventDefault();
    const clean = extractRoomCode(code);
    if (clean.length !== 4 || joining) return;
    setJoining(true);
    setJoinProblem(null);
    try {
      const res = await fetch(`/api/rooms/${clean}`, { method: "HEAD", cache: "no-store" });
      if (res.ok) {
        router.push(`/play/${clean}`);
        return;
      }
      if (res.status === 404) {
        setJoinProblem(`Room ${clean} wasn't found. Double-check the code or ask the host.`);
      } else {
        setJoinProblem("Couldn't check that room. Try again.");
      }
    } catch {
      setJoinProblem("Couldn't reach the server. Check your connection and try again.");
    } finally {
      setJoining(false);
    }
  }

  return (
    <main className="stage stage-blobs flex min-h-dvh flex-col items-center justify-center px-6 py-12">
      <div className="w-full max-w-md text-center">
        <div className="anim-float">
          <Logo text="Couch Party" animate className="block text-7xl md:text-8xl" />
        </div>
        <p className="mt-3 text-lg text-muted">Party games for the whole group. Play on a TV, or just on your phones.</p>

        <form onSubmit={(e) => void join(e)} className="anim-rise panel mt-10 flex flex-col gap-4 p-6 text-left" style={{ animationDelay: "300ms" }}>
          <label htmlFor="code" className="font-display text-2xl font-bold">
            Join a game
          </label>
          <p className="-mt-2 text-muted">Enter the four-letter code from the TV or paste an invite link.</p>
          <input
            id="code"
            className="field text-center font-display text-4xl font-bold uppercase tracking-[0.4em]"
            value={code}
            onChange={(e) => {
              setCode(extractRoomCode(e.target.value));
              setJoinProblem(null);
            }}
            onPaste={(e) => {
              const pasted = e.clipboardData?.getData("text");
              if (!pasted) return;
              const extracted = extractRoomCode(pasted);
              if (extracted || /https?:\/\//i.test(pasted) || /\.[a-z]{2,}\//i.test(pasted)) {
                e.preventDefault();
                setCode(extracted);
                setJoinProblem(null);
              }
            }}
            placeholder="ABCD"
            autoComplete="off"
            autoCapitalize="characters"
          />
          {joinProblem && (
            <p role="alert" className="text-sm font-semibold text-accent">
              {joinProblem}
            </p>
          )}
          <button className="btn btn-primary text-xl" disabled={code.length !== 4 || joining}>
            {joining ? "Checking…" : "Join"}
          </button>
        </form>

        <section className="anim-rise panel mt-4 flex flex-col gap-3 p-6 text-left" style={{ animationDelay: "380ms" }}>
          <h2 className="font-display text-2xl font-bold">📱 No TV? Play on your phones</h2>
          <p className="-mt-1 text-muted">
            Waiting in line or out to dinner? Start a room here and friends join with the code. Every phone shows the
            room screen.
          </p>
          <button className="btn border-side-b text-xl" disabled={starting} onClick={() => void startWithoutTv()}>
            {starting ? "Starting…" : "Start a phones-only room"}
          </button>
          {problem && <p role="alert" className="text-sm font-semibold text-accent">{problem}</p>}
        </section>

        <div className="mt-8 grid grid-cols-2 gap-3 text-left">
          {[
            ["1", "Join the room", "Scan the QR code or type the code."],
            ["2", "Pick a name", "And an icon so people know it's you."],
            ["3", "Host picks a game", "Debates, bluffing, trivia, and more."],
            ["4", "Play together", "Your phone is the controller. Watch the TV or your room screen."],
          ].map(([n, title, text]) => (
            <div key={n} className="anim-rise rounded-2xl bg-white/5 p-4" style={{ animationDelay: `${400 + Number(n) * 100}ms` }}>
              <div className="font-display text-2xl font-extrabold text-accent">{n}</div>
              <div className="font-bold">{title}</div>
              <div className="text-sm text-muted">{text}</div>
            </div>
          ))}
        </div>

        <div className="anim-rise mt-10 flex flex-col items-center gap-3" style={{ animationDelay: "900ms" }}>
          <p className="text-muted">Is this the TV or big screen?</p>
          <button
            className="btn w-full max-w-sm border-side-b text-xl"
            onClick={() => {
              void unlockAudio({ playback: true });
              rememberTv();
              router.replace("/tv");
            }}
          >
            📺 This is the TV, show the QR code
          </button>
          <p className="text-sm text-muted">
            Tip: add <span className="font-semibold text-ink">/tv</span> to the end of this site&apos;s address to go straight to the QR code.
          </p>
        </div>
      </div>
    </main>
  );
}
