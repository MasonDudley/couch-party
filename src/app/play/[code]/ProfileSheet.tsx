"use client";

// Change your name, icon or color after joining. Opened by tapping your own
// avatar in the top bar; the choice is also remembered for the next room.

import { useEffect, useState } from "react";
import { AVATARS, Avatar, COLORS } from "@/components/ui";
import { profile } from "@/lib/client/storage";
import type { GameId } from "@/lib/hub/types";
import { FeedbackPanel } from "./FeedbackPanel";
import { DeviceSoundControls } from "./PhoneSound";

type Me = { name: string; avatar: string; color: string; isHost?: boolean };

export function ProfileSheet({
  me,
  send,
  onClose,
  onLeave,
  nextHostName,
  code,
  token,
  gameId,
  noTv = false,
  audioBlocked = false,
}: {
  me: Me;
  send: (a: unknown) => Promise<boolean>;
  onClose: () => void;
  onLeave?: () => Promise<boolean>;
  nextHostName?: string | null;
  code: string;
  token: string;
  gameId: GameId | null;
  noTv?: boolean;
  audioBlocked?: boolean;
}) {
  const [name, setName] = useState(me.name);
  const [avatar, setAvatar] = useState(me.avatar);
  const [color, setColor] = useState(me.color);
  const [busy, setBusy] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [onClose]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    const ok = await send({ type: "rename", name: name.trim(), avatar, color });
    setBusy(false);
    if (ok) {
      profile.set({ name: name.trim(), avatar, color });
      onClose();
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center" role="dialog" aria-modal="true" aria-label="Your name and icon">
      <button className="anim-fade absolute inset-0 bg-black/60" aria-label="Close" onClick={onClose} />
      <div className="anim-sheet relative flex max-h-[88dvh] w-full max-w-lg flex-col gap-5 overflow-y-auto rounded-t-3xl border-t border-line bg-bg-2 pt-4 pb-[calc(2rem+env(safe-area-inset-bottom))] pl-[max(1.25rem,env(safe-area-inset-left))] pr-[max(1.25rem,env(safe-area-inset-right))] shadow-2xl">
        <form onSubmit={save} className="flex flex-col gap-5">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-2xl font-extrabold">You</h2>
            <button type="button" className="btn btn-ghost min-h-11 px-4 py-1" onClick={onClose}>
              Cancel
            </button>
          </div>
          <div className="flex justify-center">
            <Avatar player={{ avatar, color, name }} size={88} />
          </div>
          <label className="flex flex-col gap-2">
            <span className="font-semibold">Your name</span>
            <input
              className="field text-xl"
              value={name}
              maxLength={16}
              onChange={(e) => setName(e.target.value)}
              autoComplete="nickname"
              enterKeyHint="done"
            />
          </label>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 font-semibold">Icon</legend>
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
            <legend className="mb-2 font-semibold">Color</legend>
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
          <button className="btn btn-primary text-xl" disabled={busy || !name.trim()}>
            {busy ? "Saving…" : "Save"}
          </button>
        </form>
        <section className="flex flex-col gap-3 border-t border-line pt-4">
          <h3 className="text-sm font-semibold uppercase tracking-wider text-muted">Sound on this device</h3>
          <DeviceSoundControls code={code} noTv={noTv} blocked={audioBlocked} />
        </section>
        {onLeave && (
          <div className="border-t border-line pt-4">
            {!confirmLeave ? (
              <button
                type="button"
                className="btn w-full border-accent/40 text-accent"
                disabled={busy || leaving}
                onClick={() => setConfirmLeave(true)}
              >
                Leave room
              </button>
            ) : (
              <div className="panel flex flex-col gap-3 p-4">
                <p className="text-sm text-muted">
                  {me.isHost && nextHostName
                    ? `Leave room ${code}? Host will pass to ${nextHostName}.`
                    : `Leave room ${code}?`}
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    className="btn btn-danger flex-1"
                    disabled={leaving}
                    onClick={async () => {
                      setLeaving(true);
                      const ok = await onLeave();
                      if (!ok) setLeaving(false);
                    }}
                  >
                    {leaving ? "Leaving…" : "Confirm leave"}
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost"
                    disabled={leaving}
                    onClick={() => setConfirmLeave(false)}
                  >
                    Stay
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
        {gameId && (
          <div className="border-t border-line pt-4">
            <FeedbackPanel code={code} token={token} gameId={gameId} />
          </div>
        )}
      </div>
    </div>
  );
}
