import type { GameModule } from "@/lib/hub/module";
import {
  applySway,
  DEFAULT_SETTINGS,
  finishSway,
  maintainSway,
  parseSwayAction,
  patchSettings,
  removeFromSway,
  startSway,
} from "./engine";
import { buildSwayView } from "./view";
import type { Settings, SwayState } from "./types";
import { leaders } from "@/lib/hub/kit";

export const swayModule: GameModule<SwayState, Settings> = {
  id: "sway",
  minPlayers: 2,
  usesHouseDeck: true,
  defaultSettings: DEFAULT_SETTINGS,
  patchSettings,
  start: startSway,
  apply: (state, actor, action, ctx) => applySway(state, actor, parseSwayAction(action), ctx),
  maintain: maintainSway,
  end: (state, ctx) => {
    if (state.phase !== "recap") finishSway(state, ctx);
  },
  finished: (state) => state.phase === "recap",
  winners: (state) => leaders(Object.fromEntries(Object.entries(state.stats).map(([id, s]) => [id, s.score]))),
  onPlayerRemoved: (state, id) => removeFromSway(state, id),
  view: buildSwayView,
};
