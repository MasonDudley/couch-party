"use client";
import { memo, useEffect, useRef, useState, useId, useSyncExternalStore } from "react";
import type { HubView } from "@/lib/hub/view";
import type { SendFn } from "@/games/screens";
import { Choice, HostBar, SecondsLeft, Status, tv } from "@/components/game";
import { sfx } from "@/lib/client/sound";
import { Confetti } from "@/components/ui";
import {
  POCKETS,
  bumperAt,
  sampleShot,
  validCue,
  type Ball,
  type Point,
  type Course,
  type Shot,
} from "./physics";
import type { GolfView, GolfSettings } from "./golf";
import type { PoolView, PoolSettings } from "./pool";
const GOLF_BALL_R = 12;
const BALL_COLORS = [
  "#fff7e8",
  "#f8ce39",
  "#387cdb",
  "#e95c53",
  "#965ad9",
  "#ef9e43",
  "#309679",
  "#973f4a",
  "#171b24",
  "#f8ce39",
  "#387cdb",
  "#e95c53",
  "#965ad9",
  "#ef9e43",
  "#309679",
  "#973f4a",
];
/**
 * Server time for the board, ticking at ~30 fps only until `until` (server ms):
 * once nothing moves the board is a still picture and stops re-rendering.
 */
function useClock(now: number, paused: boolean, until: number) {
  const idle = paused || now > until;
  const [tick, setTick] = useState<{ base: number; time: number }>({ base: now, time: now });
  useEffect(() => {
    if (idle) return;
    const at = performance.now();
    let t: ReturnType<typeof setInterval> | undefined;
    const update = () => {
      const next = now + performance.now() - at;
      setTick({ base: now, time: next });
      if (next > until && t !== undefined) {
        clearInterval(t);
        t = undefined;
      }
    };
    t = setInterval(update, 33);
    return () => clearInterval(t);
  }, [now, idle, until]);
  if (idle) return now;
  return tick.base === now ? tick.time : now;
}
// Golf balls only animate while a shot is rolling (plus the 1s sound window);
// moving bumpers animate in their own isolated SVG group so stationary holes
// and stationary balls never re-render GolfPhone/GolfTv at 30Hz.
export function golfUntil(g: GolfView): number {
  if (g.phase !== "play") return 0;
  let until = 0;
  for (const p of Object.values(g.players)) {
    if (p.until > until) until = p.until;
    if (p.shot?.frames.length) {
      const end = p.shot.at + p.shot.duration * 1000 + 1000;
      if (end > until) until = end;
    }
  }
  return until;
}
const poolUntil = (g: PoolView) => (g.shot ? g.shot.at + g.shot.duration * 1000 + 1000 : 0);

const LANDSCAPE_PHONE_QUERY = "(orientation: landscape) and (max-height: 540px)";
function subscribeLandscapePhone(onChange: () => void) {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return () => {};
  const mql = window.matchMedia(LANDSCAPE_PHONE_QUERY);
  if (typeof mql.addEventListener === "function") {
    mql.addEventListener("change", onChange);
    return () => mql.removeEventListener("change", onChange);
  }
  mql.addListener?.(onChange);
  return () => mql.removeListener?.(onChange);
}
function getLandscapePhoneSnapshot() {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia(LANDSCAPE_PHONE_QUERY).matches;
}
function useLandscapePhone() {
  return useSyncExternalStore(subscribeLandscapePhone, getLandscapePhoneSnapshot, () => false);
}
/** The shot's outcome waits until the replay shows it. */
const poolMessage = (g: PoolView, time: number) =>
  g.shot && time < g.shot.at + g.shot.duration * 1000 ? "Rolling…" : g.message;
// Only screens that explicitly opt into audio emit sports effects; pauses stop the event clock.
function useSportsAudio(shots: (Shot | null)[], time: number, pool: boolean, enabled: boolean) {
  const heard = useRef(new Set<string>());
  useEffect(() => {
    if (!enabled) return;
    const play = (key: string, effect: () => void) => {
      if (heard.current.has(key)) return;
      heard.current.add(key);
      effect();
    };
    for (const shot of shots) {
      if (!shot?.frames.length || time < shot.at || time > shot.at + shot.duration * 1000 + 1000) continue;
      play(`${shot.id}:start`, pool ? sfx.clack : sfx.putt);
      const frame = sampleShot(shot, (time - shot.at) / 1000);
      for (const ball of frame) {
        const initiallySunk = shot.frames[0]?.balls.find(b => b.id === ball.id)?.sunk;
        if (ball.sunk && !initiallySunk) play(`${shot.id}:pocket:${ball.id}`, shot.water ? sfx.splash : sfx.pocket);
      }
    }
    if (heard.current.size > 500) heard.current = new Set([...heard.current].slice(-200));
  }, [shots, time, pool, enabled]);
}
const animated = (balls: Ball[], shot: Shot | null, time: number) =>
  shot?.frames.length && time < shot.at + shot.duration * 1000
    ? sampleShot(shot, Math.max(0, (time - shot.at) / 1000))
    : balls;
function Ready({ seconds, name }: { seconds: number | null; name: string }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-5 py-10 text-center">
      <p className="game-kicker">Everyone starts together</p>
      <strong className="font-display text-8xl text-accent">
        {Math.max(1, seconds ?? 1)}
      </strong>
      <h1 className="game-title">{name}</h1>
      <p className="text-muted">Get ready on your phone.</p>
    </div>
  );
}
// GamePigeon-style pull-back: a rubber band behind the ball and a dotted aim
// line ahead of it whose length and colour track the power.
function SlingshotGuide({
  ball,
  pull,
  r,
}: {
  ball: Point;
  pull: { angle: number; power: number };
  r: number;
}) {
  const dx = Math.cos(pull.angle),
    dy = Math.sin(pull.angle),
    t = pull.power / 100,
    color = `hsl(${Math.round(120 - 120 * t)} 90% 60%)`,
    ahead = 70 + 330 * t,
    back = 24 + 150 * t;
  return (
    <g pointerEvents="none">
      <line
        x1={ball.x}
        y1={ball.y}
        x2={ball.x - dx * back}
        y2={ball.y - dy * back}
        stroke="#ffffff"
        strokeOpacity=".35"
        strokeWidth={10 - 5 * t}
        strokeLinecap="round"
      />
      <circle
        cx={ball.x - dx * back}
        cy={ball.y - dy * back}
        r="9"
        fill="#ffffff"
        fillOpacity=".45"
      />
      <line
        x1={ball.x + dx * (r + 6)}
        y1={ball.y + dy * (r + 6)}
        x2={ball.x + dx * ahead}
        y2={ball.y + dy * ahead}
        stroke={color}
        strokeWidth="6"
        strokeDasharray="2 14"
        strokeLinecap="round"
      />
      <path
        d="M 0 -13 L 20 0 L 0 13 Z"
        fill={color}
        transform={`translate(${ball.x + dx * ahead},${ball.y + dy * ahead}) rotate(${(pull.angle * 180) / Math.PI})`}
      />
      <circle
        cx={ball.x}
        cy={ball.y}
        r={r + 8 + 14 * t}
        fill="none"
        stroke={color}
        strokeWidth="3"
        opacity=".8"
      />
    </g>
  );
}
const CourseTerrain = memo(function CourseTerrain({
  course,
  railId,
}: {
  course: Course;
  railId: string;
}) {
  return (
    <>
      {course.outside?.map((a, i) => (
        <rect
          key={`o${i}`}
          x={a.x - 4}
          y={a.y - 4}
          width={a.w + 8}
          height={a.h + 8}
          rx="18"
          fill={`url(#${railId})`}
          stroke="#57ac78"
          strokeWidth="8"
        />
      ))}
      {course.sand.map((a, i) => (
        <rect
          key={`s${i}`}
          x={a.x}
          y={a.y}
          width={a.w}
          height={a.h}
          rx="15"
          fill="#dec18a"
          stroke="#bca36d"
          strokeWidth="4"
        />
      ))}
      {course.water.map((a, i) => (
        <g key={`w${i}`}>
          <rect
            x={a.x}
            y={a.y}
            width={a.w}
            height={a.h}
            rx="12"
            fill="#197cba"
            stroke="#66c2e8"
            strokeWidth="4"
          />
          <path
            d={`M ${a.x + 12} ${a.y + a.h / 2} q 15 -9 30 0 t 30 0 t 30 0`}
            fill="none"
            stroke="#a0e2ff"
            opacity=".6"
            strokeWidth="3"
          />
        </g>
      ))}
      {course.slopes.map((a, i) => {
        const along = a.w >= a.h,
          n = Math.max(1, Math.floor(Math.max(a.w, a.h) / 90)),
          turn = (Math.atan2(a.ay, a.ax) * 180) / Math.PI;
        return (
          <g key={`sl${i}`}>
            <rect
              x={a.x}
              y={a.y}
              width={a.w}
              height={a.h}
              rx="10"
              fill="#9acf7d"
              opacity=".25"
            />
            {Array.from({ length: n }, (_, k) => (
              <path
                key={k}
                d="M -6 -14 l 12 14 -12 14"
                transform={`translate(${along ? a.x + ((k + 0.5) * a.w) / n : a.x + a.w / 2},${along ? a.y + a.h / 2 : a.y + ((k + 0.5) * a.h) / n}) rotate(${turn})`}
                stroke="#b7e1a4"
                strokeWidth="5"
                fill="none"
              />
            ))}
          </g>
        );
      })}
      {course.walls.map((a, i) => (
        <g key={`r${i}`}>
          <rect
            x={a.x + 2}
            y={a.y + 4}
            width={a.w}
            height={a.h}
            rx="8"
            fill="#000000"
            opacity=".28"
          />
          <rect
            x={a.x}
            y={a.y}
            width={a.w}
            height={a.h}
            rx="8"
            fill="#d8ded0"
            stroke="#8b9c89"
            strokeWidth="4"
          />
        </g>
      ))}
      {course.bumpers
        .filter((b) => b.travel === 0 || b.period <= 0)
        .map((b, i) => (
          <g key={`sb${i}`}>
            <circle
              cx={b.x}
              cy={b.y}
              r={b.r}
              fill="#e3ba5d"
              stroke="#fff1b4"
              strokeWidth="6"
            />
            <circle cx={b.x} cy={b.y} r={b.r - 12} fill="#ae743a" />
          </g>
        ))}
      <circle
        cx={course.cup.x}
        cy={course.cup.y}
        r="19"
        fill="#082e1e"
        stroke="#a6d3b5"
        strokeWidth="3"
      />
      <path
        d={`M ${course.cup.x} ${course.cup.y} v -62 l 37 12 -37 12`}
        fill="#f7d66f"
        stroke="#f1f5e8"
        strokeWidth="3"
      />
      <circle
        cx={course.start.x}
        cy={course.start.y}
        r="18"
        stroke="#dbf7cd"
        strokeDasharray="4 5"
        opacity=".5"
        fill="none"
      />
    </>
  );
});
function MovingBumpers({
  bumpers,
  now,
  courseEpoch,
  paused,
  playing,
}: {
  bumpers: Course["bumpers"];
  now: number;
  courseEpoch: number;
  paused: boolean;
  playing: boolean;
}) {
  const time = useClock(now, paused, playing ? Infinity : 0);
  const elapsed = (time - courseEpoch) / 1000;
  return (
    <>
      {bumpers.map((b, i) => {
        const p = bumperAt(b, elapsed);
        return (
          <g key={`mb${i}`} data-moving-bumper="true">
            <circle
              cx={p.x}
              cy={p.y}
              r={b.r}
              fill="#e3ba5d"
              stroke="#fff1b4"
              strokeWidth="6"
            />
            <circle cx={p.x} cy={p.y} r={b.r - 12} fill="#ae743a" />
          </g>
        );
      })}
    </>
  );
}
function Board({
  pool = false,
  course,
  balls,
  bumperNow = 0,
  courseEpoch = 0,
  paused = false,
  playing = false,
  phone = false,
  landscapePool = false,
  aim,
  placement,
  onAim,
  onPlace,
  onGesture,
  pull,
  golf = false,
  interactive = false,
}: {
  pool?: boolean;
  course?: Course;
  balls: (Ball & { color?: string; label?: string; ghost?: boolean; opacity?: number })[];
  bumperNow?: number;
  courseEpoch?: number;
  paused?: boolean;
  playing?: boolean;
  phone?: boolean;
  landscapePool?: boolean;
  aim?: number;
  placement?: Point | null;
  onAim?: (angle: number) => void;
  onPlace?: (p: Point) => void;
  /** Raw drag input in course coordinates; replaces onAim/onPlace when given. */
  onGesture?: (kind: "down" | "move" | "up" | "cancel", p: Point, e: React.PointerEvent) => void;
  /** Golf slingshot: the shot direction and power (1–100) while pulling back. */
  pull?: { angle: number; power: number } | null;
  /** The tall slingshot golf board on phones. */
  golf?: boolean;
  interactive?: boolean;
}) {
  const surface = useRef<SVGGElement>(null),
    dragging = useRef(false),
    id = useId().replace(/:/g, "");
  const w = pool ? 1000 : (course?.w ?? 900),
    h = pool ? 500 : (course?.h ?? 500),
    ballR = pool ? 14 : GOLF_BALL_R,
    ball = balls.find((b) => b.id === 0 && !b.sunk && !b.ghost),
    movingBumpers = course?.bumpers.filter((b) => b.travel !== 0 && b.period > 0) ?? [];
  const toCourse = (e: React.PointerEvent) => {
    const matrix = surface.current?.getScreenCTM();
    if (!matrix) return null;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(
      matrix.inverse(),
    );
    return { x: p.x, y: p.y };
  };
  const pick = (e: React.PointerEvent) => {
    const p = toCourse(e);
    if (!p) return;
    if (onPlace) onPlace({ x: p.x, y: p.y });
    else if (ball && onAim) onAim(Math.atan2(p.y - ball.y, p.x - ball.x));
  };
  // A cue guideline stops at the first object ball or cushion; it never reveals hidden rules.
  const guide: Point[] = [];
  if (ball && aim !== undefined) {
    const dx = Math.cos(aim),
      dy = Math.sin(aim);
    let distance = pool ? 450 : 220;
    for (const [edge, at, axis] of [
      [28, ball.x, dx],
      [w - 28, ball.x, dx],
      [28, ball.y, dy],
      [h - 28, ball.y, dy],
    ] as const) {
      const d = (edge - at) / axis;
      if (d > 0) distance = Math.min(distance, d);
    }
    if (pool)
      for (const target of balls) {
        if (target.id === 0 || target.sunk) continue;
        const x = target.x - ball.x,
          y = target.y - ball.y,
          d = x * dx + y * dy,
          cross = Math.abs(x * dy - y * dx);
        if (d > 0 && cross < 28) {
          const hit = d - Math.sqrt(28 * 28 - cross * cross);
          if (hit > 0) distance = Math.min(distance, hit);
        }
      }
    guide.push(ball, { x: ball.x + dx * distance, y: ball.y + dy * distance });
  }
  return (
    <svg
      className={`sports-board ${phone ? "phone-board" : ""} ${pool && phone ? "pool-board" : ""} ${landscapePool ? "pool-landscape" : ""} ${golf ? "golf-board" : ""}`}
      viewBox={phone ? `0 0 ${h} ${w}` : `0 0 ${w} ${h}`}
      role="img"
      aria-label={pool ? "Pool table" : `${course?.name} mini golf course`}
      onPointerDown={(e) => {
        if (!interactive) return;
        dragging.current = true;
        e.currentTarget.setPointerCapture(e.pointerId);
        const p = onGesture && toCourse(e);
        if (p) onGesture("down", p, e);
        else pick(e);
      }}
      onPointerMove={(e) => {
        if (!dragging.current) return;
        const p = onGesture && toCourse(e);
        if (p) onGesture("move", p, e);
        else pick(e);
      }}
      onPointerUp={(e) => {
        if (!dragging.current) return;
        dragging.current = false;
        const p = onGesture && toCourse(e);
        if (p) onGesture("up", p, e);
      }}
      onPointerCancel={(e) => {
        dragging.current = false;
        const p = onGesture && toCourse(e);
        if (p) onGesture("cancel", p, e);
      }}
      style={{ touchAction: interactive ? "none" : "auto" }}
    >
      <defs>
        <linearGradient id={`${id}rail`} x2="0" y2="1">
          <stop stopColor={pool ? "#a46635" : "#184f41"} />
          <stop offset="1" stopColor={pool ? "#43291e" : "#092f28"} />
        </linearGradient>
        <radialGradient id={`${id}white`} cx="30%" cy="25%">
          <stop stopColor="#ffffff" />
          <stop offset="1" stopColor="#cbd5da" />
        </radialGradient>
        <pattern
          id={`${id}grass`}
          width="110"
          height={h}
          patternUnits="userSpaceOnUse"
        >
          <rect width="55" height={h} fill="#ffffff" opacity=".025" />
        </pattern>
      </defs>
      <g
        ref={surface}
        transform={
          // Golf phones put the tee at the bottom so you putt up the screen.
          phone
            ? golf
              ? `translate(0,${w}) rotate(-90)`
              : `translate(${h},0) rotate(90)`
            : undefined
        }
      >
        <rect width={w} height={h} rx="30" fill={`url(#${id}rail)`} />
        <rect
          x="22"
          y="22"
          width={w - 44}
          height={h - 44}
          rx="20"
          fill={pool ? "#12615d" : "#29895b"}
          stroke={pool ? "#093e3b" : "#57ac78"}
          strokeWidth="8"
        />
        <rect
          x="27"
          y="27"
          width={w - 54}
          height={h - 54}
          rx="16"
          fill={`url(#${id}grass)`}
        />
        {pool ? (
          <>
            {POCKETS.map((p, i) => (
              <g key={i}>
                <circle
                  {...{ cx: p.x, cy: p.y }}
                  r="27"
                  fill="#18221e"
                  stroke="#b59b6d"
                  strokeWidth="3"
                />
                <circle cx={p.x} cy={p.y} r="21" fill="#080c0c" />
              </g>
            ))}
            {[180, 340, 660, 820].flatMap((x) =>
              [16, 484].map((y) => (
                <path
                  key={`${x}-${y}`}
                  d={`M ${x} ${y - 4} l 4 4 -4 4 -4 -4 Z`}
                  fill="#dfcfb0"
                  opacity=".8"
                />
              )),
            )}
          </>
        ) : (
          course && (
            <>
              <CourseTerrain course={course} railId={`${id}rail`} />
              {movingBumpers.length > 0 && (
                <MovingBumpers
                  bumpers={movingBumpers}
                  now={bumperNow}
                  courseEpoch={courseEpoch}
                  paused={paused}
                  playing={playing}
                />
              )}
            </>
          )
        )}
        {guide.length > 0 && (
          <g>
            <path
              d={`M${guide[0].x} ${guide[0].y} L${guide[1].x} ${guide[1].y}`}
              fill="none"
              stroke="#ffffff"
              strokeWidth="3"
              strokeDasharray="7 7"
              opacity=".75"
            />
            {pool && (
              <circle
                cx={guide[1].x}
                cy={guide[1].y}
                r="14"
                fill="none"
                stroke="#fff"
                opacity=".5"
              />
            )}
          </g>
        )}
        {pull && ball && (
          <SlingshotGuide ball={ball} pull={pull} r={ballR} />
        )}
        {balls
          .filter((b) => !b.sunk)
          .map((b) => (
            <g
              key={b.id}
              transform={`translate(${b.x},${b.y})`}
              opacity={b.opacity ?? (b.ghost ? 0.45 : undefined)}
              data-ghost={b.ghost ? "true" : undefined}
              data-ball-id={b.id}
            >
              {!b.ghost && (
                <circle cx="1.5" cy="3" r={ballR} fill="#000000" opacity=".32" />
              )}
              <circle
                r={ballR}
                fill={
                  pool
                    ? b.id === 0
                      ? `url(#${id}white)`
                      : b.id > 8
                        ? "#f4eee2"
                        : BALL_COLORS[b.id]
                    : (b.color ?? `url(#${id}white)`)
                }
              />
              {pool && b.id > 8 && (
                <path
                  d="M-12 -6 A14 14 0 0 1 12 -6 L12 6 A14 14 0 0 1 -12 6 Z"
                  fill={BALL_COLORS[b.id]}
                />
              )}
              {pool && b.id > 0 && (
                <>
                  <circle r="7" fill="#f7f2e6" />
                  <text
                    textAnchor="middle"
                    dominantBaseline="central"
                    fill="#191b22"
                    fontSize="10"
                    fontWeight="800"
                    transform={phone ? "rotate(-90)" : undefined}
                  >
                    {b.id}
                  </text>
                </>
              )}
              {!pool && b.label && (
                <text
                  y="-20"
                  textAnchor="middle"
                  fontSize="13"
                  fontWeight="800"
                  fill="#fff"
                  stroke="#11131a"
                  strokeWidth="3"
                  paintOrder="stroke"
                  transform={phone ? (golf ? "rotate(90)" : "rotate(-90)") : undefined}
                >
                  {b.label}
                </text>
              )}
              <circle cx="-4" cy="-5" r="3" fill="#fff" opacity=".35" />
            </g>
          ))}
        {placement && (
          <circle
            cx={placement.x}
            cy={placement.y}
            r="19"
            fill="#fff"
            opacity=".65"
            stroke={validCue(placement, balls) ? "#bfff9d" : "#ff6b6b"}
            strokeWidth="5"
          />
        )}
      </g>
    </svg>
  );
}
function Controls({
  angle,
  setAngle,
  canShoot,
  send,
  placement,
  placing = false,
  placeValid = true,
  label = "Putt",
}: {
  angle: number;
  setAngle: (n: number) => void;
  canShoot: boolean;
  send: (power: number) => Promise<boolean>;
  placement?: Point | null;
  placing?: boolean;
  placeValid?: boolean;
  label?: string;
}) {
  const [power, setPower] = useState(50),
    [busy, setBusy] = useState(false);
  return (
    <div className="sports-controls">
      <p className="text-center text-sm text-muted">
        {placing
          ? "Tap clear felt to place the cue ball."
          : "Drag on the table to aim. Choose power, then shoot."}
      </p>
      {!placing && (
        <>
          <div className="flex items-center justify-between gap-2">
            <button
              className="chip"
              aria-label="Aim half a degree left"
              disabled={!canShoot}
              onClick={() =>
                setAngle(
                  Math.atan2(
                    Math.sin(angle - 0.008727),
                    Math.cos(angle - 0.008727),
                  ),
                )
              }
            >
              ↶
            </button>
            <span className="text-sm tabular-nums">
              Aim {(((angle * 180) / Math.PI + 360) % 360).toFixed(1)}°
            </span>
            <button
              className="chip"
              aria-label="Aim half a degree right"
              disabled={!canShoot}
              onClick={() =>
                setAngle(
                  Math.atan2(
                    Math.sin(angle + 0.008727),
                    Math.cos(angle + 0.008727),
                  ),
                )
              }
            >
              ↷
            </button>
          </div>
          <label className="flex items-center gap-3 text-sm font-bold">
            Power{" "}
            <input
              aria-label="Shot power"
              type="range"
              min="1"
              max="100"
              value={power}
              disabled={!canShoot || busy}
              onChange={(e) => setPower(Number(e.target.value))}
            />
            <span className="w-8 tabular-nums">{power}</span>
          </label>
        </>
      )}
      <button
        className="btn btn-primary w-full"
        disabled={!canShoot || busy || (placing && (!placement || !placeValid))}
        onClick={async () => {
          setBusy(true);
          try {
            await send(power);
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy
          ? "Sending…"
          : placing
            ? "Place cue ball"
            : `${label} · ${power}%`}
      </button>
    </div>
  );
}
function formatGolfWinners(names: string[]): string {
  if (names.length === 0) return "Course complete";
  if (names.length === 1) return `${names[0]} wins!`;
  if (names.length === 2) return `${names[0]} & ${names[1]} win!`;
  return `${names.slice(0, -1).join(", ")} & ${names[names.length - 1]} win!`;
}
function poolTeamLabel(hub: HubView, g: PoolView, index: number): string {
  const team = g.teams[index] ?? [];
  if (team.length === 1) {
    const solo = hub.players.find((p) => p.id === team[0])?.name;
    if (solo) return solo;
  }
  return `Team ${index + 1}`;
}
function GolfScores({ hub, g }: { hub: HubView; g: GolfView }) {
  return (
    <div className="sports-scores">
      {Object.entries(g.players)
        .sort(
          ([, a], [, b]) =>
            a.total +
            (g.phase === "play" ? a.strokes : 0) -
            (b.total + (g.phase === "play" ? b.strokes : 0)),
        )
        .map(([id, p]) => {
          const person = hub.players.find((x) => x.id === id);
          return (
            <div key={id} className="sports-score-row">
              <span className="flex items-center gap-1.5">
                {person?.color && (
                  <span
                    aria-hidden
                    className="inline-block h-3 w-3 shrink-0 rounded-full border border-white/40"
                    style={{ background: person.color }}
                  />
                )}
                <span className="truncate">
                  {person?.avatar} {person?.name}
                </span>
              </span>
              <strong>
                {p.total + (g.phase === "play" ? p.strokes : 0)}{" "}
                <small>{p.total + (g.phase === "play" ? p.strokes : 0) === 1 ? "stroke" : "strokes"}</small>
              </strong>
              <span className="text-muted text-sm">
                {g.phase === "play"
                  ? p.done
                    ? p.holed
                      ? "✓ In"
                      : "12 stroke limit"
                    : `${p.strokes} this hole`
                  : p.history.map((x) => x).join(" · ")}
              </span>
            </div>
          );
        })}
    </div>
  );
}
function PoolTeams({ hub, g }: { hub: HubView; g: PoolView }) {
  return (
    <div className="pool-teams">
      {g.teams
        .filter((t) => t.length)
        .map((team, i) => (
          <div key={i} style={{ borderColor: i === 0 ? "#f6c46b" : "#63c7ef" }}>
            <p className="font-bold">
              {!g.practice ? poolTeamLabel(hub, g, i) : "Practice"} ·{" "}
              {g.groups[i] ?? (!g.practice ? "Open table" : "All balls")} ·{" "}
              {g.wins[i]} rack{g.wins[i] === 1 ? "" : "s"}
            </p>
            {(g.practice || team.length > 1) && (
              <p className="text-sm text-muted">
                {team
                  .map((id) => hub.players.find((p) => p.id === id)?.name)
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            )}
            <div className="pool-ball-strip">
              {g.balls
                .filter(
                  (b) =>
                    b.id !== 0 &&
                    b.id !== 8 &&
                    (g.groups[i]
                      ? (b.id < 8 ? "solids" : "stripes") === g.groups[i]
                      : true),
                )
                .map((b) => (
                  <span
                    key={b.id}
                    className={b.sunk ? "sunk" : ""}
                    style={{
                      background:
                        b.id > 8
                          ? `linear-gradient(#fff 20%,${BALL_COLORS[b.id]} 20%,${BALL_COLORS[b.id]} 80%,#fff 80%)`
                          : BALL_COLORS[b.id],
                      color: b.id === 8 ? "white" : "#16191b",
                    }}
                  >
                    {b.id}
                  </span>
                ))}
            </div>
          </div>
        ))}
    </div>
  );
}
function golfOpponentBalls(
  hub: HubView,
  g: GolfView,
  time: number,
  excludeId: string | undefined,
  opacity: number,
  myBall?: Ball | null,
) {
  const activeMine = myBall && !myBall.sunk ? myBall : null;
  const labelClearance = GOLF_BALL_R * 2;
  return Object.entries(g.players)
    .filter(([pid]) => pid !== excludeId)
    .flatMap(([pid, op], idx) => {
      const person = hub.players.find((x) => x.id === pid);
      return animated([{ id: idx + 1, ...op.ball, sunk: op.holed }], op.shot, time).map((b) => {
        const overlapsMine =
          activeMine !== null && Math.hypot(b.x - activeMine.x, b.y - activeMine.y) <= labelClearance;
        return {
          ...b,
          id: idx + 1,
          color: person?.color,
          label: !overlapsMine && person?.name ? person.name.slice(0, 10) : undefined,
          ghost: true,
          opacity,
        };
      });
    });
}
function GolfAim({
  hub,
  g,
  time,
  send,
}: {
  hub: HubView;
  g: GolfView;
  time: number;
  send: SendFn;
}) {
  const p = g.me!,
    defaultAngle = Math.atan2(g.course.cup.y - p.ball.y, g.course.cup.x - p.ball.x),
    [angleState, setAngleState] = useState({ strokes: p.strokes, angle: defaultAngle }),
    angle = angleState.strokes === p.strokes ? angleState.angle : defaultAngle,
    setAngle = (next: number) => setAngleState({ strokes: p.strokes, angle: next }),
    [pull, setPull] = useState<{ angle: number; power: number } | null>(null),
    [busy, setBusy] = useState(false),
    [hint, setHint] = useState("");
  const drag = useRef<{ course: Point; x: number; y: number; reach: number } | null>(null);
  const active =
    g.phase === "play" &&
    g.meta.pausedMs === null &&
    !p.done &&
    time >= p.until &&
    !busy;
  const watchingOthers = p.done && time >= p.until;
  const myBall = animated([{ id: 0, ...p.ball, sunk: p.holed }], p.shot, time);
  const others = golfOpponentBalls(hub, g, time, hub.me?.id, watchingOthers ? 0.72 : 0.42, myBall[0]);
  // Render ghosted opponent balls first so the player's own crisp ball stays on top.
  const balls = [...others, ...myBall];
  const putt = async (a: number, power: number) => {
    setBusy(true);
    setHint("");
    try {
      navigator.vibrate?.(15);
    } catch {}
    try {
      await send({ type: "shoot", angle: a, power, stroke: p.strokes });
    } finally {
      setBusy(false);
    }
  };
  // Slingshot putting: touch anywhere, pull back away from where you want the
  // ball to go, and let go. Pull distance (on screen) sets the power.
  const gesture = (
    kind: "down" | "move" | "up" | "cancel",
    at: Point,
    e: React.PointerEvent,
  ) => {
    if (kind === "down") {
      const box = e.currentTarget.getBoundingClientRect();
      drag.current = {
        course: at,
        x: e.clientX,
        y: e.clientY,
        reach: Math.max(110, 0.42 * Math.min(box.width, box.height)),
      };
      setHint("");
      return;
    }
    const d = drag.current;
    if (!d) return;
    if (kind === "cancel") {
      drag.current = null;
      setPull(null);
      return;
    }
    const pixels = Math.hypot(e.clientX - d.x, e.clientY - d.y),
      power = Math.round(Math.min(100, (pixels / d.reach) * 100)),
      vx = d.course.x - at.x,
      vy = d.course.y - at.y,
      a = Math.hypot(vx, vy) > 0.5 ? Math.atan2(vy, vx) : angle;
    // Short pulls cancel, so a tap or sliding back to the start never putts.
    const pulled = pixels >= 16;
    if (kind === "move") {
      setAngle(a);
      setPull(pulled ? { angle: a, power: Math.max(1, power) } : null);
      return;
    }
    drag.current = null;
    setPull(null);
    if (!pulled) {
      setHint("Pull back further from the ball's path, then let go.");
      return;
    }
    setAngle(a);
    void putt(a, Math.max(1, power));
  };
  return (
    <>
      <Board
        course={g.course}
        balls={balls}
        bumperNow={g.now}
        courseEpoch={g.courseEpoch}
        paused={g.meta.pausedMs !== null}
        playing={g.phase === "play"}
        phone
        golf
        aim={active && !pull ? angle : undefined}
        pull={active ? pull : null}
        interactive={active}
        onGesture={gesture}
      />
      {p.shot?.water && (
        <p className="text-center text-accent">
          Water! Back to your last spot · +1 penalty
        </p>
      )}
      {watchingOthers ? (
        <Status
          emoji={p.holed ? "⛳" : "🏁"}
          title={p.holed ? `In ${p.strokes}!` : "Hole complete"}
          body={
            p.holed && p.strokes < g.course.par
              ? "Under par!"
              : `This hole: ${p.strokes} strokes. Watch ${tv(hub.noTv)} while the others finish.`
          }
        />
      ) : (
        <>
          <div className="golf-power" aria-live="polite">
            <div className="golf-power-bar">
              <span
                style={{
                  width: `${pull?.power ?? 0}%`,
                  background: `hsl(${Math.round(120 - 1.2 * (pull?.power ?? 0))} 90% 55%)`,
                }}
              />
            </div>
            <p className="text-center text-sm text-muted">
              {busy
                ? "Putting…"
                : !active
                  ? "Wait for your ball to stop."
                  : pull
                    ? `Power ${pull.power}% · let go to putt, slide back to cancel`
                    : hint ||
                      "Drag back from anywhere, like a slingshot. Let go to putt."}
            </p>
          </div>
          <details className="golf-fine">
            <summary className="text-sm text-muted">Precise aim and power</summary>
            <Controls
              angle={angle}
              setAngle={setAngle}
              canShoot={active}
              label="Putt"
              send={(power) =>
                send({ type: "shoot", angle, power, stroke: p.strokes })
              }
            />
          </details>
        </>
      )}
      <p className="text-center text-sm text-muted">
        {p.strokes} strokes · Par {g.course.par} · Water +1 · Maximum 12
      </p>
    </>
  );
}
export function GolfPhone({
  hub,
  game: g,
  sendGame,
  seconds,
  audio = false,
}: {
  hub: HubView;
  game: GolfView;
  sendGame: SendFn;
  seconds: number | null;
  audio?: boolean;
}) {
  const time = useClock(g.now, g.meta.pausedMs !== null, golfUntil(g)),
    send = (a: unknown) => sendGame({ ...(a as object), phaseId: g.phaseId });
  useSportsAudio(Object.values(g.players).map((p) => p.shot), time, false, audio);
  if (g.phase === "ready")
    return (
      <Ready
        seconds={seconds}
        name={`${g.course.name} · Par ${g.course.par}`}
      />
    );
  return (
    <>
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-xl font-bold">
          Hole {g.hole} · {g.course.name}
        </h1>
        <SecondsLeft seconds={seconds} paused={g.meta.pausedMs !== null} />
      </div>
      {g.meta.pausedMs !== null && (
        <p className="chip text-center">Paused by the host</p>
      )}
      {g.phase === "recap" ? (
        <>
          <Confetti count={30} />
          <Status
            emoji={g.winners.includes(hub.me!.id) ? "🏆" : "⛳"}
            title={
              g.winners.includes(hub.me!.id) ? "You win!" : "Course complete"
            }
            body={`${g.me?.total ?? 0} total strokes`}
          />
          <GolfScores hub={hub} g={g} />
        </>
      ) : g.phase === "reveal" ? (
        <>
          <Status
            emoji="⛳"
            title="Hole complete"
            body={`${g.course.name} · Par ${g.course.par}`}
          />
          <GolfScores hub={hub} g={g} />
        </>
      ) : g.me && g.canPlay ? (
        <GolfAim
          key={`${g.hole}.${hub.me?.id}`}
          hub={hub}
          g={g}
          time={time}
          send={send}
        />
      ) : (
        <>
          <Board
            course={g.course}
            balls={golfOpponentBalls(hub, g, time, hub.me?.id, 0.72)}
            bumperNow={g.now}
            courseEpoch={g.courseEpoch}
            paused={g.meta.pausedMs !== null}
            playing={g.phase === "play"}
            phone
            golf
          />
          <Status
            emoji="👋"
            title="You're in for the next hole"
            body={`Watch ${tv(hub.noTv)} for now.`}
          />
        </>
      )}
      {hub.me?.isHost && g.phase !== "recap" && (
        <HostBar
          primary={
            g.phase === "reveal"
              ? {
                  label: "Next hole →",
                  onClick: () => void send({ type: "advance" }),
                }
              : g.phase === "play"
                ? {
                    label: "Close this hole early",
                    onClick: () => void send({ type: "advance" }),
                    quiet: true,
                  }
                : null
          }
          timed={g.meta.timerTotal !== null}
          paused={g.meta.pausedMs !== null}
          send={send}
        />
      )}
    </>
  );
}
export function GolfTv({
  hub,
  game: g,
  seconds,
  audio = false,
}: {
  hub: HubView;
  game: GolfView;
  seconds: number;
  audio?: boolean;
}) {
  const time = useClock(g.now, g.meta.pausedMs !== null, golfUntil(g));
  useSportsAudio(Object.values(g.players).map((p) => p.shot), time, false, audio);
  if (g.phase === "ready")
    return (
      <Ready seconds={seconds} name={`Hole ${g.hole} · ${g.course.name}`} />
    );
  const balls = Object.entries(g.players).flatMap(([id, p], i) => {
    const person = hub.players.find((x) => x.id === id);
    return animated([{ id: 0, ...p.ball, sunk: p.holed }], p.shot, time).map((b) => ({
      ...b,
      id: i,
      color: person?.color,
      label: person?.name ? Array.from(person.name).slice(0, 10).join("") : String(i + 1),
    }));
  });
  const winnerNames = g.winners
    .map((id) => hub.players.find((p) => p.id === id)?.name)
    .filter((name): name is string => Boolean(name));
  return (
    <div className="sports-tv">
      <section>
        <p className="game-kicker">
          {g.phase === "recap"
            ? "Final scorecard"
            : `Hole ${g.hole} · Par ${g.course.par} · ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")} left`}
        </p>
        <h1 className="game-title">
          {g.phase === "recap" ? formatGolfWinners(winnerNames) : g.course.name}
        </h1>
        <Board
          course={g.course}
          balls={balls}
          bumperNow={g.now}
          courseEpoch={g.courseEpoch}
          paused={g.meta.pausedMs !== null}
          playing={g.phase === "play"}
        />
        <p className="text-muted">
          {g.phase === "play"
            ? "Everyone plays on their own phone · Fewest strokes wins"
            : g.phase === "reveal"
              ? "Take a breath. The next hole starts together."
              : "Great putts. Great company."}
        </p>
      </section>
      <aside>
        <p className="text-sm font-bold uppercase tracking-[0.16em] text-muted">Scorecard · lowest wins</p>
        <GolfScores hub={hub} g={g} />
      </aside>
      {g.phase === "recap" && <Confetti count={60} />}
    </div>
  );
}
type PoolNextRack = "guaranteed" | "possible" | "none";
function poolNextRack(g: PoolView): PoolNextRack {
  if (g.practice || g.winner !== null) return "none";
  if (g.phase === "rack") return "guaranteed";
  const clinches = (w: number) => w + 1 > g.settings.racks / 2;
  if (g.wins.every(clinches)) return "none";
  if (g.wins.some(clinches)) return "possible";
  return "guaranteed";
}
function PoolSpectatorBanner({ nextRack }: { nextRack: PoolNextRack }) {
  const detail =
    nextRack === "guaranteed"
      ? " · You'll join a team on the next rack."
      : nextRack === "possible"
        ? " · You'll join a team if there's another rack."
        : " · You'll be in the next game.";
  return (
    <div
      role="status"
      className="flex items-center justify-center gap-2 rounded-2xl border border-line bg-panel px-4 py-2.5 text-center text-sm font-semibold text-muted"
    >
      <span aria-hidden>👀</span>
      <span>
        <strong className="text-ink">Spectating this rack</strong>
        {detail}
      </span>
    </div>
  );
}
function PoolAim({
  g,
  time,
  send,
  noTv,
}: {
  g: PoolView;
  time: number;
  send: SendFn;
  noTv: boolean;
}) {
  const cue = g.balls.find((b) => b.id === 0)!,
    target =
      g.balls.find(
        (b) =>
          !b.sunk &&
          b.id > 0 &&
          b.id !== 8 &&
          (g.groups[g.team]
            ? (b.id < 8 ? "solids" : "stripes") === g.groups[g.team]
            : true),
      ) ?? g.balls.find((b) => b.id === 8)!;
  const [angle, setAngle] = useState(
      Math.atan2(target.y - cue.y, target.x - cue.x),
    ),
    [placement, setPlacement] = useState<Point | null>(null);
  const landscape = useLandscapePhone();
  const balls = animated(g.balls, g.shot, time);
  return (
    <div className="pool-stage flex flex-col gap-3">
      <Board
        pool
        balls={balls}
        phone={!landscape}
        landscapePool={landscape}
        aim={g.canShoot && !g.ballInHand ? angle : undefined}
        placement={g.ballInHand ? placement : null}
        interactive={g.canShoot}
        onAim={setAngle}
        onPlace={g.canShoot && g.ballInHand ? setPlacement : undefined}
      />
      {g.canShoot ? (
        <Controls
          angle={angle}
          setAngle={setAngle}
          canShoot={g.canShoot}
          placement={placement}
          placing={g.ballInHand}
          placeValid={placement ? validCue(placement, g.balls) : false}
          label="Shoot"
          send={(power) =>
            send(
              g.ballInHand
                ? { type: "place", ...placement }
                : { type: "shoot", angle, power },
            )
          }
        />
      ) : (
        <p className="text-center text-muted">
          {g.phase === "rolling"
            ? "Balls are rolling…"
            : `Watch the current shooter on ${tv(noTv)}.`}
        </p>
      )}
    </div>
  );
}
export function PoolPhone({
  hub,
  game: g,
  sendGame,
  seconds,
  audio = false,
}: {
  hub: HubView;
  game: PoolView;
  sendGame: SendFn;
  seconds: number | null;
  audio?: boolean;
}) {
  const time = useClock(g.now, g.meta.pausedMs !== null, poolUntil(g)),
    send = (a: unknown) => sendGame({ ...(a as object), phaseId: g.phaseId }),
    name = hub.players.find((p) => p.id === g.shooter)?.name ?? "Next player",
    spectating = g.me === -1,
    nextRack = poolNextRack(g);
  useSportsAudio([g.shot], time, true, audio);
  if (g.phase === "ready")
    return (
      <>
        {spectating && <PoolSpectatorBanner nextRack={nextRack} />}
        <Ready seconds={seconds} name={`${name} breaks`} />
      </>
    );
  return (
    <>
      {spectating && g.phase !== "recap" && <PoolSpectatorBanner nextRack={nextRack} />}
      <div className="flex justify-between gap-2">
        <h1 className="text-xl font-bold">
          {g.canShoot
            ? "Your shot"
            : g.phase === "recap"
              ? "Rack complete"
              : `${name}’s shot`}
        </h1>
        <SecondsLeft seconds={seconds} paused={g.meta.pausedMs !== null} />
      </div>
      <p className="text-center text-sm text-accent" aria-live="polite">
        {poolMessage(g, time)}
      </p>
      {g.phase === "recap" || g.phase === "rack" ? (
        <Status
          emoji="🎱"
          title={
            g.winner === null
              ? g.rackWinner !== null
                ? `${poolTeamLabel(hub, g, g.rackWinner)} wins this rack`
                : "Session complete"
              : !g.practice
                ? `${poolTeamLabel(hub, g, g.winner)} wins!`
                : "Practice rack cleared!"
          }
          body={
            g.winner !== null
              ? "Good shots. Good company."
              : "The host can start the next rack or pick another game."
          }
        />
      ) : (
        <PoolAim
          key={`${g.phaseId}.${g.ballInHand}`}
          g={g}
          time={time}
          send={send}
          noTv={hub.noTv}
        />
      )}
      <PoolTeams hub={hub} g={g} />
      {hub.me?.isHost && g.phase !== "recap" && (
        <HostBar
          primary={
            g.phase === "rack"
              ? {
                  label: "Next rack →",
                  onClick: () => void send({ type: "advance" }),
                }
              : g.phase === "turn"
                ? {
                    label: "Skip this turn",
                    onClick: () => void send({ type: "advance" }),
                    quiet: true,
                  }
                : null
          }
          timed={g.timer.total !== null}
          paused={g.timer.pausedMs !== null}
          send={send}
        />
      )}
    </>
  );
}
export function PoolTv({
  hub,
  game: g,
  seconds,
  audio = false,
}: {
  hub: HubView;
  game: PoolView;
  seconds: number;
  audio?: boolean;
}) {
  const time = useClock(g.now, g.meta.pausedMs !== null, poolUntil(g)),
    name = hub.players.find((p) => p.id === g.shooter)?.name ?? "Next player";
  useSportsAudio([g.shot], time, true, audio);
  if (g.phase === "ready")
    return <Ready seconds={seconds} name={`${name} breaks`} />;
  return (
    <div className="sports-tv">
      <section>
        <p className="game-kicker">
          Rack {g.rack} ·{" "}
          {g.phase === "rolling"
            ? "Balls rolling"
            : g.phase === "turn"
              ? `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")} to shoot`
              : "The result"}
        </p>
        <h1 className="game-title">
          {g.phase === "recap"
            ? g.winner !== null
              ? !g.practice
                ? `${poolTeamLabel(hub, g, g.winner)} wins!`
                : "Rack cleared!"
              : "Thanks for playing"
            : g.phase === "rack"
              ? `${poolTeamLabel(hub, g, Number(g.rackWinner))} wins the rack`
              : `${name}’s shot`}
        </h1>
        <Board pool balls={animated(g.balls, g.shot, time)} />
        <p className="text-accent">{poolMessage(g, time)}</p>
      </section>
      <aside>
        <p className="game-kicker">The table</p>
        <PoolTeams hub={hub} g={g} />
        <p className="text-muted text-sm mt-5">
          {g.ballInHand
            ? "Ball in hand: tap clear felt on your phone, then confirm."
            : "Clear your group, then the eight. Teammates rotate when a visit ends."}
        </p>
      </aside>
      {g.winner !== null && <Confetti count={60} />}
    </div>
  );
}
export function GolfSetup({
  settings,
  sendHub,
}: {
  settings: GolfSettings;
  sendHub: SendFn;
}) {
  return (
    <>
      <Choice
        label="Course length"
        value={settings.holes}
        options={[3, 5, 9].map((value) => ({ value, label: `${value} holes` }))}
        onChange={(holes) =>
          sendHub({ type: "gameSettings", patch: { holes } })
        }
      />
      <Choice
        label="Time per hole"
        value={settings.seconds}
        options={[120, 180, 240, 300].map((value) => ({
          value,
          label: `${value / 60} min`,
        }))}
        onChange={(seconds) =>
          sendHub({ type: "gameSettings", patch: { seconds } })
        }
      />
      <Choice
        label="Next hole"
        value={settings.autoNext}
        options={[
          { value: false, label: "Host starts it" },
          { value: true, label: "Automatic countdown" },
        ]}
        onChange={(autoNext) =>
          sendHub({ type: "gameSettings", patch: { autoNext } })
        }
      />
      <p className="text-sm text-muted">
        Nine big original holes with doglegs, an island green, sand, water,
        slopes and moving bumpers. Drag back and let go to putt. Everybody gets
        the same course.
      </p>
    </>
  );
}
export function PoolSetup({
  hub,
  settings,
  sendHub,
}: {
  hub: HubView;
  settings: PoolSettings;
  sendHub: SendFn;
}) {
  return (
    <>
      <Choice
        label="Match"
        value={settings.racks}
        options={[
          { value: 1, label: "One rack" },
          { value: 3, label: "Best of three" },
        ]}
        onChange={(racks) =>
          sendHub({ type: "gameSettings", patch: { racks } })
        }
      />
      <Choice
        label="Shot clock"
        value={settings.seconds}
        options={[30, 45, 60, 90].map((value) => ({
          value,
          label: `${value}s`,
        }))}
        onChange={(seconds) =>
          sendHub({ type: "gameSettings", patch: { seconds } })
        }
      />
      <p className="text-sm text-muted">
        {hub.players.length === 1
          ? "Solo practice: clear all fourteen object balls, then the eight."
          : hub.players.length === 2
            ? "Head-to-head: clear your group, then the eight."
            : "Teams alternate by join order. Teammates rotate when their visit ends."}{" "}
        Fouls give ball in hand. An eight on the break is spotted; a premature
        eight or scratching with the eight loses the rack. No spin or jump
        shots.
      </p>
    </>
  );
}
export const golfSummary = (s: GolfSettings) => [
  `${s.holes} holes`,
  `${s.seconds / 60} min per hole`,
  "Fewest strokes wins",
];
export const poolSummary = (s: PoolSettings) => [
  s.racks === 3 ? "Best of three" : "One rack",
  `${s.seconds}s shot clock`,
  "Solo, head-to-head or teams",
];
