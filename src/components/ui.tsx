"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { DECKS } from "@/content";
import type { PublicCard, PublicPlayer } from "@/lib/game/view";
import type { Side } from "@/lib/game/types";

export const AVATARS = ["🦊", "🐸", "🦉", "🐙", "🦄", "🐼", "🐯", "🦖", "🐝", "🦩", "🐢", "👾", "🤖", "🌵", "🍕", "🚀"];
export const COLORS = ["#ffb020", "#ff5fa2", "#6e8bff", "#3ee0a1", "#b57bff", "#ff7a45", "#4fd1ff", "#f5e663"];

export function deckInfo(id: string) {
  if (id === "custom") return { name: "Room-made card", accent: "#ff5fa2" };
  if (id === "house") return { name: "House deck", accent: "#3ee0a1" };
  const d = DECKS.find((x) => x.id === id);
  return d ? { name: d.name, accent: d.accent } : { name: "House deck", accent: "#3ee0a1" };
}

export function sideLabels(card: Pick<PublicCard, "format" | "sideA" | "sideB">): Record<Side, string> {
  return card.format === "versus"
    ? { A: card.sideA ?? "Side A", B: card.sideB ?? "Side B" }
    : { A: "Agree", B: "Disagree" };
}

/** Shape + color, so sides never rely on color alone. */
export function SideMark({ side, className = "" }: { side: Side; className?: string }) {
  return side === "A" ? (
    <span aria-hidden className={`inline-block text-side-a ${className}`}>▲</span>
  ) : (
    <span aria-hidden className={`inline-block text-side-b ${className}`}>●</span>
  );
}

export function HeatBadge({ heat }: { heat: 1 | 2 | 3 }) {
  const label = ["", "Light", "Lively", "Intense"][heat];
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-black/30 px-3 py-1 text-sm font-semibold text-muted">
      {"🔥".repeat(heat)} <span>{label}</span>
    </span>
  );
}

export function CardFace({ card, size = "tv" }: { card: PublicCard; size?: "tv" | "phone" }) {
  const deck = deckInfo(card.source === "custom" ? "custom" : card.source === "house" ? "house" : card.deck);
  const tv = size === "tv";
  return (
    <div
      className={`panel relative overflow-hidden ${tv ? "p-[min(3.5vw,5vh)]" : "p-5"}`}
      style={{ borderColor: deck.accent, boxShadow: tv ? `0 30px 80px -30px ${deck.accent}88` : undefined }}
    >
      <div className={`flex flex-wrap items-center gap-3 ${tv ? "mb-[min(2.5vw,3.5vh)]" : "mb-3"}`}>
        <span
          className={`rounded-full px-3 py-1 font-bold uppercase tracking-wider ${tv ? "text-base" : "text-xs"}`}
          style={{ background: `${deck.accent}33`, color: deck.accent }}
        >
          {deck.name}
        </span>
        {tv && <HeatBadge heat={card.heat} />}
        {card.author && <span className="text-muted">Written by {card.author}</span>}
      </div>
      {card.format === "position" ? (
        <p className={`font-display font-extrabold leading-tight ${tv ? "text-[min(4.4vw,7vh)]" : "text-2xl"}`}>
          {card.text}
        </p>
      ) : (
        <div className={`grid grid-cols-[1fr_auto_1fr] items-center ${tv ? "gap-8" : "gap-3"}`}>
          <p className={`font-display font-extrabold leading-tight text-side-a ${tv ? "text-[min(3.8vw,6.5vh)]" : "text-xl"}`}>
            <SideMark side="A" className={tv ? "mr-3 text-4xl" : "mr-1 text-base"} />
            {card.sideA}
          </p>
          <span className={`font-display font-extrabold text-muted ${tv ? "text-4xl" : "text-lg"}`}>vs</span>
          <p className={`text-right font-display font-extrabold leading-tight text-side-b ${tv ? "text-[min(3.8vw,6.5vh)]" : "text-xl"}`}>
            {card.sideB}
            <SideMark side="B" className={tv ? "ml-3 text-4xl" : "ml-1 text-base"} />
          </p>
        </div>
      )}
      {card.context && (
        <p className={`text-muted ${tv ? "mt-[min(2.5vw,3.5vh)] text-[min(2.2vw,3.6vh)]" : "mt-3 text-base"}`}>{card.context}</p>
      )}
    </div>
  );
}

export function SplitBar({
  a,
  b,
  labels,
  big = false,
}: {
  a: number;
  b: number;
  labels: Record<Side, string>;
  big?: boolean;
}) {
  const total = a + b;
  const pa = total ? Math.round((a / total) * 100) : 50;
  return (
    <div className="w-full" role="img" aria-label={`${labels.A}: ${a}. ${labels.B}: ${b}.`}>
      <div className={`flex justify-between font-bold ${big ? "mb-3 text-3xl" : "mb-1 text-base"}`}>
        <span className="text-side-a">
          <SideMark side="A" /> {labels.A} · {a}
        </span>
        <span className="text-side-b">
          {b} · {labels.B} <SideMark side="B" />
        </span>
      </div>
      <div className={`flex w-full overflow-hidden rounded-full bg-black/40 ${big ? "h-10" : "h-4"}`}>
        <div
          className="h-full bg-side-a transition-[width] duration-700 ease-out"
          style={{
            width: `${total ? pa : 50}%`,
            backgroundImage: "repeating-linear-gradient(45deg, transparent 0 10px, rgba(0,0,0,0.12) 10px 20px)",
          }}
        />
        <div className="h-full flex-1 bg-side-b transition-[width] duration-700 ease-out" />
      </div>
    </div>
  );
}

export function TimerRing({
  seconds,
  total,
  paused,
  size = 220,
}: {
  seconds: number;
  total: number;
  paused?: boolean;
  size?: number;
}) {
  const r = size / 2 - 12;
  const c = 2 * Math.PI * r;
  const frac = total > 0 ? Math.min(1, seconds / total) : 0;
  const urgent = !paused && seconds <= 10;
  const color = paused ? "var(--muted)" : urgent ? "var(--accent)" : "var(--good)";
  const label = paused ? "Paused" : `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  return (
    <div
      className={`relative ${urgent && seconds <= 5 ? "anim-urgent" : ""}`}
      style={{ width: size, height: size }}
      role="timer"
      aria-label={paused ? "Timer paused" : `${seconds} seconds left`}
    >
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} stroke="rgba(255,255,255,0.1)" strokeWidth={14} fill="none" />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          stroke={color}
          strokeWidth={14}
          fill="none"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - frac)}
          style={{ transition: "stroke-dashoffset 300ms linear, stroke 300ms" }}
        />
      </svg>
      <div className="absolute inset-0 flex items-center justify-center">
        <span className="font-display font-extrabold tabular-nums" style={{ fontSize: size / (paused ? 6 : 4.2), color }}>
          {label}
        </span>
      </div>
    </div>
  );
}

export function Avatar({
  player,
  size = 56,
  dim = false,
  badge,
}: {
  player: Pick<PublicPlayer, "avatar" | "color" | "name">;
  size?: number;
  dim?: boolean;
  badge?: React.ReactNode;
}) {
  return (
    <div className="relative inline-flex shrink-0" style={{ width: size, height: size, opacity: dim ? 0.4 : 1 }}>
      <div
        className="flex h-full w-full items-center justify-center rounded-full"
        style={{ background: `${player.color}33`, border: `3px solid ${player.color}`, fontSize: size * 0.5 }}
        aria-hidden
      >
        {player.avatar}
      </div>
      {badge && <div className="absolute -right-1 -bottom-1">{badge}</div>}
    </div>
  );
}

export function QR({ value, size = 280 }: { value: string; size?: number }) {
  const [svg, setSvg] = useState<string>("");
  useEffect(() => {
    QRCode.toString(value, { type: "svg", margin: 1, color: { dark: "#0e0b1f", light: "#ffffff" } }).then(setSvg);
  }, [value]);
  return (
    <div
      className="overflow-hidden rounded-2xl bg-white p-3"
      style={{ width: size, height: size }}
      role="img"
      aria-label={`QR code to join at ${value}`}
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}

export function Confetti({ count = 60 }: { count?: number }) {
  const [pieces] = useState(() =>
    Array.from({ length: count }, (_, i) => ({
      left: Math.random() * 100,
      delay: Math.random() * 0.8,
      dur: 2.2 + Math.random() * 1.8,
      color: COLORS[i % COLORS.length],
      size: 8 + Math.random() * 10,
    })),
  );
  return (
    <div className="confetti pointer-events-none fixed inset-0 z-50 overflow-hidden" aria-hidden>
      {pieces.map((p, i) => (
        <span
          key={i}
          className="absolute top-0 block rounded-sm"
          style={{
            left: `${p.left}%`,
            width: p.size,
            height: p.size * 0.5,
            background: p.color,
            animation: `confetti-fall ${p.dur}s ${p.delay}s ease-in forwards`,
          }}
        />
      ))}
    </div>
  );
}

export function Logo({ className = "" }: { className?: string }) {
  return (
    <span className={`font-display font-extrabold tracking-tight ${className}`}>
      <span className="text-side-a">S</span>
      <span>w</span>
      <span className="text-accent">a</span>
      <span className="text-side-b">y</span>
    </span>
  );
}
