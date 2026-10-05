// QA/bot helper: plans using only the public course and that player's own ball.
import { simulateGolf } from "../src/games/sports/physics.ts";
export function planGolf(ball, course, at = 0) {
  const step = 30,
    cols = Math.floor(((course.w ?? 900) - 70) / step) + 1,
    rows = Math.floor(((course.h ?? 500) - 70) / step) + 1,
    point = (i) => ({
      x: 35 + (i % cols) * step,
      y: 35 + Math.floor(i / cols) * step,
    });
  const inside = (p, r) =>
    p.x > r.x - 12 &&
    p.x < r.x + r.w + 12 &&
    p.y > r.y - 12 &&
    p.y < r.y + r.h + 12;
  const blocked = Array.from({ length: cols * rows }, (_, i) => {
    const p = point(i);
    return (
      [...course.walls, ...(course.outside ?? []), ...course.water].some((r) =>
        inside(p, r),
      ) ||
      course.bumpers.some(
        (b) => !b.travel && Math.hypot(p.x - b.x, p.y - b.y) < b.r + 12,
      )
    );
  });
  const index = (p) =>
    Math.max(0, Math.min(rows - 1, Math.round((p.y - 35) / step))) * cols +
    Math.max(0, Math.min(cols - 1, Math.round((p.x - 35) / step)));
  const costs = Array(cols * rows).fill(Infinity),
    goal = index(course.cup),
    queue = [goal];
  costs[goal] = 0;
  for (let q = 0; q < queue.length; q++) {
    const i = queue[q],
      x = i % cols,
      y = Math.floor(i / cols);
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
      [1, 1],
      [1, -1],
      [-1, 1],
      [-1, -1],
    ]) {
      const xx = x + dx,
        yy = y + dy,
        n = yy * cols + xx;
      if (
        xx < 0 ||
        xx >= cols ||
        yy < 0 ||
        yy >= rows ||
        blocked[n] ||
        costs[n] !== Infinity
      )
        continue;
      if (dx && dy && (blocked[y * cols + xx] || blocked[yy * cols + x]))
        continue;
      costs[n] = costs[i] + 1;
      queue.push(n);
    }
  }
  let best = { angle: 0, power: 10, score: Infinity };
  const direct = Math.atan2(course.cup.y - ball.y, course.cup.x - ball.x);
  for (const angle of [
    direct,
    ...Array.from({ length: 72 }, (_, i) => (i * Math.PI) / 36 - Math.PI),
  ])
    for (const power of [8, 15, 22, 30, 40, 50, 60, 70, 85, 100]) {
      const result = simulateGolf(ball, angle, power, course, at),
        end = result.frames.at(-1).balls[0];
      if (result.holed) return { angle, power };
      if (result.water) continue;
      const n = index(end),
        p = point(n);
      const score =
        costs[n] * step +
        Math.hypot(p.x - end.x, p.y - end.y) * 0.3 +
        Math.hypot(course.cup.x - end.x, course.cup.y - end.y) * 0.03;
      if (score < best.score) best = { angle, power, score };
    }
  return { angle: best.angle, power: best.power };
}
