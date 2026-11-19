"use client";

// Everything a host needs occasionally lives here, behind the ⚙️ button, so
// the main screen only shows the next action.

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { quickJoin } from "@/lib/client/quickJoin";
import { audioModeIcon, roomAudioMode, useRoomAudioMode } from "@/lib/client/phoneAudio";
import type { GameId } from "@/lib/hub/types";
import type { HubView as RoomView } from "@/lib/hub/view";
import { GAME_INFO } from "@/games/catalog";
import { SCREENS } from "@/games/screens";
import { HouseDeckList } from "@/components/HouseDeck";
import { ConfirmDialog, type DialogRequest } from "@/components/ConfirmDialog";
import { Avatar } from "@/components/ui";
import { Choice } from "@/components/game";
import { FeedbackPanel } from "./FeedbackPanel";
import { Invite } from "./InviteCard";
import { DeviceSoundControls } from "./PhoneSound";

type Send = (a: unknown) => Promise<boolean>;

/** Whether something in the host menu deserves a look (shown as a dot on ⚙️). */
export function hostNeedsAttention(view: RoomView) {
  const offline = view.players.some((p) => !p.isHost && !p.connected);
  const game = view.game ? SCREENS[view.game.id]?.needsAttention?.(view.game.view as never) : false;
  return Boolean(game) || offline;
}

export function HostMenu({
  view,
  send,
  sendGame,
  token,
  feedbackGameId = view.game?.id ?? null,
  audioBlocked = false,
  onLeave,
  nextHostName,
  onClose,
}: {
  view: RoomView;
  send: Send;
  sendGame: Send;
  token: string;
  feedbackGameId?: GameId | null;
  audioBlocked?: boolean;
  onLeave?: () => Promise<boolean>;
  nextHostName?: string | null;
  onClose: () => void;
}) {
  const [deckOpen, setDeckOpen] = useState(false);
  const [freshBusy, setFreshBusy] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [dialog, setDialog] = useState<DialogRequest | null>(null);
  const router = useRouter();
  const deviceAudioMode = useRoomAudioMode(view.code) ?? "off";

  // New code, same TV and settings. The host joins first so they stay host.
  const runStartFresh = async () => {
    setFreshBusy(true);
    try {
      const res = await fetch(`/api/rooms/${view.code}/fresh`, { method: "POST", headers: { Authorization: `Bearer ${token}` } });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setDialog({
          kind: "alert",
          title: "Couldn't start a new room",
          message: body?.error || "Please try again in a moment.",
        });
        return;
      }
      if (view.noTv) {
        const currentMode = roomAudioMode.get(view.code);
        if (currentMode) roomAudioMode.set(body.code, currentMode);
      }
      await quickJoin(body.code);
      onClose();
      router.push(`/play/${body.code}`);
    } catch {
      setDialog({
        kind: "alert",
        title: "Couldn't start a new room",
        message: "Couldn't reach the server. Check your connection and try again.",
      });
    } finally {
      setFreshBusy(false);
    }
  };
  const startFresh = () => {
    setDialog({
      kind: "confirm",
      title: "Start a fresh room?",
      message: "Start a brand-new room? Everyone gets a new code to join, and scores reset.",
      onConfirm: () => void runStartFresh(),
    });
  };
  const inGame = Boolean(view.game && !view.game.finished);
  const GameSection = view.game ? SCREENS[view.game.id]?.HostMenuSection : undefined;
  const lostHost = Boolean(view.me && !view.me.isHost);
  const currentHostName = view.players.find((p) => p.isHost)?.name ?? "Another player";
  if (lostHost && (dialog !== null || confirmLeave)) {
    if (dialog !== null) setDialog(null);
    if (confirmLeave) setConfirmLeave(false);
  }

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
        <div className="flex items-center justify-between pt-4 pb-3 pl-[max(1.25rem,env(safe-area-inset-left))] pr-[max(1.25rem,env(safe-area-inset-right))]">
          <h2 className="font-display text-2xl font-extrabold">⚙️ Host menu</h2>
          <button className="btn btn-ghost min-h-11 px-4 py-1" onClick={onClose}>
            Done
          </button>
        </div>
        {lostHost ? (
          <div className="flex flex-col items-center gap-4 px-5 pt-2 pb-[calc(2rem+env(safe-area-inset-bottom))] text-center">
            <div className="text-5xl" aria-hidden>
              👑
            </div>
            <h3 className="font-display text-2xl font-extrabold">{currentHostName} is host now</h3>
            <p className="text-sm text-muted">
              Host controls moved to {currentHostName}. You&apos;re back to playing normally.
            </p>
            <button type="button" className="btn btn-primary w-full" onClick={onClose}>
              Got it
            </button>
          </div>
        ) : (
        <div className="flex flex-col gap-6 overflow-y-auto pt-0 pb-[calc(2rem+env(safe-area-inset-bottom))] pl-[max(1.25rem,env(safe-area-inset-left))] pr-[max(1.25rem,env(safe-area-inset-right))]">
          {view.game && GameSection && <GameSection hub={view} game={view.game.view as never} sendGame={sendGame} onClose={onClose} />}

          <Section title="👥 Players">
            <ManagePlayers view={view} send={send} />
            {view.players.length <= 1 && <p className="text-muted">Nobody else has joined yet.</p>}
            <Choice
              label="New players"
              value={view.allowLateJoin}
              onChange={(allow) => send({ type: "lateJoin", allow })}
              options={[
                { value: true, label: "Let them in" },
                { value: false, label: "Lock the room" },
              ]}
            />
          </Section>

          <Section title="📤 Invite friends">
            <Invite code={view.code} compact spectatorToken={view.spectatorToken} />
          </Section>

          {/* TV rooms control the shared TV speaker; phones-only rooms control this device only. */}
          {view.noTv ? (
            <Section title={`${audioModeIcon(deviceAudioMode)} Sound on this device`}>
              <DeviceSoundControls code={view.code} noTv blocked={audioBlocked} />
            </Section>
          ) : (
            <Section title={`${view.sound.muted ? "🔇" : "🔊"} TV sound`}>
              <SoundSliders initial={view.sound} send={send} />
            </Section>
          )}

          {view.hasHouseDeck && (
            <Section title={`🗃️ House deck (${view.houseCount})`}>
              <p className="text-sm text-muted">
                {view.noTv
                  ? "Cards your group voted to keep. They live with the room creator's device."
                  : "Cards your group voted to keep. They live with this TV."}
              </p>
              <button className="btn" aria-expanded={deckOpen} onClick={() => setDeckOpen(!deckOpen)}>
                {deckOpen ? "Hide house deck" : "View and edit cards"}
              </button>
              {deckOpen && <HouseDeckList endpoint={`/api/rooms/${view.code}/house`} token={token} compact />}
            </Section>
          )}

          <Section title="Game">
            {inGame && (
              <>
                <button
                  className="btn btn-danger"
                  onClick={() =>
                    setDialog({
                      kind: "confirm",
                      title: "End this game?",
                      message: `End ${GAME_INFO[view.game!.id].name} now? The current leader gets the trophy.`,
                      danger: true,
                      onConfirm: () => {
                        void send({ type: "endGame" });
                        onClose();
                      },
                    })
                  }
                >
                  🏆 End now and crown the leader
                </button>
                <button
                  className="btn"
                  onClick={() =>
                    setDialog({
                      kind: "confirm",
                      title: "End without trophies?",
                      message: `End ${GAME_INFO[view.game!.id].name} now without awarding trophies?`,
                      danger: true,
                      onConfirm: () => {
                        void send({ type: "endGame", award: false });
                        onClose();
                      },
                    })
                  }
                >
                  End now, no trophies
                </button>
              </>
            )}
            {view.game && (
              <button
                className="btn"
                onClick={() => {
                  if (!inGame) {
                    void send({ type: "backToLobby" });
                    onClose();
                    return;
                  }
                  setDialog({
                    kind: "confirm",
                    title: "Leave this game?",
                    message: "Leave this game and go back to the game picker?",
                    onConfirm: () => {
                      void send({ type: "backToLobby" });
                      onClose();
                    },
                  });
                }}
              >
                🎮 Back to the game picker
              </button>
            )}
            <button className="btn" onClick={startFresh} disabled={freshBusy}>
              {freshBusy ? "Starting…" : "🔄 Start a fresh room"}
            </button>
            <p className="text-sm text-muted">
              {view.noTv ? "New room code, same settings." : "New code on the TV, same settings."} Players and scores start over.
            </p>
            {onLeave &&
              (!confirmLeave ? (
                <button
                  type="button"
                  className="btn border-accent/40 text-accent"
                  disabled={freshBusy || leaving}
                  onClick={() => setConfirmLeave(true)}
                >
                  🚪 Leave room
                </button>
              ) : (
                <div className="panel flex flex-col gap-3 p-4">
                  <p className="text-sm text-muted">
                    {nextHostName
                      ? `Leave room ${view.code}? Host will pass to ${nextHostName}.`
                      : `Leave room ${view.code}?`}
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
              ))}
          </Section>

          {feedbackGameId && (
            <Section title="Feedback">
              <FeedbackPanel code={view.code} token={token} gameId={feedbackGameId} />
            </Section>
          )}
        </div>
        )}
      </div>
      {!lostHost && <ConfirmDialog dialog={dialog} onClose={() => setDialog(null)} />}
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

/** Host tools for people: hand over host, remove an offline seat, or kick & block. */
export function ManagePlayers({ view, send }: { view: RoomView; send: Send }) {
  const [confirming, setConfirming] = useState<{ id: string; block: boolean } | null>(null);
  const [passTarget, setPassTarget] = useState<{ id: string; name: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const others = view.players.filter((p) => !p.isHost);
  if (others.length === 0) return null;
  const offline = others.filter((p) => !p.connected).length;
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted">
        👑 makes someone else host.
        {offline > 0 &&
          ` ${offline} offline: remove anyone who left (${view.allowLateJoin ? "they can rejoin" : "they can rejoin once you unlock the room"}).`}
      </p>
      {others.map((p) => {
        const isConfirming = confirming?.id === p.id;
        return (
          <div key={p.id} className="flex flex-col gap-2">
            <div className="flex items-center gap-3">
              <Avatar player={p} size={36} dim={!p.connected} />
              <div className="min-w-0 flex-1">
                <div className="truncate font-semibold">{p.name}</div>
                <div className={`text-xs ${p.connected ? "text-good" : "text-muted"}`}>{p.connected ? "Connected" : "Offline"}</div>
              </div>
              <button
                type="button"
                className="btn min-h-11 w-12 shrink-0 px-0 py-1"
                aria-label={`Make ${p.name} the host`}
                title="Make host"
                disabled={busy}
                onClick={() => setPassTarget({ id: p.id, name: p.name })}
              >
                👑
              </button>
              {!isConfirming &&
                (p.connected ? (
                  <button
                    type="button"
                    className="btn btn-danger min-h-11 shrink-0 px-3 py-1 text-sm"
                    aria-label={`Remove and block ${p.name}`}
                    disabled={busy}
                    onClick={() => setConfirming({ id: p.id, block: true })}
                  >
                    Remove &amp; block
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn min-h-11 shrink-0 px-3 py-1 text-sm"
                    aria-label={`Remove ${p.name}`}
                    disabled={busy}
                    onClick={() => setConfirming({ id: p.id, block: false })}
                  >
                    Remove
                  </button>
                ))}
            </div>
            {isConfirming && (
              <div className="panel flex flex-col gap-3 p-3">
                <p className="text-sm text-muted">
                  {confirming.block
                    ? `Remove and block ${p.name}? They won't be able to rejoin room ${view.code}.`
                    : view.allowLateJoin
                      ? `Remove ${p.name} from the room? They can rejoin anytime.`
                      : `Remove ${p.name} from the room? They can rejoin once you unlock the room.`}
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    className="btn btn-danger flex-1 text-sm"
                    disabled={busy}
                    onClick={async () => {
                      setBusy(true);
                      try {
                        await send(
                          confirming.block
                            ? { type: "removePlayer", playerId: p.id, block: true }
                            : { type: "removePlayer", playerId: p.id },
                        );
                        setConfirming(null);
                      } finally {
                        setBusy(false);
                      }
                    }}
                  >
                    {confirming.block ? "Remove & block" : "Remove"}
                  </button>
                  {confirming.block && view.allowLateJoin && (
                    <button
                      type="button"
                      className="btn btn-danger flex-1 text-sm"
                      disabled={busy}
                      onClick={async () => {
                        setBusy(true);
                        try {
                          const ok = await send({ type: "removePlayer", playerId: p.id, block: true });
                          if (ok) await send({ type: "lateJoin", allow: false });
                          setConfirming(null);
                        } finally {
                          setBusy(false);
                        }
                      }}
                    >
                      Remove, block &amp; lock room
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-ghost text-sm"
                    disabled={busy}
                    onClick={() => setConfirming(null)}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </div>
        );
      })}
      <ConfirmDialog
        dialog={
          passTarget
            ? {
                kind: "confirm",
                title: "Pass host?",
                message: `Make ${passTarget.name} the host? You'll become a regular player.`,
                onConfirm: () => {
                  void send({ type: "passHost", playerId: passTarget.id });
                },
              }
            : null
        }
        onClose={() => setPassTarget(null)}
      />
    </div>
  );
}

