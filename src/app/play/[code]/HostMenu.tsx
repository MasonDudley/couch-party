"use client";

// Everything a host needs occasionally lives here, behind the ⚙️ button, so
// the main screen only shows the next action.

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { quickJoin } from "@/lib/client/quickJoin";
import type { Action } from "@/lib/game/types";
import type { RoomView } from "@/lib/game/view";
import { HouseDeckList } from "@/components/HouseDeck";
import { Avatar, CardFace } from "@/components/ui";

type Send = (a: Action) => Promise<boolean>;

/** Whether something in the host menu deserves a look (shown as a dot on ⚙️). */
export function hostNeedsAttention(view: RoomView) {
  const offline = view.players.some((p) => !p.isHost && !p.connected);
  return Boolean(view.host && (view.host.reports > 0 || view.host.skipRequests > 0)) || offline;
}

export function HostMenu({ view, send, token, onClose }: { view: RoomView; send: Send; token: string; onClose: () => void }) {
  const [peek, setPeek] = useState(false);
  const [deckOpen, setDeckOpen] = useState(false);
  const [freshBusy, setFreshBusy] = useState(false);
  const router = useRouter();

  // New code, same TV and settings. The host joins first so they stay host.
  const startFresh = async () => {
    if (!confirm("Start a brand-new room? Everyone gets a new code to join, and scores reset.")) return;
    setFreshBusy(true);
    try {
      const res = await fetch(`/api/rooms/${view.code}/fresh`, { method: "POST", headers: { Authorization: `Bearer ${token}` } });
      const body = await res.json();
      if (!res.ok) {
        alert(body.error ?? "Couldn't start a new room.");
        return;
      }
      await quickJoin(body.code);
      onClose();
      router.push(`/play/${body.code}`);
    } finally {
      setFreshBusy(false);
    }
  };
  const round = view.round;
  const inRound = Boolean(round) && ["opening_vote", "split", "discussion", "final_vote"].includes(view.phase);
  const inGame = !["lobby", "recap"].includes(view.phase);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center" role="dialog" aria-modal="true" aria-label="Host menu">
      <button className="anim-fade absolute inset-0 bg-black/60" aria-label="Close host menu" onClick={onClose} />
      <div className="anim-sheet relative flex max-h-[88dvh] w-full max-w-lg flex-col rounded-t-3xl border-t border-line bg-bg-2 shadow-2xl">
        <div className="flex items-center justify-between px-5 pt-4 pb-3">
          <h2 className="font-display text-2xl font-extrabold">⚙️ Host menu</h2>
          <button className="btn btn-ghost min-h-11 px-4 py-1" onClick={onClose}>
            Done
          </button>
        </div>
        <div className="flex flex-col gap-6 overflow-y-auto px-5 pb-8">
          {view.host && (view.host.reports > 0 || view.host.skipRequests > 0) && (
            <p className="rounded-2xl bg-accent/15 px-4 py-3 text-accent">
              {view.host.reports > 0 && `🚩 ${view.host.reports} player${view.host.reports > 1 ? "s" : ""} reported this card. `}
              {view.host.skipRequests > 0 && `⏭️ ${view.host.skipRequests} of ${round?.skipThreshold} skip requests. `}
              You can skip it below.
            </p>
          )}

          {inGame && (
            <Section title="This card">
              {inRound && (
                <button
                  className="btn"
                  onClick={() => {
                    void send({ type: "skip", phaseId: view.phaseId });
                    onClose();
                  }}
                >
                  ⏭️ Skip this card (no penalty)
                </button>
              )}
              {view.host?.nextCard && (
                <>
                  <button className="btn" onClick={() => setPeek(!peek)}>
                    {peek ? "Hide next card" : "👁️ Peek at the next card"}
                  </button>
                  {peek && <CardFace card={view.host.nextCard} size="phone" />}
                </>
              )}
            </Section>
          )}

          <Section title="👥 Players">
            <ManagePlayers view={view} send={send} />
            {view.players.length <= 1 && <p className="text-muted">Nobody else has joined yet.</p>}
          </Section>

          <Section title={`${view.sound.muted ? "🔇" : "🔊"} TV sound`}>
            <SoundSliders initial={view.sound} send={send} />
          </Section>

          <Section title={`🗃️ House deck (${view.houseCount})`}>
            <p className="text-sm text-muted">Cards your group voted to keep. They live with this TV.</p>
            <button className="btn" aria-expanded={deckOpen} onClick={() => setDeckOpen(!deckOpen)}>
              {deckOpen ? "Hide house deck" : "View and edit cards"}
            </button>
            {deckOpen && <HouseDeckList endpoint={`/api/rooms/${view.code}/house`} token={token} compact />}
          </Section>

          <Section title="Game">
            {inGame && (
              <button
                className="btn btn-danger"
                onClick={() => {
                  if (confirm("End the game now and show the recap?")) {
                    void send({ type: "endGame" });
                    onClose();
                  }
                }}
              >
                End game
              </button>
            )}
            <button className="btn" onClick={startFresh} disabled={freshBusy}>
              {freshBusy ? "Starting…" : "🔄 Start a fresh room"}
            </button>
            <p className="text-sm text-muted">New code on the TV, same settings. Players and scores start over.</p>
          </Section>
        </div>
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <h3 className="text-sm font-semibold uppercase tracking-wider text-muted">{title}</h3>
      {children}
    </section>
  );
}

function SoundSliders({ initial, send }: { initial: RoomView["sound"]; send: Send }) {
  const [sound, setLocal] = useState(initial);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const update = (patch: Partial<RoomView["sound"]>) => {
    const next = { ...sound, ...patch };
    setLocal(next);
    if (timer.current) clearTimeout(timer.current);
    // Sliders fire constantly while dragging; send the settled value.
    timer.current = setTimeout(() => void send({ type: "sound", patch: next }), 200);
  };
  return (
    <div className="flex flex-col gap-4">
      {(
        [
          ["music", "🎵 Music"],
          ["sfx", "🔔 Effects"],
        ] as const
      ).map(([key, label]) => (
        <label key={key} className="flex flex-col gap-2">
          <span className="flex justify-between font-semibold">
            {label} <span className="text-muted">{Math.round(sound[key] * 100)}%</span>
          </span>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={sound[key]}
            disabled={sound.muted}
            className="h-8 accent-[var(--accent)]"
            onChange={(e) => update({ [key]: Number(e.target.value) })}
          />
        </label>
      ))}
      <button className="btn" onClick={() => update({ muted: !sound.muted })}>
        {sound.muted ? "🔊 Unmute the TV" : "🔇 Mute the TV"}
      </button>
    </div>
  );
}

/** Host tools for people: hand over host, or remove someone who left. */
export function ManagePlayers({ view, send }: { view: RoomView; send: Send }) {
  const others = view.players.filter((p) => !p.isHost);
  if (others.length === 0) return null;
  const offline = others.filter((p) => !p.connected).length;
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted">
        👑 makes someone else host.{offline > 0 && ` ${offline} offline: remove anyone who left.`}
      </p>
      {others.map((p) => (
        <div key={p.id} className="flex items-center gap-3">
          <Avatar player={p} size={36} dim={!p.connected} />
          <div className="min-w-0 flex-1">
            <div className="truncate font-semibold">{p.name}</div>
            <div className={`text-xs ${p.connected ? "text-good" : "text-muted"}`}>{p.connected ? "Connected" : "Offline"}</div>
          </div>
          <button
            className="btn min-h-11 w-12 shrink-0 px-0 py-1"
            aria-label={`Make ${p.name} the host`}
            title="Make host"
            onClick={() => confirm(`Make ${p.name} the host? You'll become a regular player.`) && send({ type: "passHost", playerId: p.id })}
          >
            👑
          </button>
          <button
            className="btn btn-danger min-h-11 shrink-0 px-3 py-1 text-sm"
            aria-label={`Remove ${p.name}`}
            onClick={() => confirm(`Remove ${p.name} from the room?`) && send({ type: "removePlayer", playerId: p.id })}
          >
            Remove
          </button>
        </div>
      ))}
    </div>
  );
}

