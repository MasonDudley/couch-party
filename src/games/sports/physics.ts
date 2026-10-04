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
  start: Point;
  cup: Point;
  walls: Rect[];
  water: Rect[];
  sand: Rect[];
  slopes: (Rect & { ax: number; ay: number })[];
  bumpers: (Point & { r: number; travel: number; period: number })[];
}
export const COURSES: Course[] = [
  {
    name: "First Putt",
    par: 2,
    start: { x: 130, y: 250 },
    cup: { x: 760, y: 250 },
    walls: [],
    water: [],
    sand: [],
    slopes: [],
    bumpers: [],
  },
  {
    name: "Bank Holiday",
    par: 3,
    start: { x: 130, y: 340 },
    cup: { x: 760, y: 150 },
    walls: [{ x: 420, y: 190, w: 35, h: 280 }],
    water: [],
    sand: [],
    slopes: [],
    bumpers: [],
  },
  {
    name: "The Island",
    par: 3,
    start: { x: 110, y: 250 },
    cup: { x: 790, y: 250 },
    walls: [],
    water: [
      { x: 400, y: 25, w: 120, h: 150 },
      { x: 400, y: 325, w: 120, h: 150 },
    ],
    sand: [],
    slopes: [],
    bumpers: [],
  },
  {
    name: "Sand Trap",
    par: 3,
    start: { x: 110, y: 360 },
    cup: { x: 780, y: 140 },
    walls: [{ x: 330, y: 300, w: 220, h: 30 }],
    water: [],
    sand: [{ x: 390, y: 90, w: 170, h: 180 }],
    slopes: [],
    bumpers: [],
  },
  {
    name: "Moving Day",
    par: 3,
    start: { x: 100, y: 250 },
    cup: { x: 795, y: 250 },
    walls: [],
    water: [],
    sand: [],
    slopes: [],
    bumpers: [{ x: 445, y: 250, r: 38, travel: 150, period: 4 }],
  },
  {
    name: "Switchback",
    par: 4,
    start: { x: 105, y: 90 },
    cup: { x: 790, y: 400 },
    walls: [
      { x: 300, y: 25, w: 30, h: 300 },
      { x: 590, y: 175, w: 30, h: 300 },
    ],
    water: [],
    sand: [],
    slopes: [],
    bumpers: [],
  },
  {
    name: "Downhill Run",
    par: 3,
    start: { x: 110, y: 250 },
    cup: { x: 785, y: 250 },
    walls: [],
    water: [
      { x: 620, y: 25, w: 220, h: 115 },
      { x: 620, y: 360, w: 220, h: 115 },
    ],
    sand: [{ x: 710, y: 185, w: 130, h: 130 }],
    slopes: [{ x: 320, y: 180, w: 280, h: 140, ax: 130, ay: 0 }],
    bumpers: [],
  },
  {
    name: "Pinball Garden",
    par: 4,
    start: { x: 100, y: 100 },
    cup: { x: 800, y: 400 },
    walls: [],
    water: [],
    sand: [{ x: 370, y: 350, w: 150, h: 100 }],
    slopes: [],
    bumpers: [
      { x: 310, y: 210, r: 42, travel: 0, period: 4 },
      { x: 520, y: 260, r: 42, travel: 85, period: 5 },
      { x: 680, y: 130, r: 42, travel: 0, period: 4 },
    ],
  },
  {
    name: "Final Approach",
    par: 4,
    start: { x: 100, y: 400 },
    cup: { x: 795, y: 100 },
    walls: [
      { x: 250, y: 180, w: 30, h: 290 },
      { x: 490, y: 25, w: 30, h: 290 },
      { x: 690, y: 240, w: 30, h: 230 },
    ],
    water: [{ x: 530, y: 340, w: 120, h: 135 }],
    sand: [{ x: 730, y: 45, w: 110, h: 110 }],
    slopes: [],
    bumpers: [],
  },
];
const inside = (p: Point, r: Rect) =>
  p.x > r.x && p.x < r.x + r.w && p.y > r.y && p.y < r.y + r.h;
export function bumperAt(b: Course["bumpers"][number], seconds: number) {
  return {
    x: b.x,
    y: b.y + Math.sin((seconds * 2 * Math.PI) / b.period) * b.travel,
  };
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
        t,
        balls: balls.map(({ id, x, y, sunk }) => ({ id, x, y, sunk })),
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
    if (b.x > 875 - r) {
      b.x = 875 - r;
      b.vx = -Math.abs(b.vx) * 0.75;
    }
    if (b.y < 25 + r) {
      b.y = 25 + r;
      b.vy = Math.abs(b.vy) * 0.75;
    }
    if (b.y > 475 - r) {
      b.y = 475 - r;
      b.vy = -Math.abs(b.vy) * 0.75;
    }
    for (const wall of course.walls) {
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
      frames.push({ t, balls: [{ id: 0, x: b.x, y: b.y, sunk: false }] });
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
