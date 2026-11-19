"use client";

// Client-side registry: each game's TV screen, phone screen, and host setup.

import type { ComponentType } from "react";
import type { GameId } from "@/lib/hub/types";
import type { HubView } from "@/lib/hub/view";
import { DECK_NAMES } from "@/content";
import { SwayTv } from "./sway/Tv";
import {
  SwayHostMenuSection,
  SwayPhone,
  swayNeedsAttention,
} from "./sway/Phone";
import { SwaySettings } from "./sway/Settings";
import type { Settings as SwaySettingsT } from "./sway/types";
import {
  ThinkPhone,
  ThinkSettings,
  ThinkTv,
  thinkSummary,
} from "./thinkalike/screens";
import {
  TwoTruthsPhone,
  TwoTruthsSettings,
  TwoTruthsTv,
  twoTruthsSummary,
} from "./twotruths/screens";

import {
  RoundTv,
  RoundPhone,
  RoundSettings,
  roundSummary,
} from "./rounds/screens";
import {
  MafiaTv,
  MafiaPhone,
  MafiaSettings,
  mafiaSummary,
} from "./mafia/screens";
import {
  DoodleTv,
  DoodlePhone,
  DoodleSettings,
  doodleSummary,
} from "./doodle/screens";

import {
  ArcadeTv,
  ArcadePhone,
  ArcadeSettings,
  arcadeSummary,
} from "./arcade/screens";

import {
  GolfTv,
  GolfPhone,
  GolfSetup,
  PoolTv,
  PoolPhone,
  PoolSetup,
  golfSummary,
  poolSummary,
} from "./sports/screens";

export type SendFn = (a: unknown) => Promise<boolean>;

export interface GameScreens {
  /** Shared display. `game` is the game's own view. */
  Tv: ComponentType<{
    hub: HubView;
    game: never;
    seconds: number;
    paused: boolean;
    audio?: boolean;
  }>;
  /** Each phone, including the host's round controls. */
  Phone: ComponentType<{
    hub: HubView;
    game: never;
    sendGame: SendFn;
    seconds: number | null;
    token?: string;
    audio?: boolean;
  }>;
  /** Host's setup in the lobby. */
  Settings?: ComponentType<{
    hub: HubView;
    settings: unknown;
    sendHub: SendFn;
  }>;
  /** Short chips describing the settings, for the TV lobby. */
  summary?: (settings: never) => string[];
  /** Extra items in the Host menu while the game runs. */
  HostMenuSection?: ComponentType<{
    hub: HubView;
    game: never;
    sendGame: SendFn;
    onClose: () => void;
  }>;
  needsAttention?: (game: never) => boolean;
}

export const SCREENS: Partial<Record<GameId, GameScreens>> = {
  minigolf: {
    Tv: GolfTv,
    Phone: GolfPhone,
    Settings: GolfSetup,
    summary: golfSummary,
  } as GameScreens,
  pool: {
    Tv: PoolTv,
    Phone: PoolPhone,
    Settings: PoolSetup,
    summary: poolSummary,
  } as GameScreens,
  ...Object.fromEntries(
    [
      "wordrush",
      "tiletangle",
      "categorysprint",
      "memorydash",
      "codebreak",
      "quicksort",
      "patternpanic",
      "oneletter",
      "taptarget",
      "riskit",
    ].map((id) => [
      id,
      {
        Tv: ArcadeTv,
        Phone: ArcadePhone,
        Settings: ArcadeSettings,
        summary: arcadeSummary,
      } as GameScreens,
    ]),
  ),
  bluff: {
    Tv: RoundTv,
    Phone: RoundPhone,
    Settings: RoundSettings,
    summary: roundSummary,
  } as GameScreens,
  trivia: {
    Tv: RoundTv,
    Phone: RoundPhone,
    Settings: RoundSettings,
    summary: roundSummary,
  } as GameScreens,
  closecall: {
    Tv: RoundTv,
    Phone: RoundPhone,
    Settings: RoundSettings,
    summary: roundSummary,
  } as GameScreens,
  mafia: {
    Tv: MafiaTv,
    Phone: MafiaPhone,
    Settings: MafiaSettings,
    summary: mafiaSummary,
  } as GameScreens,
  doodle: {
    Tv: DoodleTv,
    Phone: DoodlePhone,
    Settings: DoodleSettings,
    summary: doodleSummary,
  } as GameScreens,
  sway: {
    Tv: SwayTv as GameScreens["Tv"],
    Phone: SwayPhone as GameScreens["Phone"],
    Settings: SwaySettings,
    summary: ((s: SwaySettingsT) => {
      const mode =
        s.mode === "crowd"
          ? `Crowd mode · ${s.crowd.cardsPerPlayer} card${s.crowd.cardsPerPlayer > 1 ? "s" : ""} each`
          : s.mode === "house"
            ? "House deck"
            : "Classic";
      const decks =
        s.mode === "crowd" && s.crowd.pool === "custom"
          ? []
          : s.decks.map((d) => DECK_NAMES[d]);
      return [
        mode,
        ...decks,
        `Up to ${"🔥".repeat(s.maxHeat)}`,
        s.rounds === 0 ? "Every card" : `${s.rounds} cards`,
      ];
    }) as GameScreens["summary"],
    HostMenuSection: SwayHostMenuSection as GameScreens["HostMenuSection"],
    needsAttention: swayNeedsAttention as GameScreens["needsAttention"],
  },
  thinkalike: {
    Tv: ThinkTv as GameScreens["Tv"],
    Phone: ThinkPhone as GameScreens["Phone"],
    Settings: ThinkSettings,
    summary: thinkSummary as GameScreens["summary"],
  },
  twotruths: {
    Tv: TwoTruthsTv as GameScreens["Tv"],
    Phone: TwoTruthsPhone as GameScreens["Phone"],
    Settings: TwoTruthsSettings,
    summary: twoTruthsSummary as GameScreens["summary"],
  },
};
