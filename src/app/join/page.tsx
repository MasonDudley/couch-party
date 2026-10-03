"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Logo } from "@/components/ui";
import { rememberTv } from "@/lib/client/device";

export default function Join() {
  const router = useRouter();
  const [code, setCode] = useState("");

  function join(e: React.FormEvent) {
    e.preventDefault();
    const clean = code.toUpperCase().replace(/[^A-Z]/g, "");
    if (clean.length === 4) router.push(`/play/${clean}`);
  }

  return (
    <main className="stage stage-blobs flex min-h-dvh flex-col items-center justify-center px-6 py-12">
      <div className="w-full max-w-md text-center">
        <div className="anim-float">
          <Logo text="Couch Party" animate className="block text-7xl md:text-8xl" />
        </div>
        <p className="mt-3 text-lg text-muted">Party games on the big screen. Your phone is the controller.</p>

        <form onSubmit={join} className="anim-rise panel mt-10 flex flex-col gap-4 p-6 text-left" style={{ animationDelay: "300ms" }}>
          <label htmlFor="code" className="font-display text-2xl font-bold">
            Join a game
          </label>
          <p className="-mt-2 text-muted">Enter the four-letter code from the big screen.</p>
          <input
            id="code"
            className="field text-center font-display text-4xl font-bold uppercase tracking-[0.4em]"
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 4))}
            placeholder="ABCD"
            autoComplete="off"
            autoCapitalize="characters"
          />
          <button className="btn btn-primary text-xl" disabled={code.length !== 4}>
            Join
          </button>
        </form>

        <div className="mt-8 grid grid-cols-2 gap-3 text-left">
          {[
            ["1", "Join the room", "Scan the QR code or type the code."],
            ["2", "Pick a name", "And an icon so people know it's you."],
            ["3", "Host picks a game", "Debates, bluffing, trivia, and more."],
            ["4", "Play together", "Your phone is the controller. Watch the TV."],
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
