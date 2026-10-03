// Server-side registry of game rules. (Client screens live in ./screens.tsx.)

import type { GameModule } from "@/lib/hub/module";
import type { GameId } from "@/lib/hub/types";
import { swayModule } from "./sway/module";

export const MODULES: Partial<Record<GameId, GameModule<unknown, unknown>>> = {
  sway: swayModule as GameModule<unknown, unknown>,
};
