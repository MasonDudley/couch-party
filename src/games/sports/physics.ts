// Fixed-step deterministic physics. The server resolves every shot; clients replay samples.
export interface Point {
  x: number;
  y: number;
}
export interface Rect extends Point {
  w: number;
  h: number;
}
export interface Ball extends Point {
  id: number;
  sunk: boolean;
}
export interface Frame {
  t: number;
  balls: Ball[];
}
// Replay frames only feed the animation, so they're stored coarsely (a tenth of
// a table unit, a millisecond); the final frame keeps exact positions.
const tenth = (n: number) => Math.round(n * 10) / 10;
const ms = (n: number) => Math.round(n * 1000) / 1000;
export interface Shot {
  id: number;
  at: number;
  duration: number;
  frames: Frame[];
  pocketed: number[];
  first: number | null;
  rails: number[];
  railAfterContact: boolean;
  water: boolean;
  holed: boolean;
}
export const TABLE = { w: 1000, h: 500, r: 14 };
export const POCKETS: Point[] = [
  { x: 24, y: 24 },
  { x: 500, y: 15 },
  { x: 976, y: 24 },
  { x: 24, y: 476 },
  { x: 500, y: 485 },
  { x: 976, y: 476 },
];
export interface Course {
  name: string;
  par: number;
  /** Course size in world units; the green is inset 25 from every edge. */
  w: number;
  h: number;
  start: Point;
  cup: Point;
  walls: Rect[];
  /** Out-of-bounds blocks that shape doglegs and corridors; they bounce like walls. */
  outside: Rect[];
  water: Rect[];
  sand: Rect[];
  slopes: (Rect & { ax: number; ay: number })[];
  bumpers: (Point & { r: number; travel: number; period: number; axis?: "x" | "y" })[];
}
const hole = (c: Partial<Course> & Pick<Course, "name" | "par" | "start" | "cup">): Course => ({
  w: 1400,
  h: 700,
  walls: [],
  outside: [],
  water: [],
  sand: [],
  slopes: [],
  bumpers: [],
  ...c,
});
export const COURSES: Course[] = [
  hole({
    name: "First Putt",
    par: 2,
    start: { x: 180, y: 350 },
    cup: { x: 1150, y: 350 },
    outside: [
      { x: 25, y: 25, w: 1350, h: 120 },
      { x: 25, y: 555, w: 1350, h: 120 },
    ],
    sand: [
      { x: 1290, y: 260, w: 70, h: 180 },
    ],
  }),
  hole({
    name: "The Dogleg",
    par: 3,
    start: { x: 190, y: 560 },
    cup: { x: 1210, y: 160 },
    outside: [
      { x: 25, y: 25, w: 900, h: 390 },
    ],
    sand: [{ x: 1220, y: 520, w: 140, h: 140 }],
    walls: [{ x: 700, y: 415, w: 30, h: 110 }],
  }),
  hole({
    name: "The Island",
    par: 3,
    start: { x: 160, y: 350 },
    cup: { x: 1130, y: 350 },
    water: [
      { x: 760, y: 25, w: 130, h: 260 },
      { x: 760, y: 415, w: 130, h: 260 },
      { x: 890, y: 25, w: 485, h: 150 },
      { x: 890, y: 525, w: 485, h: 150 },
      { x: 1290, y: 175, w: 85, h: 350 },
    ],
    sand: [{ x: 480, y: 120, w: 160, h: 140 }],
  }),
  hole({
    name: "Sand Dunes",
    par: 3,
    start: { x: 170, y: 570 },
    cup: { x: 1230, y: 150 },
    walls: [
      { x: 420, y: 420, w: 380, h: 30 },
      { x: 980, y: 25, w: 30, h: 190 },
    ],
    sand: [
      { x: 470, y: 110, w: 260, h: 220 },
      { x: 880, y: 330, w: 230, h: 220 },
      { x: 1180, y: 300, w: 180, h: 110 },
    ],
  }),
  hole({
    name: "Moving Day",
    par: 3,
    start: { x: 160, y: 350 },
    cup: { x: 1240, y: 350 },
    outside: [
      { x: 480, y: 25, w: 440, h: 215 },
      { x: 480, y: 460, w: 440, h: 215 },
    ],
    bumpers: [
      { x: 700, y: 350, r: 38, travel: 70, period: 3.5 },
      { x: 1060, y: 350, r: 40, travel: 190, period: 5 },
    ],
  }),
  hole({
    name: "Switchback",
    par: 5,
    start: { x: 180, y: 130 },
    cup: { x: 1260, y: 150 },
    walls: [
      { x: 380, y: 25, w: 36, h: 470 },
      { x: 720, y: 205, w: 36, h: 470 },
      { x: 1060, y: 25, w: 36, h: 470 },
    ],
    sand: [{ x: 790, y: 40, w: 160, h: 110 }],
    slopes: [{ x: 440, y: 520, w: 260, h: 140, ax: 0, ay: -90 }],
  }),
  hole({
    name: "Downhill Run",
    par: 3,
    start: { x: 160, y: 350 },
    cup: { x: 1150, y: 350 },
    slopes: [{ x: 360, y: 210, w: 480, h: 280, ax: 150, ay: 0 }],
    water: [
      { x: 930, y: 25, w: 330, h: 175 },
      { x: 930, y: 500, w: 330, h: 175 },
    ],
    sand: [{ x: 1260, y: 250, w: 100, h: 200 }],
  }),
  hole({
    name: "Pinball Garden",
    par: 4,
    start: { x: 160, y: 150 },
    cup: { x: 1250, y: 560 },
    sand: [{ x: 380, y: 520, w: 230, h: 140 }],
    bumpers: [
      { x: 450, y: 300, r: 42, travel: 0, period: 4 },
      { x: 700, y: 170, r: 42, travel: 0, period: 4 },
      { x: 700, y: 470, r: 42, travel: 0, period: 4 },
      { x: 950, y: 320, r: 42, travel: 90, period: 5 },
      { x: 1180, y: 190, r: 42, travel: 0, period: 4 },
      { x: 1010, y: 580, r: 36, travel: 110, period: 4.5, axis: "x" },
    ],
  }),
  hole({
    name: "Final Approach",
    par: 4,
    start: { x: 160, y: 580 },
    cup: { x: 1250, y: 150 },
    walls: [
      { x: 380, y: 250, w: 36, h: 425 },
      { x: 900, y: 25, w: 36, h: 390 },
    ],
    water: [{ x: 520, y: 490, w: 280, h: 185 }],
    slopes: [{ x: 470, y: 60, w: 360, h: 170, ax: 120, ay: 0 }],
    sand: [{ x: 1110, y: 40, w: 120, h: 110 }],
    bumpers: [
      { x: 1150, y: 420, r: 40, travel: 110, period: 4, axis: "x" },
    ],
  }),
];
const inside = (p: Point, r: Rect) =>
  p.x > r.x && p.x < r.x + r.w && p.y > r.y && p.y < r.y + r.h;
export function bumperAt(b: Course["bumpers"][number], seconds: number) {
  const shift = Math.sin((seconds * 2 * Math.PI) / b.period) * b.travel;
  return b.axis === "x" ? { x: b.x + shift, y: b.y } : { x: b.x, y: b.y + shift };
}
export function validCue(p: Point, balls: Ball[]) {
  return (
    Number.isFinite(p.x) &&
    Number.isFinite(p.y) &&
    p.x >= 40 &&
    p.x <= 960 &&
    p.y >= 40 &&
    p.y <= 460 &&
    !balls.some(
      (b) => b.id !== 0 && !b.sunk && Math.hypot(b.x - p.x, b.y - p.y) < 29,
    ) &&
    !POCKETS.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < 35)
  );
}
export function rack(
  order: number[] = Array.from({ length: 15 }, (_, i) => i + 1),
): Ball[] {
  const balls: Ball[] = [{ id: 0, x: 240, y: 250, sunk: false }];
  let n = 0;
  for (let col = 0; col < 5; col++)
    for (let row = 0; row <= col; row++)
      balls.push({
        id: order[n++],
        x: 710 + col * 24.3,
        y: 250 + (row - col / 2) * 28.05,
        sunk: false,
      });
  return balls;
}
export function simulatePool(
  initial: Ball[],
  angle: number,
  power: number,
): Shot {
  const dt = 1 / 120,
    balls = initial.map((b) => ({ ...b, vx: 0, vy: 0 })),
    cue = balls.find((b) => b.id === 0)!;
  cue.vx = Math.cos(angle) * power * 14;
  cue.vy = Math.sin(angle) * power * 14;
  const frames: Frame[] = [{ t: 0, balls: initial.map((b) => ({ ...b })) }],
    pocketed: number[] = [],
    rails = new Set<number>();
  let first: number | null = null,
    railAfterContact = false,
    t = 0;
  for (let step = 1; step <= 1440; step++) {
    t = step * dt;
    for (const b of balls) {
      if (b.sunk) continue;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      const speed = Math.hypot(b.vx, b.vy);
      const f = Math.max(0, 1 - (125 * dt) / (speed || 1));
      b.vx *= f;
      b.vy *= f;
      if (POCKETS.some((p) => Math.hypot(p.x - b.x, p.y - b.y) < 25)) {
        b.sunk = true;
        b.vx = b.vy = 0;
        pocketed.push(b.id);
        continue;
      }
      let hit = false;
      if (b.x < 28) {
        b.x = 28;
        b.vx = Math.abs(b.vx) * 0.88;
        hit = true;
      }
      if (b.x > 972) {
        b.x = 972;
        b.vx = -Math.abs(b.vx) * 0.88;
        hit = true;
      }
      if (b.y < 28) {
        b.y = 28;
        b.vy = Math.abs(b.vy) * 0.88;
        hit = true;
      }
      if (b.y > 472) {
        b.y = 472;
        b.vy = -Math.abs(b.vy) * 0.88;
        hit = true;
      }
      if (hit) {
        rails.add(b.id);
        if (first !== null) railAfterContact = true;
      }
    }
    for (let i = 0; i < balls.length; i++)
      for (let j = i + 1; j < balls.length; j++) {
        const a = balls[i],
          b = balls[j];
        if (a.sunk || b.sunk) continue;
        let dx = b.x - a.x,
          dy = b.y - a.y;
        const dist = Math.hypot(dx, dy);
        if (dist >= 28 || dist < 0.0001) continue;
        dx /= dist;
        dy /= dist;
        const overlap = (28 - dist) / 2 + 0.001;
        a.x -= dx * overlap;
        a.y -= dy * overlap;
        b.x += dx * overlap;
        b.y += dy * overlap;
        const relative = (a.vx - b.vx) * dx + (a.vy - b.vy) * dy;
        if (relative <= 0) continue;
        if (first === null && (a.id === 0 || b.id === 0))
          first = a.id === 0 ? b.id : a.id;
        const impulse = relative * 0.98;
        a.vx -= impulse * dx;
        a.vy -= impulse * dy;
        b.vx += impulse * dx;
        b.vy += impulse * dy;
      }
    if (step % 6 === 0)
      frames.push({
        t: ms(t),
        balls: balls.map(({ id, x, y, sunk }) => ({ id, x: tenth(x), y: tenth(y), sunk })),
      });
    if (balls.every((b) => b.sunk || Math.hypot(b.vx, b.vy) < 3)) break;
  }
  frames.push({
    t,
    balls: balls.map(({ id, x, y, sunk }) => ({ id, x, y, sunk })),
  });
  return {
    id: 0,
    at: 0,
    duration: t,
    frames,
    pocketed,
    first,
    rails: [...rails],
    railAfterContact,
    water: false,
    holed: false,
  };
}
export function simulateGolf(
  start: Point,
  angle: number,
  power: number,
  course: Course,
  at = 0,
): Shot {
  const dt = 1 / 120,
    r = 10,
    b = {
      ...start,
      vx: Math.cos(angle) * power * 7.5,
      vy: Math.sin(angle) * power * 7.5,
    };
  let water = false,
    holed = false,
    t = 0;
  const frames: Frame[] = [{ t: 0, balls: [{ id: 0, ...start, sunk: false }] }];
  for (let step = 1; step <= 1440; step++) {
    t = step * dt;
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    if (course.water.some((area) => inside(b, area))) {
      water = true;
      frames.push({ t, balls: [{ id: 0, x: b.x, y: b.y, sunk: true }] });
      t += 0.5;
      b.x = start.x;
      b.y = start.y;
      break;
    }
    if (
      Math.hypot(b.x - course.cup.x, b.y - course.cup.y) < 17 &&
      Math.hypot(b.vx, b.vy) < 230
    ) {
      holed = true;
      b.x = course.cup.x;
      b.y = course.cup.y;
      break;
    }
    if (b.x < 25 + r) {
      b.x = 25 + r;
      b.vx = Math.abs(b.vx) * 0.75;
    }
    if (b.x > course.w - 25 - r) {
      b.x = course.w - 25 - r;
      b.vx = -Math.abs(b.vx) * 0.75;
    }
    if (b.y < 25 + r) {
      b.y = 25 + r;
      b.vy = Math.abs(b.vy) * 0.75;
    }
    if (b.y > course.h - 25 - r) {
      b.y = course.h - 25 - r;
      b.vy = -Math.abs(b.vy) * 0.75;
    }
    for (const wall of course.walls.concat(course.outside)) {
      const nearest = {
        x: Math.max(wall.x, Math.min(wall.x + wall.w, b.x)),
        y: Math.max(wall.y, Math.min(wall.y + wall.h, b.y)),
      };
      let dx = b.x - nearest.x,
        dy = b.y - nearest.y,
        dist = Math.hypot(dx, dy);
      if (dist >= r) continue;
      if (dist < 0.0001) {
        const sides = [
          { d: b.x - wall.x, x: -1, y: 0 },
          { d: wall.x + wall.w - b.x, x: 1, y: 0 },
          { d: b.y - wall.y, x: 0, y: -1 },
          { d: wall.y + wall.h - b.y, x: 0, y: 1 },
        ].sort((a, z) => a.d - z.d);
        dx = sides[0].x;
        dy = sides[0].y;
        dist = 0;
        b.x += dx * (sides[0].d + r);
        b.y += dy * (sides[0].d + r);
      } else {
        dx /= dist;
        dy /= dist;
        b.x += dx * (r - dist);
        b.y += dy * (r - dist);
      }
      const dot = b.vx * dx + b.vy * dy;
      if (dot < 0) {
        b.vx -= 1.8 * dot * dx;
        b.vy -= 1.8 * dot * dy;
      }
    }
    for (const bumper of course.bumpers) {
      const p = bumperAt(bumper, at / 1000 + t);
      let dx = b.x - p.x,
        dy = b.y - p.y,
        dist = Math.hypot(dx, dy);
      if (dist >= r + bumper.r) continue;
      if (dist < 0.001) {
        dx = 1;
        dy = 0;
        dist = 1;
      } else {
        dx /= dist;
        dy /= dist;
      }
      b.x = p.x + dx * (r + bumper.r);
      b.y = p.y + dy * (r + bumper.r);
      const dot = b.vx * dx + b.vy * dy;
      if (dot < 0) {
        b.vx -= 1.85 * dot * dx;
        b.vy -= 1.85 * dot * dy;
      }
    }
    const speed = Math.hypot(b.vx, b.vy),
      friction = course.sand.some((area) => inside(b, area)) ? 360 : 105;
    const f = Math.max(0, 1 - (friction * dt) / (speed || 1));
    b.vx *= f;
    b.vy *= f;
    if (speed > 5)
      for (const slope of course.slopes)
        if (inside(b, slope)) {
          b.vx += slope.ax * dt;
          b.vy += slope.ay * dt;
        }
    if (step % 6 === 0)
      frames.push({ t: ms(t), balls: [{ id: 0, x: tenth(b.x), y: tenth(b.y), sunk: false }] });
    if (Math.hypot(b.vx, b.vy) < 3) break;
  }
  frames.push({ t, balls: [{ id: 0, x: b.x, y: b.y, sunk: holed }] });
  return {
    id: 0,
    at,
    duration: t,
    frames,
    pocketed: [],
    first: null,
    rails: [],
    railAfterContact: false,
    water,
    holed,
  };
}
/**
 * The shot as screens need it: once its replay is over (with a margin for slow
 * clocks) the frames are dropped, since nothing samples them any more and they
 * are most of the payload.
 */
export function settledShot(shot: Shot | null, now: number): Shot | null {
  return shot && shot.frames.length && now > shot.at + shot.duration * 1000 + 1500
    ? { ...shot, frames: [] }
    : shot;
}
export function sampleShot(shot: Shot, seconds: number): Ball[] {
  const frames = shot.frames;
  let i = 0;
  while (i < frames.length - 1 && frames[i + 1].t <= seconds) i++;
  const a = frames[i],
    b = frames[Math.min(i + 1, frames.length - 1)],
    f = Math.min(1, Math.max(0, (seconds - a.t) / (b.t - a.t || 1)));
  return a.balls.map((ball, j) => ({
    ...ball,
    x: ball.x + (b.balls[j].x - ball.x) * f,
    y: ball.y + (b.balls[j].y - ball.y) * f,
    sunk: ball.sunk,
  }));
}
