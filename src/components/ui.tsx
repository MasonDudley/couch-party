"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { DECKS } from "@/content/meta";
import type { PublicCard } from "@/games/sway/view";
import type { Side } from "@/games/sway/types";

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

export function prefersReducedMotion() {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Counts from the previous value (or `from`) to `value`. Writes to the DOM directly. */
export function AnimatedNumber({ value, from, duration = 700, delay = 0 }: { value: number; from?: number; duration?: number; delay?: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const prev = useRef(from ?? value);
  // React renders only the first value; later changes are written by the effect,
  // so React never fights the animation over the text node.
  const [initial] = useState(from ?? value);
  useEffect(() => {
    const start = prev.current;
    prev.current = value;
    const el = ref.current;
    if (!el) return;
    if (start === value || prefersReducedMotion()) {
      el.textContent = String(value);
      return;
    }
    let raf = 0;
    let t0 = 0;
    const tick = (now: number) => {
      t0 ||= now;
      const k = Math.min(1, Math.max(0, (now - t0 - delay) / duration));
      const eased = 1 - Math.pow(1 - k, 3);
      el.textContent = String(Math.round(start + (value - start) * eased));
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, duration, delay]);
  return (
    <span ref={ref} className="tabular-nums">
      {initial}
    </span>
  );
}

/**
 * FLIP list animation: children marked with data-flip="id" glide to their new
 * positions when the list reorders.
 */
export function useFlip<T extends HTMLElement>() {
  const container = useRef<T>(null);
  const positions = useRef(new Map<string, number>());
  useLayoutEffect(() => {
    const el = container.current;
    if (!el) return;
    el.querySelectorAll<HTMLElement>("[data-flip]").forEach((item) => {
      const id = item.dataset.flip!;
      const top = item.getBoundingClientRect().top;
      const before = positions.current.get(id);
      if (before !== undefined && Math.abs(before - top) > 1 && !prefersReducedMotion()) {
        item.animate([{ transform: `translateY(${before - top}px)` }, { transform: "none" }], {
          duration: 650,
          easing: "cubic-bezier(0.2, 0.8, 0.2, 1)",
        });
      }
      positions.current.set(id, top);
    });
  });
  return container;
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

export function CardFace({
  card,
  size = "tv",
  animate = false,
  delay = 0,
  className = "",
}: {
  card: PublicCard;
  size?: "tv" | "phone";
  /** Play the deal-in animation (use with a `key` so it replays per card). */
  animate?: boolean;
  delay?: number;
  className?: string;
}) {
  const deck = deckInfo(card.source === "custom" ? "custom" : card.source === "house" ? "house" : card.deck);
  const tv = size === "tv";
  const d = (ms: number) => (animate ? { animationDelay: `${delay + ms}ms` } : undefined);
  return (
    <div
      className={`panel relative overflow-hidden ${tv ? "p-[min(calc(3.5*var(--tv-vw)),calc(5*var(--tv-vh)))]" : "p-5"} ${animate ? "anim-card shine" : ""} ${className}`}
      style={{ borderColor: deck.accent, boxShadow: tv ? `0 30px 80px -30px ${deck.accent}88` : undefined, ...d(0) }}
    >
      <div className={`flex flex-wrap items-center gap-3 ${tv ? "mb-[min(calc(2.5*var(--tv-vw)),calc(3.5*var(--tv-vh)))]" : "mb-3"}`}>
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
        <p className={`font-display font-extrabold leading-tight ${tv ? "text-[length:min(calc(4.4*var(--tv-vw)),calc(7*var(--tv-vh)))]" : "text-2xl"}`}>
          {card.text}
        </p>
      ) : (
        <div className={`grid grid-cols-[1fr_auto_1fr] items-center ${tv ? "gap-8" : "gap-3"}`}>
          <p
            className={`font-display font-extrabold leading-tight text-side-a ${tv ? "text-[length:min(calc(3.8*var(--tv-vw)),calc(6.5*var(--tv-vh)))]" : "text-xl"} ${animate ? "anim-from-left" : ""}`}
            style={d(250)}
          >
            <SideMark side="A" className={tv ? "mr-3 text-4xl" : "mr-1 text-base"} />
            {card.sideA}
          </p>
          <span className={`font-display font-extrabold text-muted ${tv ? "text-4xl" : "text-lg"} ${animate ? "anim-vs" : ""}`} style={d(550)}>
            vs
          </span>
          <p
            className={`text-right font-display font-extrabold leading-tight text-side-b ${tv ? "text-[length:min(calc(3.8*var(--tv-vw)),calc(6.5*var(--tv-vh)))]" : "text-xl"} ${animate ? "anim-from-right" : ""}`}
            style={d(250)}
          >
            <SideMark side="B" className={tv ? "mr-3 text-4xl" : "mr-1 text-base"} />
            {card.sideB}
          </p>
        </div>
      )}
      {card.context && (
        <p className={`text-muted ${tv ? "mt-[min(calc(2.5*var(--tv-vw)),calc(3.5*var(--tv-vh)))] text-[length:min(calc(2.2*var(--tv-vw)),calc(3.6*var(--tv-vh)))]" : "mt-3 text-base"}`}>{card.context}</p>
      )}
    </div>
  );
}

export function SplitBar({
  a,
  b,
  labels,
  big = false,
  from,
  delay = 150,
}: {
  a: number;
  b: number;
  labels: Record<Side, string>;
  big?: boolean;
  /** Starting values to animate from on mount (defaults to an empty, even bar). */
  from?: { a: number; b: number };
  delay?: number;
}) {
  const start = from ?? { a: 0, b: 0 };
  const [shown, setShown] = useState(start);
  useEffect(() => {
    const t = setTimeout(() => setShown({ a, b }), delay);
    return () => clearTimeout(t);
  }, [a, b, delay]);
  const total = shown.a + shown.b;
  const pa = total ? (shown.a / total) * 100 : 50;
  return (
    <div className="w-full" role="img" aria-label={`${labels.A}: ${a}. ${labels.B}: ${b}.`}>
      <div className={`flex justify-between gap-4 font-bold ${big ? "mb-3 text-3xl" : "mb-1 text-base"}`}>
        <span className="truncate text-side-a">
          <SideMark side="A" /> {labels.A} · <AnimatedNumber value={a} from={start.a} delay={delay} />
        </span>
        <span className="truncate text-right text-side-b">
          <AnimatedNumber value={b} from={start.b} delay={delay} /> · {labels.B} <SideMark side="B" />
        </span>
      </div>
      <div className={`relative flex w-full overflow-hidden rounded-full bg-black/40 ${big ? "h-10" : "h-4"}`}>
        <div
          className="h-full bg-side-a transition-[width] duration-[900ms] ease-[cubic-bezier(0.2,0.9,0.25,1.05)]"
          style={{
            width: `${pa}%`,
            backgroundImage: "repeating-linear-gradient(45deg, transparent 0 10px, rgba(0,0,0,0.12) 10px 20px)",
          }}
        />
        <div className="h-full flex-1 bg-side-b" />
        <div className="absolute inset-y-0 w-1 bg-bg/80 transition-[left] duration-[900ms]" style={{ left: `calc(${pa}% - 2px)` }} />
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
      <svg width={size} height={size} style={{ transform: "rotate(-90deg)" }}>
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
  className = "",
  style,
}: {
  player: { avatar: string; color: string; name: string };
  size?: number;
  dim?: boolean;
  badge?: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
}) {
  return (
    <div
      className={`relative inline-flex shrink-0 transition-opacity duration-500 ${className}`}
      style={{ width: size, height: size, opacity: dim ? 0.4 : 1, ...style }}
    >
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
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let alive = true;
    void import("qrcode")
      .then(({ default: QRCode }) =>
        QRCode.toString(value, { type: "svg", margin: 1, color: { dark: "#0e0b1f", light: "#ffffff" } }),
      )
      .then((out) => {
        if (!alive) return;
        setFailed(false);
        setSvg(out);
      })
      .catch(() => {
        if (!alive) return;
        setSvg("");
        setFailed(true);
      });
    return () => {
      alive = false;
    };
  }, [value, attempt]);

  if (failed) {
    return (
      <div
        role="status"
        className="flex flex-col items-center justify-center gap-1.5 overflow-hidden rounded-2xl border border-line bg-panel p-3 text-center text-ink"
        style={{ width: size, height: size }}
      >
        <span className="text-[11px] font-semibold uppercase tracking-wider text-muted">
          QR unavailable · join at
        </span>
        <span className="max-w-full break-all font-mono text-xs font-bold text-ink">
          {value.replace(/^https?:\/\//, "")}
        </span>
        <button
          type="button"
          className="btn btn-ghost min-h-9 px-3 py-1 text-xs"
          onClick={() => {
            setFailed(false);
            setAttempt((n) => n + 1);
          }}
        >
          Retry QR
        </button>
      </div>
    );
  }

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

const LOGO_COLORS = ["text-side-a", "", "text-accent", "text-side-b"];

/** Wordmark with each letter in the brand colors. Defaults to the hub name. */
export function Logo({ className = "", animate = false, text = "Couch Party" }: { className?: string; animate?: boolean; text?: string }) {
  let i = 0;
  let k = 0;
  // Letters are inline-blocks (for the stamp animation), so keep each word in a
  // nowrap group: a narrow screen may break between words, never inside one.
  const words = text.split(" ");
  return (
    <span className={`font-display font-extrabold tracking-tight ${className}`} aria-label={text}>
      {words.map((word, w) => (
        <span key={w}>
          {w > 0 && " "}
          <span className="whitespace-nowrap">
            {[...word].map((ch) => {
              const color = LOGO_COLORS[i++ % LOGO_COLORS.length];
              const delay = k++ * 70;
              return (
                <span
                  key={delay}
                  aria-hidden
                  className={`inline-block ${color} ${animate ? "anim-stamp" : ""}`}
                  style={animate ? { animationDelay: `${delay}ms` } : undefined}
                >
                  {ch}
                </span>
              );
            })}
          </span>
        </span>
      ))}
    </span>
  );
}
