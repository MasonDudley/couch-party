// Turns untrusted request JSON into a well-formed Action. Anything server-supplied
// (like house cards) is never accepted from the client.

import { GameError } from "@/lib/game/engine";
import type { Action, Card, SettingsPatch, Submission } from "@/lib/game/types";

type Json = Record<string, unknown>;

const str = (v: unknown) => (typeof v === "string" ? v : "");
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);

export function parseAction(body: unknown): Action {
  if (!body || typeof body !== "object") throw new GameError("Invalid request.");
  const b = body as Json;
  const phaseId = num(b.phaseId);
  switch (b.type) {
    case "settings":
      return { type: "settings", patch: (b.patch ?? {}) as SettingsPatch };
    case "start":
      return { type: "start" };
    case "submit": {
      const c = (b.card ?? {}) as Json;
      const id = str(b.id).slice(0, 32);
      if (!id) throw new GameError("Missing submission id.");
      return {
        type: "submit",
        id,
        card: {
          format: c.format === "versus" ? "versus" : "position",
          text: str(c.text),
          sideA: str(c.sideA),
          sideB: str(c.sideB),
          context: str(c.context),
          heat: num(c.heat) as 1 | 2 | 3,
        },
      };
    }
    case "unsubmit":
      return { type: "unsubmit", id: str(b.id) };
    case "beginReview":
      return { type: "beginReview", phaseId };
    case "review": {
      const e = b.edits as Json | undefined;
      let edits: Partial<Card> | undefined;
      if (e) {
        edits = {};
        if (e.format === "versus" || e.format === "position") edits.format = e.format;
        for (const k of ["text", "sideA", "sideB", "context"] as const) if (typeof e[k] === "string") edits[k] = e[k];
        if ([1, 2, 3].includes(num(e.heat))) edits.heat = num(e.heat) as 1 | 2 | 3;
      }
      return { type: "review", id: str(b.id), status: str(b.status) as Submission["status"], edits };
    }
    case "finishReview":
      return { type: "finishReview", phaseId };
    case "vote":
      return { type: "vote", phaseId, side: b.side === "B" ? "B" : "A" };
    case "advance":
    case "skip":
      return { type: b.type, phaseId };
    case "pause":
    case "resume":
    case "requestSkip":
    case "report":
    case "endGame":
    case "playAgain":
      return { type: b.type };
    case "addTime":
      return { type: "addTime", seconds: num(b.seconds) || 30 };
    case "keepVote":
      return { type: "keepVote", keep: b.keep === true };
    case "hostKeep":
      return { type: "hostKeep", keep: b.keep === true };
    case "passHost":
      return { type: "passHost", playerId: str(b.playerId) };
    case "removePlayer":
      return { type: "removePlayer", playerId: str(b.playerId) };
    case "sound": {
      const p = (b.patch ?? {}) as Json;
      const patch: { music?: number; sfx?: number; muted?: boolean } = {};
      if (typeof p.music === "number") patch.music = p.music;
      if (typeof p.sfx === "number") patch.sfx = p.sfx;
      if (typeof p.muted === "boolean") patch.muted = p.muted;
      return { type: "sound", patch };
    }
    case "rename":
      return { type: "rename", name: str(b.name), avatar: str(b.avatar), color: str(b.color) };
    default:
      throw new GameError("Unknown action.");
  }
}
