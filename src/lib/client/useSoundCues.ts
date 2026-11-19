"use client";

// Shared room sound cue driver for both the TV display and opted-in phones.
// Supports full audio (music + SFX) as well as SFX-only mode for voice calls.

import { useEffect, useRef } from "react";
import type { HubView } from "@/lib/hub/view";
import { sfx } from "@/lib/client/sound";
import { duck, setMood, setMusicScene, setPaused, setUrgent } from "@/lib/client/music";
import { musicScene } from "@/lib/client/soundtracks";

export interface SoundCuesOptions {
  /** Play stage cues, join/done pops, and countdown ticks. */
  sfx: boolean;
  /** Play looping procedural background music (false in SFX-only mode). */
  music: boolean;
}

const DEFAULT_OPTIONS: SoundCuesOptions = { sfx: true, music: true };

/** Music by mood, a sound cue per stage change, pops as players finish, and countdown ticks. */
export function useSoundCues(
  view: HubView | null,
  seconds: number | null,
  options: SoundCuesOptions = DEFAULT_OPTIONS,
) {
  const sfxOn = options.sfx;
  const musicOn = options.music;
  const lastStage = useRef<string | null>(null);
  const lastSecond = useRef<number | null>(null);
  const lastPlayers = useRef(0);
  const lastDone = useRef(0);
  const lastSelected = useRef<string | null>(null);
  const meta = view?.game?.view.meta;

  const mood = view ? (view.game ? (meta?.mood ?? "lobby") : "lobby") : null;
  const paused = meta?.pausedMs != null;
  const intense = Boolean(meta?.intense);
  const scene = musicScene(view?.game?.id);
  const musicSeed = view ? `${view.code}:${view.gameNumber}:${view.game?.id ?? view.selectedGame}` : "";

  useEffect(() => {
    if (!musicOn) {
      setMood("off");
      return;
    }
    setMusicScene(scene, musicSeed);
    if (mood) setMood(mood);
  }, [musicOn, mood, scene, musicSeed]);

  useEffect(() => {
    if (!musicOn) return;
    setPaused(paused);
  }, [musicOn, paused]);

  useEffect(() => {
    if (!musicOn) {
      setUrgent(false);
      return;
    }
    setUrgent((intense || scene === "trivia" || scene === "closecall") && seconds !== null && seconds <= 15 && !paused);
  }, [musicOn, intense, seconds, paused, scene]);

  useEffect(() => {
    if (!view) return;
    const stage = view.game ? `${view.game.id}:${view.gameNumber}:${meta?.stageKey}` : "lobby";
    if (sfxOn) {
      if (lastStage.current && lastStage.current !== stage) {
        if (meta?.cue) {
          sfx[meta.cue]();
          if (musicOn) duck(meta.cue === "fanfare" ? 1.5 : 1.1);
        } else if (!view.game) sfx.menu();
      }
      if (!view.game && lastSelected.current && lastSelected.current !== view.selectedGame) sfx.menu();
    }
    lastSelected.current = view.selectedGame;
    lastStage.current = stage;

    if (sfxOn && view.players.length > lastPlayers.current && lastPlayers.current > 0) sfx.join();
    lastPlayers.current = view.players.length;

    const done = meta?.doneIds?.length ?? 0;
    if (sfxOn && done > lastDone.current) sfx.pop();
    lastDone.current = done;
  }, [view, meta, sfxOn, musicOn]);

  useEffect(() => {
    if (seconds === null || seconds === lastSecond.current) return;
    lastSecond.current = seconds;
    if (!sfxOn) return;
    if (!meta?.timerTotal || meta.pausedMs != null) return;
    if (seconds > 0 && seconds <= 5) sfx.urgent();
    else if (meta.intense && seconds <= 10 && seconds > 5) sfx.tick();
  }, [seconds, meta, sfxOn]);
}
