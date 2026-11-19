"use client";

import Link from "next/link";
import { useState } from "react";
import { AVATARS, Avatar, COLORS, Logo } from "@/components/ui";
import { clientId, profile, seats } from "@/lib/client/storage";

export function JoinForm({ code, notice, onRemoved }: { code: string; notice?: string; onRemoved?: () => void }) {
  // Only rendered client-side (after the stored seat resolves), so reading storage here is safe.
  const [saved] = useState(profile.get);
  const [name, setName] = useState(saved?.name ?? "");
  const [avatar, setAvatar] = useState(() => saved?.avatar ?? AVATARS[Math.floor(Math.random() * AVATARS.length)]);
  const [color, setColor] = useState(() => saved?.color ?? COLORS[Math.floor(Math.random() * COLORS.length)]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [canChangeCode, setCanChangeCode] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy || !name.trim()) return;
    setBusy(true);
    setError(null);
    setCanChangeCode(false);
    try {
      const res = await fetch(`/api/rooms/${code}/join`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, avatar, color, clientId: clientId() }),
      });
      const body = await res.json();
      if (!res.ok) {
        if (res.status === 403 && body.code === "removed") {
          onRemoved?.();
          if (!onRemoved) setError(body.error ?? "You were removed from this room.");
          setBusy(false);
          return;
        }
        setCanChangeCode(res.status === 404 || res.status === 409);
        throw new Error(body.error);
      }
      profile.set({ name: name.trim(), avatar, color });
      if (navigator.vibrate) navigator.vibrate(20);
      seats.set(code, { token: body.token, playerId: body.playerId });
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : "Couldn't join. Check your connection.");
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="mx-auto flex w-full max-w-md flex-col gap-6 px-5 py-8">
      <div className="text-center">
        <Logo className="text-6xl" />
        <p className="mt-2 text-muted">
          Joining room <span className="font-display text-xl font-bold tracking-widest text-ink">{code}</span>
        </p>
      </div>
      {notice && <p className="rounded-xl bg-white/5 p-3 text-center text-muted">{notice}</p>}

      <div className="flex justify-center">
        <Avatar player={{ avatar, color, name }} size={96} />
      </div>

      <label className="flex flex-col gap-2">
        <span className="font-semibold">Your name</span>
        <input
          className="field text-xl"
          value={name}
          maxLength={16}
          onChange={(e) => setName(e.target.value)}
          placeholder="What should we call you?"
          autoComplete="nickname"
          autoFocus
          enterKeyHint="go"
        />
      </label>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 font-semibold">Pick an icon</legend>
        <div className="grid grid-cols-4 gap-2 sm:grid-cols-8">
          {AVATARS.map((a) => (
            <button
              type="button"
              key={a}
              aria-label={`Icon ${a}`}
              aria-pressed={a === avatar}
              onClick={() => setAvatar(a)}
              className={`flex h-12 min-h-11 min-w-11 items-center justify-center rounded-xl text-2xl sm:h-auto sm:aspect-square ${a === avatar ? "bg-white/20 ring-2 ring-accent" : "bg-white/5"}`}
            >
              {a}
            </button>
          ))}
        </div>
      </fieldset>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 font-semibold">And a color</legend>
        <div className="flex flex-wrap gap-3">
          {COLORS.map((c) => (
            <button
              type="button"
              key={c}
              aria-label={`Color ${c}`}
              aria-pressed={c === color}
              onClick={() => setColor(c)}
              className={`h-11 w-11 rounded-full ${c === color ? "ring-4 ring-white" : ""}`}
              style={{ background: c }}
            />
          ))}
        </div>
      </fieldset>

      {error && (
        <div role="alert" className="flex flex-col items-center gap-2 text-center">
          <p className="text-accent">{error}</p>
          {canChangeCode && (
            <Link href="/join" className="btn btn-ghost min-h-11 text-sm">
              Enter a different code
            </Link>
          )}
        </div>
      )}
      <button className="btn btn-primary text-xl" disabled={busy || !name.trim()}>
        {busy ? "Joining…" : "Join the room"}
      </button>
    </form>
  );
}
