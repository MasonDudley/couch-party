"use client";

// Per-device sound controls for phones: Off, SFX only (for FaceTime/Discord
// voice calls), or Music + SFX, plus local volume sliders. Changes apply only
// to this device and never mutate room-wide `view.sound`.

import { useEffect } from "react";
import { Choice } from "@/components/game";
import { audioReady, unlockAudio } from "@/lib/client/sound";
import {
  audioModeIcon,
  deviceAudioLevels,
  roomAudioMode,
  useDeviceAudioLevels,
  useRoomAudioMode,
  type DeviceAudioMode,
} from "@/lib/client/phoneAudio";

type ControlChoice = DeviceAudioMode | "follow";

export function DeviceSoundControls({
  code,
  noTv,
  blocked = false,
}: {
  code: string;
  noTv: boolean;
  blocked?: boolean;
}) {
  const storedMode = useRoomAudioMode(code);
  const levels = useDeviceAudioLevels();
  const choice: ControlChoice =
    !noTv && (storedMode === null || storedMode === undefined) ? "follow" : (storedMode ?? "off");
  const customAudio = choice === "sfx" || choice === "all";

  const chooseMode = (next: ControlChoice) => {
    if (next === "follow") {
      roomAudioMode.clear(code);
      if (audioReady()) void unlockAudio({ playback: false });
      return;
    }
    roomAudioMode.set(code, next);
    if (next !== "off") {
      void unlockAudio({ playback: true });
    } else if (audioReady()) {
      void unlockAudio({ playback: false });
    }
  };

  const options: { value: ControlChoice; label: string }[] = noTv
    ? [
        { value: "off", label: "🔇 Off" },
        { value: "sfx", label: "🔔 SFX only" },
        { value: "all", label: "🔊 Music + SFX" },
      ]
    : [
        { value: "follow", label: "📺 Follow TV" },
        { value: "off", label: "🔇 Off" },
        { value: "sfx", label: "🔔 SFX only" },
        { value: "all", label: "🔊 Music + SFX" },
      ];

  return (
    <div className="flex flex-col gap-4">
      <Choice
        label="This device"
        value={choice}
        onChange={chooseMode}
        options={options}
      />
      <p className="text-sm text-muted">
        {choice === "follow"
          ? "The TV plays room sound. Button and tap sounds on this phone follow the TV's volume and respect your phone's Silent switch."
          : choice === "off"
            ? noTv
              ? "Off by default on joining phones so devices in the same room don't echo. Pick SFX only for FaceTime or voice calls, or Music + SFX for a room speaker."
              : "All sound muted on this phone, including tap sounds. The TV still plays room sound."
            : choice === "sfx"
              ? "Sound effects on, looping music off — keeps FaceTime, Discord, and voice calls clear. Only affects this device."
              : "Playing room music and sound effects on this device only. Changing this won't affect other players."}
      </p>
      {blocked && customAudio && (
        <button type="button" className="btn btn-primary" onClick={() => void unlockAudio({ playback: true })}>
          🔊 Tap to start sound on this device
        </button>
      )}
      {customAudio && (
        <div className="flex flex-col gap-3">
          <label className="flex flex-col gap-1.5">
            <span className="flex justify-between font-semibold">
              🔔 Effects <span className="text-muted">{Math.round(levels.sfx * 100)}%</span>
            </span>
            <input
              type="range"
              aria-label="Device effects volume"
              min={0}
              max={1}
              step={0.05}
              value={levels.sfx}
              className="h-8 accent-[var(--accent)]"
              onChange={(e) => deviceAudioLevels.set({ sfx: Number(e.target.value) })}
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="flex justify-between font-semibold">
              🎵 Music{" "}
              <span className="text-muted">
                {choice === "sfx" ? "Off in SFX-only mode" : `${Math.round(levels.music * 100)}%`}
              </span>
            </span>
            <input
              type="range"
              aria-label="Device music volume"
              min={0}
              max={1}
              step={0.05}
              value={levels.music}
              disabled={choice === "sfx"}
              className="h-8 accent-[var(--accent)] disabled:opacity-40"
              onChange={(e) => deviceAudioLevels.set({ music: Number(e.target.value) })}
            />
          </label>
        </div>
      )}
    </div>
  );
}

export function PhoneSoundSheet({
  code,
  noTv,
  blocked,
  onClose,
}: {
  code: string;
  noTv: boolean;
  blocked: boolean;
  onClose: () => void;
}) {
  const storedMode = useRoomAudioMode(code);
  const mode: DeviceAudioMode = storedMode ?? "off";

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
    <div
      className="fixed inset-0 z-50 flex items-end justify-center"
      role="dialog"
      aria-modal="true"
      aria-label="Sound on this device"
    >
      <button className="anim-fade absolute inset-0 bg-black/60" aria-label="Close sound settings" onClick={onClose} />
      <div className="anim-sheet relative flex max-h-[88dvh] w-full max-w-lg flex-col gap-5 overflow-y-auto rounded-t-3xl border-t border-line bg-bg-2 pt-4 pb-[calc(2rem+env(safe-area-inset-bottom))] pl-[max(1.25rem,env(safe-area-inset-left))] pr-[max(1.25rem,env(safe-area-inset-right))] shadow-2xl">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-2xl font-extrabold">{audioModeIcon(mode)} Sound on this device</h2>
          <button type="button" className="btn btn-ghost min-h-11 px-4 py-1" onClick={onClose}>
            Done
          </button>
        </div>
        <DeviceSoundControls code={code} noTv={noTv} blocked={blocked} />
      </div>
    </div>
  );
}
