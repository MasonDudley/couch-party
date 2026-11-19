"use client";

// Client-side registry: each game's TV screen, phone screen, and host setup,
// loaded on demand so rooms only download the games they actually pick/play.

import dynamic from "next/dynamic";
import { Component, type ComponentType, type ReactNode } from "react";
import type { GameId } from "@/lib/hub/types";
import type { HubView } from "@/lib/hub/view";
import { DECK_NAMES } from "@/content/meta";
import type { Settings as SwaySettingsT } from "./sway/types";
import type { SwayView } from "./sway/view";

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
  /** Optional reason the game cannot start yet (beyond minPlayers). */
  startBlockReason?: (hub: HubView, settings: never) => string | null;
  /** Extra items in the Host menu while the game runs. */
  HostMenuSection?: ComponentType<{
    hub: HubView;
    game: never;
    sendGame: SendFn;
    onClose: () => void;
  }>;
  needsAttention?: (game: never) => boolean;
}

export function retryImport<T>(
  loader: () => Promise<T>,
  retries = 2,
  delayMs = 200,
): Promise<T> {
  return loader().catch((err) => {
    if (retries <= 0) throw err;
    return new Promise<T>((resolve, reject) => {
      setTimeout(() => {
        retryImport(loader, retries - 1, delayMs * 2).then(resolve, reject);
      }, delayMs);
    });
  });
}

function reloadPage() {
  if (typeof window !== "undefined") window.location.reload();
}

function isChunkLoadError(error: unknown, depth = 0): boolean {
  if (!error || typeof error !== "object" || depth > 4) return false;
  const err = error as { name?: unknown; message?: unknown; cause?: unknown };
  if (err.name === "ChunkLoadError") return true;
  if (
    typeof err.message === "string" &&
    /ChunkLoadError|Loading chunk|dynamically imported module|Importing a module script failed|Failed to fetch/i.test(
      err.message,
    )
  ) {
    return true;
  }
  return err.cause ? isChunkLoadError(err.cause, depth + 1) : false;
}

export class ScreenErrorBoundary extends Component<
  { children: ReactNode; compact?: boolean; onReload?: () => void },
  { hasError: boolean; isChunkError: boolean }
> {
  override state = { hasError: false, isChunkError: false };

  static getDerivedStateFromError(error: unknown) {
    return { hasError: true, isChunkError: isChunkLoadError(error) };
  }

  override render() {
    if (!this.state.hasError) return this.props.children;
    const onReload = this.props.onReload ?? reloadPage;
    const heading = this.state.isChunkError ? "Couldn't load this game" : "Something went wrong";
    const detail = this.state.isChunkError
      ? "The connection may have dropped or a new version went live. Reloading puts you right back in the room."
      : "An unexpected error happened in this game screen. Reloading puts you right back in the room.";
    if (this.props.compact) {
      return (
        <div
          role="alert"
          className="panel flex flex-wrap items-center justify-center gap-2 p-4 text-center text-sm text-muted"
        >
          <span className="font-semibold text-ink">{heading}</span>
          <span aria-hidden>·</span>
          <button
            type="button"
            className="btn btn-ghost min-h-9 px-3 py-1 text-sm font-bold text-accent"
            onClick={onReload}
          >
            Reload
          </button>
        </div>
      );
    }
    return (
      <div role="alert" className="flex flex-1 flex-col items-center justify-center gap-4 p-8 text-center">
        <div className="flex flex-wrap items-center justify-center gap-3 font-display text-2xl font-bold text-ink">
          <span>{heading}</span>
          <span aria-hidden className="text-muted">·</span>
          <button type="button" autoFocus className="btn btn-primary text-lg" onClick={onReload}>
            Reload
          </button>
        </div>
        <p className="max-w-md text-sm text-muted">{detail}</p>
      </div>
    );
  }
}

function ScreenLoading({ error }: { error?: Error | null }) {
  if (error) throw error;
  return (
    <div role="status" className="flex flex-1 items-center justify-center p-8 text-muted">
      <span className="waiting-dots">Loading game</span>
    </div>
  );
}

function SilentLoading({ error }: { error?: Error | null }) {
  if (error) throw error;
  return null;
}

const loading = ({ error }: { error?: Error | null }) => <ScreenLoading error={error} />;
const noFallback = ({ error }: { error?: Error | null }) => <SilentLoading error={error} />;

function withScreenBoundary<P extends object>(
  Screen: ComponentType<P>,
  compact = false,
): ComponentType<P> {
  function GuardedScreen(props: P) {
    return (
      <ScreenErrorBoundary compact={compact}>
        <Screen {...props} />
      </ScreenErrorBoundary>
    );
  }
  GuardedScreen.displayName = `Guarded(${Screen.displayName ?? Screen.name ?? "Screen"})`;
  return GuardedScreen;
}

const GolfTv = withScreenBoundary(
  dynamic(() => retryImport(() => import("./sports/screens").then((m) => m.GolfTv)), { loading }),
);
const GolfPhone = withScreenBoundary(
  dynamic(() => retryImport(() => import("./sports/screens").then((m) => m.GolfPhone)), { loading }),
);
const GolfSetup = withScreenBoundary(
  dynamic(() => retryImport(() => import("./sports/screens").then((m) => m.GolfSetup)), { loading: noFallback }),
  true,
);
const PoolTv = withScreenBoundary(
  dynamic(() => retryImport(() => import("./sports/screens").then((m) => m.PoolTv)), { loading }),
);
const PoolPhone = withScreenBoundary(
  dynamic(() => retryImport(() => import("./sports/screens").then((m) => m.PoolPhone)), { loading }),
);
const PoolSetup = withScreenBoundary(
  dynamic(() => retryImport(() => import("./sports/screens").then((m) => m.PoolSetup)), { loading: noFallback }),
  true,
);

const ArcadeTv = withScreenBoundary(
  dynamic(() => retryImport(() => import("./arcade/screens").then((m) => m.ArcadeTv)), { loading }),
);
const ArcadePhone = withScreenBoundary(
  dynamic(() => retryImport(() => import("./arcade/screens").then((m) => m.ArcadePhone)), { loading }),
);
const ArcadeSettings = withScreenBoundary(
  dynamic(() => retryImport(() => import("./arcade/screens").then((m) => m.ArcadeSettings)), { loading: noFallback }),
  true,
);

const RoundTv = withScreenBoundary(
  dynamic(() => retryImport(() => import("./rounds/screens").then((m) => m.RoundTv)), { loading }),
);
const RoundPhone = withScreenBoundary(
  dynamic(() => retryImport(() => import("./rounds/screens").then((m) => m.RoundPhone)), { loading }),
);
const RoundSettings = withScreenBoundary(
  dynamic(() => retryImport(() => import("./rounds/screens").then((m) => m.RoundSettings)), { loading: noFallback }),
  true,
);

const MafiaTv = withScreenBoundary(
  dynamic(() => retryImport(() => import("./mafia/screens").then((m) => m.MafiaTv)), { loading }),
);
const MafiaPhone = withScreenBoundary(
  dynamic(() => retryImport(() => import("./mafia/screens").then((m) => m.MafiaPhone)), { loading }),
);
const MafiaSettings = withScreenBoundary(
  dynamic(() => retryImport(() => import("./mafia/screens").then((m) => m.MafiaSettings)), { loading: noFallback }),
  true,
);

const DoodleTv = withScreenBoundary(
  dynamic(() => retryImport(() => import("./doodle/screens").then((m) => m.DoodleTv)), { loading }),
);
const DoodlePhone = withScreenBoundary(
  dynamic(() => retryImport(() => import("./doodle/screens").then((m) => m.DoodlePhone)), { loading }),
);
const DoodleSettings = withScreenBoundary(
  dynamic(() => retryImport(() => import("./doodle/screens").then((m) => m.DoodleSettings)), { loading: noFallback }),
  true,
);

const SwayTv = withScreenBoundary(
  dynamic(() => retryImport(() => import("./sway/Tv").then((m) => m.SwayTv)), { loading }),
);
const SwayPhone = withScreenBoundary(
  dynamic(() => retryImport(() => import("./sway/Phone").then((m) => m.SwayPhone)), { loading }),
);
const SwaySettings = withScreenBoundary(
  dynamic(() => retryImport(() => import("./sway/Settings").then((m) => m.SwaySettings)), { loading: noFallback }),
  true,
);
const SwayHostMenuSection = withScreenBoundary(
  dynamic(() => retryImport(() => import("./sway/Phone").then((m) => m.SwayHostMenuSection)), {
    loading: noFallback,
  }),
  true,
);

const ThinkTv = withScreenBoundary(
  dynamic(() => retryImport(() => import("./thinkalike/screens").then((m) => m.ThinkTv)), { loading }),
);
const ThinkPhone = withScreenBoundary(
  dynamic(() => retryImport(() => import("./thinkalike/screens").then((m) => m.ThinkPhone)), { loading }),
);
const ThinkSettings = withScreenBoundary(
  dynamic(() => retryImport(() => import("./thinkalike/screens").then((m) => m.ThinkSettings)), {
    loading: noFallback,
  }),
  true,
);

const TwoTruthsTv = withScreenBoundary(
  dynamic(() => retryImport(() => import("./twotruths/screens").then((m) => m.TwoTruthsTv)), { loading }),
);
const TwoTruthsPhone = withScreenBoundary(
  dynamic(() => retryImport(() => import("./twotruths/screens").then((m) => m.TwoTruthsPhone)), { loading }),
);
const TwoTruthsSettings = withScreenBoundary(
  dynamic(() => retryImport(() => import("./twotruths/screens").then((m) => m.TwoTruthsSettings)), {
    loading: noFallback,
  }),
  true,
);

// Pure lobby summary / attention helpers live inline so importing SCREENS never
// pulls any game's screen or physics bundle into the initial entry chunk.
const golfSummary = (s: { holes: number; seconds: number }) => [
  `${s.holes} holes`,
  `${s.seconds / 60} min per hole`,
  "Fewest strokes wins",
];
const poolSummary = (s: { racks: number; seconds: number }) => [
  s.racks === 3 ? "Best of three" : "One rack",
  `${s.seconds}s shot clock`,
  "Solo, head-to-head or teams",
];
const arcadeSummary = (s: { rounds: number; seconds: number; autoNext: boolean }) => [
  `${s.rounds} rounds`,
  `${s.seconds}s per round`,
  s.autoNext ? "Automatic next round" : "Host controls reveals",
];
const roundSummary = (s: { rounds: number; seconds: number }) => [
  `${s.rounds} rounds`,
  `${s.seconds}s to answer`,
];
const mafiaSummary = (s: { discussionSeconds: number; revealRoles: boolean }) => [
  "Secret roles",
  `${s.discussionSeconds}s discussions`,
  s.revealRoles ? "Roles revealed on elimination" : "Roles stay secret",
];
const doodleSummary = (s: { steps: number; drawSeconds: number }) => [
  s.steps ? `Up to ${s.steps} passes` : "A pass per player",
  `${s.drawSeconds}s to draw`,
  "Just for laughs",
];
const thinkSummary = (s: { rounds: number; target: number; seconds: number; sheep: boolean }) => [
  `${s.rounds} questions`,
  s.target ? `First to ${s.target}` : "Every question",
  `${s.seconds}s to answer`,
  s.sheep ? "🐑 Black sheep on" : "No black sheep",
];
const twoTruthsSummary = (s: { writeSeconds: number; voteSeconds: number }) => [
  `${s.writeSeconds / 60} min to write`,
  `${s.voteSeconds}s to guess`,
];
const swayNeedsAttention = (game: SwayView) =>
  Boolean(game.host && (game.host.reports > 0 || game.host.skipRequests > 0));

const arcadeScreens = {
  Tv: ArcadeTv,
  Phone: ArcadePhone,
  Settings: ArcadeSettings,
  summary: arcadeSummary,
} as GameScreens;

const roundScreens = {
  Tv: RoundTv,
  Phone: RoundPhone,
  Settings: RoundSettings,
  summary: roundSummary,
} as GameScreens;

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
    ].map((id) => [id, arcadeScreens]),
  ),
  bluff: roundScreens,
  trivia: roundScreens,
  closecall: roundScreens,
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
    startBlockReason: ((hub: HubView, s: SwaySettingsT) => {
      const hasDecks =
        s.mode === "crowd" ||
        (s.mode === "house" ? hub.houseCount > 0 || s.decks.length > 0 : s.decks.length > 0);
      return hasDecks ? null : "Pick at least one deck";
    }) as GameScreens["startBlockReason"],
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
