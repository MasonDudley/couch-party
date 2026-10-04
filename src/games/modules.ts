// Server-side registry of game rules. (Client screens live in ./screens.tsx.)

import type { GameModule } from "@/lib/hub/module";
import type { GameId } from "@/lib/hub/types";
import { swayModule } from "./sway/module";
import { thinkAlike } from "./thinkalike/module";
import { twoTruths } from "./twotruths/module";

import { bluffinitions, triviaNight, closeCall } from "./rounds/module";
import { mafia } from "./mafia/module";
import { doodle } from "./doodle/module";

import { ARCADE_IDS, arcadeGame } from "./arcade/module";

import { miniGolf } from "./sports/golf";
import { pool } from "./sports/pool";

export const MODULES: Partial<Record<GameId, GameModule<unknown, unknown>>> = {
  ...Object.fromEntries(
    ARCADE_IDS.map((id) => [
      id,
      arcadeGame(id) as GameModule<unknown, unknown>,
    ]),
  ),
  minigolf: miniGolf as GameModule<unknown, unknown>,
  pool: pool as GameModule<unknown, unknown>,
  bluff: bluffinitions as GameModule<unknown, unknown>,
  trivia: triviaNight as GameModule<unknown, unknown>,
  closecall: closeCall as GameModule<unknown, unknown>,
  mafia: mafia as GameModule<unknown, unknown>,
  doodle: doodle as GameModule<unknown, unknown>,
  sway: swayModule as GameModule<unknown, unknown>,
  thinkalike: thinkAlike as GameModule<unknown, unknown>,
  twotruths: twoTruths as GameModule<unknown, unknown>,
};
