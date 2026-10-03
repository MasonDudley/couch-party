"use client";
import { useRef, useState } from "react";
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
function path(stroke: Stroke) {
  return stroke.points
    .map(([x, y], i) => `${i ? "L" : "M"}${x * 600},${y * 400}`)
    .join(" ");
}
function Strokes({ strokes }: { strokes: Stroke[] }) {
  return (
    <>
      {strokes.map((s, i) =>
        s.points.length === 1 ? (
          <circle
            key={i}
            cx={s.points[0][0] * 600}
            cy={s.points[0][1] * 400}
            r={s.width / 2}
            fill={s.color}
          />
        ) : (
          <path
            key={i}
            d={path(s)}
            stroke={s.color}
            strokeWidth={s.width}
            fill="none"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ),
      )}
    </>
  );
}
export function DrawingPicture({
  strokes,
  className = "",
}: {
  strokes: Stroke[];
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 600 400"
      role="img"
      aria-label="A player's drawing"
      className={`w-full rounded-xl bg-white ${className}`}
    >
      <Strokes strokes={strokes} />
    </svg>
  );
}
export function DrawingPad({
  draftKey,
  onSubmit,
}: {
  draftKey: string;
  onSubmit: (strokes: Stroke[]) => Promise<boolean>;
}) {
  const [strokes, setStrokes] = useState<Stroke[]>(() => {
    try {
      const raw = JSON.parse(localStorage.getItem(draftKey) ?? "[]");
      return Array.isArray(raw) ? raw.slice(0, 80) : [];
    } catch {
      return [];
    }
  });
  const strokesRef = useRef(strokes);
  const pointer = useRef<number | null>(null);
  const [color, setColor] = useState(COLORS[0]);
  const [width, setWidth] = useState(5);
  const [busy, setBusy] = useState(false);
  const update = (next: Stroke[]) => {
    strokesRef.current = next;
    setStrokes(next);
  };
  const save = () => {
    try {
      localStorage.setItem(draftKey, JSON.stringify(strokesRef.current));
    } catch {}
  };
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
    save();
  };
  return (
    <div className="flex flex-col gap-3">
      <div
        className="flex flex-wrap items-center gap-2"
        aria-label="Drawing tools"
      >
        {COLORS.map((c) => (
          <button
            key={c}
            disabled={busy}
            aria-label={c === "#ffffff" ? "Eraser" : `Ink ${c}`}
            aria-pressed={color === c}
            className={`h-11 w-11 rounded-full border-4 ${color === c ? "border-side-a" : "border-transparent"}`}
            style={{ background: c }}
            onClick={() => setColor(c)}
          >
            {c === "#ffffff" ? "⌫" : ""}
          </button>
        ))}
        <button
          className="chip"
          disabled={busy}
          onClick={() => setWidth((w) => (w === 5 ? 12 : 5))}
        >
          {width === 5 ? "Fine tip" : "Bold tip"}
        </button>
      </div>
      <svg
        viewBox="0 0 600 400"
        role="img"
        aria-label="Draw here with your finger"
        className="aspect-[3/2] w-full touch-none rounded-xl bg-white shadow-lg"
        style={{ touchAction: "none" }}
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
          update([
            ...strokesRef.current,
            {
              color,
              width: color === "#ffffff" ? 20 : width,
              points: [point(e)],
            },
          ]);
        }}
        onPointerMove={(e) => {
          if (pointer.current !== e.pointerId) return;
          const all = strokesRef.current;
          const current = all[all.length - 1];
          if (current.points.length >= 200) return;
          const p = point(e),
            last = current.points[current.points.length - 1];
          if (Math.hypot(p[0] - last[0], p[1] - last[1]) < 0.003) return;
          update([
            ...all.slice(0, -1),
            { ...current, points: [...current.points, p] },
          ]);
        }}
        onPointerUp={finish}
        onPointerCancel={finish}
        onLostPointerCapture={finish}
      >
        <Strokes strokes={strokes} />
      </svg>
      <p className="text-xs text-muted">
        Finger drawings welcome. No words or letters! Your sketch is saved on
        this phone while you draw.
      </p>
      <div className="grid grid-cols-2 gap-2">
        <button
          className="btn btn-ghost"
          disabled={busy || !strokes.length}
          onClick={() => {
            update(strokesRef.current.slice(0, -1));
            save();
          }}
        >
          ↶ Undo
        </button>
        <button
          className="btn btn-ghost"
          disabled={busy || !strokes.length}
          onClick={() => {
            update([]);
            save();
          }}
        >
          Clear
        </button>
      </div>
      <button
        className="btn btn-primary"
        disabled={busy || !strokes.length}
        onClick={async () => {
          setBusy(true);
          try {
            const ok = await onSubmit(strokesRef.current);
            if (ok)
              try {
                localStorage.removeItem(draftKey);
              } catch {}
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? "Passing it on…" : "Pass my drawing →"}
      </button>
    </div>
  );
}
