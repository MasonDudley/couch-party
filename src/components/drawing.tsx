"use client";
import { memo, useEffect, useImperativeHandle, useRef, useState, type RefObject } from "react";
import type { Stroke } from "@/games/doodle/module";
// Kept in the browser too; the server revalidates every drawing independently.
const COLORS = [
  "#20242f",
  "#ed476f",
  "#3f6fe0",
  "#21855b",
  "#f0a12b",
  "#ffffff",
];
// Drawings store points from 0–1 on each axis plus the canvas shape (width ÷
// height). The shorter side is always 400 units, so pen widths look the same on
// a sideways TV-shaped sketch (the original 600×400) and a tall phone one.
export const DEFAULT_ASPECT = 1.5;
const clampAspect = (a: number) => Math.min(2, Math.max(0.5, a));
function box(aspect: number) {
  return aspect >= 1
    ? { w: 400 * aspect, h: 400 }
    : { w: 400, h: 400 / aspect };
}
function path(stroke: Stroke, w: number, h: number) {
  return stroke.points
    .map(([x, y], i) => `${i ? "L" : "M"}${x * w},${y * h}`)
    .join(" ");
}
const StrokeItem = memo(function StrokeItem({
  stroke,
  w,
  h,
}: {
  stroke: Stroke;
  w: number;
  h: number;
}) {
  return stroke.points.length === 1 ? (
    <circle
      cx={stroke.points[0][0] * w}
      cy={stroke.points[0][1] * h}
      r={stroke.width / 2}
      fill={stroke.color}
    />
  ) : (
    <path
      d={path(stroke, w, h)}
      stroke={stroke.color}
      strokeWidth={stroke.width}
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  );
});

const Strokes = memo(function Strokes({
  strokes,
  aspect,
}: {
  strokes: Stroke[];
  aspect: number;
}) {
  const { w, h } = box(aspect);
  return (
    <>
      {strokes.map((s, i) => (
        <StrokeItem key={i} stroke={s} w={w} h={h} />
      ))}
    </>
  );
});

interface ActiveStrokeHandle {
  set: (stroke: Stroke | null) => void;
}

function ActiveStroke({
  w,
  h,
  handleRef,
}: {
  w: number;
  h: number;
  handleRef: RefObject<ActiveStrokeHandle | null>;
}) {
  const [stroke, setStroke] = useState<Stroke | null>(null);
  useImperativeHandle(handleRef, () => ({ set: setStroke }), []);
  return stroke ? <StrokeItem stroke={stroke} w={w} h={h} /> : null;
}
export function DrawingPicture({
  strokes,
  aspect = DEFAULT_ASPECT,
  maxHeight,
  className = "",
}: {
  strokes: Stroke[];
  aspect?: number;
  /** A CSS length; the picture keeps its shape and shrinks to fit under it. */
  maxHeight?: string;
  className?: string;
}) {
  const { w, h } = box(aspect);
  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      role="img"
      aria-label="A player's drawing"
      className={`mx-auto block rounded-xl bg-white ${className}`}
      style={{
        width: maxHeight ? `min(100%, calc(${maxHeight} * ${aspect}))` : "100%",
        aspectRatio: `${w} / ${h}`,
      }}
    >
      <Strokes strokes={strokes} aspect={aspect} />
    </svg>
  );
}
interface Draft {
  aspect: number | null;
  strokes: Stroke[];
}
function readDraft(key: string): Draft {
  try {
    const raw = JSON.parse(localStorage.getItem(key) ?? "null");
    // Older drafts were a bare stroke list drawn on the 3:2 canvas.
    if (Array.isArray(raw))
      return { aspect: raw.length ? DEFAULT_ASPECT : null, strokes: raw.slice(0, 80) };
    if (raw && Array.isArray(raw.strokes))
      return {
        aspect:
          typeof raw.aspect === "number" && raw.strokes.length
            ? clampAspect(raw.aspect)
            : null,
        strokes: raw.strokes.slice(0, 80),
      };
  } catch {}
  return { aspect: null, strokes: [] };
}
/**
 * A fullscreen whiteboard. It can be shrunk to reach the host controls, and it
 * passes on whatever is drawn when the timer is about to run out.
 */
export function DrawingPad({
  draftKey,
  prompt,
  seconds,
  paused,
  onSubmit,
}: {
  draftKey: string;
  prompt: string;
  seconds: number | null;
  paused: boolean;
  onSubmit: (strokes: Stroke[], aspect: number) => Promise<boolean>;
}) {
  const [initial] = useState(() => readDraft(draftKey));
  const [strokes, setStrokes] = useState<Stroke[]>(initial.strokes);
  // The canvas shape is locked once drawing starts so rotating the phone can't
  // stretch the sketch; an empty board follows the screen.
  const [aspect, setAspect] = useState<number | null>(initial.aspect);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [open, setOpen] = useState(true);
  const strokesRef = useRef(strokes);
  const activeStrokeRef = useRef<Stroke | null>(null);
  const activeLayerRef = useRef<ActiveStrokeHandle | null>(null);
  const [hasActive, setHasActive] = useState(false);
  const aspectRef = useRef(aspect);
  const pointer = useRef<number | null>(null);
  const area = useRef<HTMLDivElement>(null);
  const autoSent = useRef(false);
  const [color, setColor] = useState(COLORS[0]);
  const [width, setWidth] = useState(5);
  const [busy, setBusy] = useState(false);
  const update = (next: Stroke[]) => {
    strokesRef.current = next;
    setStrokes(next);
  };
  const clearActive = () => {
    pointer.current = null;
    activeStrokeRef.current = null;
    activeLayerRef.current?.set(null);
    setHasActive(false);
  };
  const commitActive = () => {
    const current = activeStrokeRef.current;
    if (!current) return;
    activeStrokeRef.current = null;
    activeLayerRef.current?.set(null);
    setHasActive(false);
    update([...strokesRef.current, current]);
  };
  const allStrokes = () =>
    activeStrokeRef.current
      ? [...strokesRef.current, activeStrokeRef.current]
      : strokesRef.current;
  const save = () => {
    try {
      localStorage.setItem(
        draftKey,
        JSON.stringify({ aspect: aspectRef.current, strokes: strokesRef.current }),
      );
    } catch {}
  };
  const shape = aspect ?? (size ? clampAspect(size.w / size.h) : DEFAULT_ASPECT);
  useEffect(() => {
    const el = area.current;
    if (!el || !open) return;
    const ro = new ResizeObserver(([e]) => {
      const { width, height } = e.contentRect;
      if (width > 0 && height > 0) setSize({ w: width, h: height });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [open]);
  // Keep the page behind the whiteboard from scrolling while drawing.
  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [open]);
  const submit = async () => {
    const currentStrokes = allStrokes();
    if (busy || !currentStrokes.length) return;
    pointer.current = null;
    commitActive();
    setBusy(true);
    try {
      const ok = await onSubmit(
        currentStrokes,
        aspectRef.current ?? shape,
      );
      if (ok)
        try {
          localStorage.removeItem(draftKey);
        } catch {}
    } finally {
      setBusy(false);
    }
  };
  // Time's nearly up: pass on whatever is on the board instead of losing it.
  // The server keeps the drawing phase open a few seconds past the clock for this.
  useEffect(() => {
    if (
      paused ||
      seconds === null ||
      seconds > 1 ||
      autoSent.current ||
      !allStrokes().length
    )
      return;
    autoSent.current = true;
    void submit();
  });
  const point = (e: React.PointerEvent<SVGSVGElement>): [number, number] => {
    const r = e.currentTarget.getBoundingClientRect();
    return [
      Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)),
      Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)),
    ];
  };
  const finish = (e: React.PointerEvent<SVGSVGElement>) => {
    if (pointer.current !== e.pointerId) return;
    pointer.current = null;
    commitActive();
    save();
  };
  const hasStrokes = strokes.length > 0 || hasActive;
  const fit = size
    ? size.w / size.h > shape
      ? { width: size.h * shape, height: size.h }
      : { width: size.w, height: size.w / shape }
    : { width: 0, height: 0 };
  const { w: vw, h: vh } = box(shape);
  const urgent = seconds !== null && seconds <= 10 && !paused;
  if (!open)
    return (
      <div className="flex flex-col gap-3">
        <DrawingPicture strokes={strokes} aspect={shape} maxHeight="30svh" />
        <button className="btn btn-primary" onClick={() => setOpen(true)}>
          ✏️ Back to the whiteboard
        </button>
        <p className="text-center text-xs text-muted">
          Whatever is on the board is passed on automatically when time runs out.
        </p>
      </div>
    );
  return (
    <div
      className="whiteboard fixed inset-0 z-[55] flex flex-col bg-bg"
      role="dialog"
      aria-modal="true"
      aria-label="Whiteboard"
    >
      <div className="flex items-center gap-2 pt-[calc(0.5rem+env(safe-area-inset-top))] pb-1 pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))]">
        <p className="min-w-0 flex-1 text-base leading-tight font-bold break-words">
          <span className="text-muted">Draw: </span>
          {prompt}
        </p>
        {seconds !== null && (
          <span
            className={`chip shrink-0 whitespace-nowrap tabular-nums ${urgent ? "text-accent" : ""}`}
            aria-label={`${seconds} seconds left`}
          >
            {paused ? "⏸ " : "⏱ "}
            {seconds}s
          </span>
        )}
        <button
          type="button"
          className="chip shrink-0 whitespace-nowrap px-3 text-sm"
          title="Minimize whiteboard to access room controls"
          aria-label="Minimize whiteboard to access room controls"
          onClick={() => {
            pointer.current = null;
            commitActive();
            save();
            setOpen(false);
          }}
        >
          <span aria-hidden="true">▾</span> Minimize
        </button>
      </div>
      <div
        ref={area}
        className="flex min-h-0 flex-1 items-center justify-center px-2"
      >
        {size && (
          <svg
            viewBox={`0 0 ${vw} ${vh}`}
            role="img"
            aria-label="Draw here with your finger"
            className="touch-none rounded-xl bg-white shadow-lg"
            style={{ ...fit, touchAction: "none" }}
            onPointerDown={(e) => {
              if (
                busy ||
                pointer.current !== null ||
                strokesRef.current.length >= 80
              )
                return;
              e.preventDefault();
              e.currentTarget.setPointerCapture(e.pointerId);
              pointer.current = e.pointerId;
              if (aspectRef.current === null) {
                aspectRef.current = shape;
                setAspect(shape);
              }
              const next: Stroke = {
                color,
                width: color === "#ffffff" ? 20 : width,
                points: [point(e)],
              };
              activeStrokeRef.current = next;
              activeLayerRef.current?.set(next);
              setHasActive(true);
            }}
            onPointerMove={(e) => {
              if (pointer.current !== e.pointerId) return;
              const current = activeStrokeRef.current;
              if (!current || current.points.length >= 200) return;
              const p = point(e),
                last = current.points[current.points.length - 1];
              if (Math.hypot(p[0] - last[0], p[1] - last[1]) < 0.005) return;
              const next: Stroke = { ...current, points: [...current.points, p] };
              activeStrokeRef.current = next;
              activeLayerRef.current?.set(next);
            }}
            onPointerUp={finish}
            onPointerCancel={finish}
            onLostPointerCapture={finish}
          >
            <Strokes strokes={strokes} aspect={shape} />
            <ActiveStroke w={vw} h={vh} handleRef={activeLayerRef} />
          </svg>
        )}
      </div>
      <div className="flex flex-col gap-2 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))]">
        <div
          className="flex flex-wrap items-center justify-center gap-2"
          aria-label="Drawing tools"
        >
          {COLORS.map((c) => {
            const eraser = c === "#ffffff";
            return (
              <button
                key={c}
                disabled={busy}
                aria-label={eraser ? "Eraser" : `Ink ${c}`}
                aria-pressed={color === c}
                className={`flex h-10 w-10 items-center justify-center rounded-full border-4 ${
                  color === c
                    ? "border-side-a"
                    : eraser
                      ? "border-line"
                      : "border-transparent"
                } ${eraser ? "text-base font-bold text-[#20242f]" : ""}`}
                style={{ background: c }}
                onClick={() => setColor(c)}
              >
                {eraser ? "⌫" : ""}
              </button>
            );
          })}
          <button
            className="chip"
            disabled={busy}
            onClick={() => setWidth((w) => (w === 5 ? 12 : 5))}
          >
            {width === 5 ? "Fine tip" : "Bold tip"}
          </button>
        </div>
        <div className="grid grid-cols-[1fr_1fr_2fr] gap-2">
          <button
            className="btn btn-ghost whitespace-nowrap px-2"
            disabled={busy || !hasStrokes}
            onClick={() => {
              if (activeStrokeRef.current) {
                clearActive();
              } else {
                update(strokesRef.current.slice(0, -1));
              }
              save();
            }}
          >
            ↶ Undo
          </button>
          <button
            className="btn btn-ghost whitespace-nowrap px-2"
            disabled={busy || !hasStrokes}
            onClick={() => {
              clearActive();
              update([]);
              aspectRef.current = null;
              setAspect(null);
              save();
            }}
          >
            Clear
          </button>
          <button
            className="btn btn-primary whitespace-nowrap px-2"
            disabled={busy || !hasStrokes}
            onClick={() => void submit()}
          >
            {busy ? "Passing it on…" : "Pass it on →"}
          </button>
        </div>
        <p className="text-center text-xs text-muted">
          No words or letters! Saved on this phone as you draw, and passed on
          automatically when time runs out.
        </p>
      </div>
    </div>
  );
}
