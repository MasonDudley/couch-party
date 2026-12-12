import "server-only";
import { shuffle } from "@/lib/hub/kit";
import { WORD_DATA } from "./word-data";

let wordSet: Set<string> | null = null;
function getWords(): Set<string> {
  return (wordSet ??= new Set(WORD_DATA.split("\n")));
}

let prefixSet: Set<string> | null = null;
function getPrefixes(): Set<string> {
  if (prefixSet) return prefixSet;
  const set = new Set<string>();
  for (const w of getWords()) {
    if (w.length <= 10 && w.length >= 3) {
      for (let i = 1; i < w.length; i++) set.add(w.slice(0, i));
    }
  }
  prefixSet = set;
  return set;
}

export const WORDS = {
  has: (word: string) => getWords().has(word),
  get size() {
    return getWords().size;
  },
};

export const wordPoints = (n: number) =>
  n < 3 ? 0 : n < 5 ? 1 : n === 5 ? 2 : n === 6 ? 3 : n === 7 ? 5 : 8;
export function pathWord(
  board: string[],
  size: number,
  path: unknown,
): string | null {
  if (
    !Array.isArray(path) ||
    path.length < 3 ||
    path.length > 15 ||
    new Set(path).size !== path.length
  )
    return null;
  for (let i = 0; i < path.length; i++) {
    const p = path[i];
    if (!Number.isInteger(p) || p < 0 || p >= board.length) return null;
    if (
      i &&
      (Math.abs((p % size) - (path[i - 1] % size)) > 1 ||
        Math.abs(Math.floor(p / size) - Math.floor(path[i - 1] / size)) > 1)
    )
      return null;
  }
  return path
    .map((i) => board[i])
    .join("")
    .toLowerCase();
}
export function solveBoard(
  board: string[],
  size: number,
  limit = 300,
): Record<string, number[]> {
  const prefixes = getPrefixes();
  const found: Record<string, number[]> = {};
  let count = 0;
  const visit = (index: number, text: string, path: number[]) => {
    const next = text + board[index].toLowerCase();
    const steps = [...path, index];
    if (next.length >= 3 && WORDS.has(next) && !found[next]) {
      found[next] = steps;
      count++;
    }
    if (steps.length >= 10 || !prefixes.has(next) || count >= limit) return;
    const x = index % size,
      y = Math.floor(index / size);
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx,
          ny = y + dy,
          n = ny * size + nx;
        if (
          (dx || dy) &&
          nx >= 0 &&
          nx < size &&
          ny >= 0 &&
          ny < size &&
          !steps.includes(n)
        )
          visit(n, next, steps);
      }
  };
  for (let i = 0; i < board.length; i++) visit(i, "", []);
  return found;
}
const dice = [
  "AAAFRS",
  "AAEEEE",
  "AAFIRS",
  "ADENNN",
  "AEEEEM",
  "AEEGMU",
  "AEGMNN",
  "AFIRSY",
  "BJKQXZ",
  "CCENST",
  "CEIILT",
  "CEILPT",
  "CEIPST",
  "DDHNOT",
  "DHHLOR",
  "DHHNOW",
  "DHLNOR",
  "EIIITT",
  "EMOTTT",
  "ENSSSU",
  "FIPRSY",
  "GORRVW",
  "HIPRRY",
  "NOOTUW",
  "OOOTTU",
];
export function letterBoard(rand: () => number, size = 5) {
  for (let tries = 0; tries < 20; tries++) {
    const board = shuffle(
      dice.map((d) => d[Math.floor(rand() * d.length)]),
      rand,
    ).slice(0, size * size);
    const vowels = board.filter((c) => "AEIOU".includes(c)).length;
    if (vowels < 5 || vowels > 12) continue;
    const solutions = solveBoard(board, size);
    if (Object.keys(solutions).length >= 25) return { board, solutions };
  }
  const board = "STARTONEARLINESCATEDROPSON".slice(0, 25).split("");
  return { board, solutions: solveBoard(board, 5) };
}
export interface TileCheck {
  points: number;
  words: string[];
  invalid: string[];
  connected: boolean;
}
export function checkTiles(letters: string[], positions: number[]): TileCheck {
  const cells = new Map<number, string>();
  positions.forEach((p, i) => {
    if (p >= 0) cells.set(p, letters[i].toLowerCase());
  });
  const words: string[] = [],
    invalid: string[] = [];
  for (const p of cells.keys())
    for (const step of [1, 9]) {
      if (step === 1 ? p % 9 > 0 && cells.has(p - 1) : cells.has(p - 9))
        continue;
      let at = p,
        text = "";
      while (cells.has(at)) {
        text += cells.get(at);
        if (step === 1 && at % 9 === 8) break;
        at += step;
      }
      if (text.length >= 2) {
        if (WORDS.has(text)) words.push(text);
        else invalid.push(text);
      }
    }
  const seen = new Set<number>();
  const todo = cells.size ? [cells.keys().next().value!] : [];
  while (todo.length) {
    const p = todo.pop()!;
    if (seen.has(p)) continue;
    seen.add(p);
    for (const n of [
      p - 9,
      p + 9,
      ...(p % 9 ? [p - 1] : []),
      ...(p % 9 < 8 ? [p + 1] : []),
    ])
      if (cells.has(n) && !seen.has(n)) todo.push(n);
  }
  const connected = cells.size > 1 && seen.size === cells.size;
  const unique = [...new Set(words.filter((w) => w.length >= 3))];
  return {
    points:
      connected && !invalid.length
        ? unique.reduce((s, w) => s + wordPoints(w.length), 0)
        : 0,
    words: unique,
    invalid: [...new Set(invalid)],
    connected,
  };
}
export function oneApart(a: string, b: string) {
  return (
    a.length === b.length &&
    a.split("").filter((c, i) => c !== b[i]).length === 1
  );
}
export function shortestLadder(start: string, goal: string): string[] {
  const queue = [[start]],
    seen = new Set([start]);
  for (let i = 0; i < queue.length && i < 12000; i++) {
    const chain = queue[i],
      last = chain[chain.length - 1];
    if (last === goal) return chain;
    if (chain.length > 8) continue;
    for (let pos = 0; pos < last.length; pos++)
      for (const c of "abcdefghijklmnopqrstuvwxyz") {
        const word = last.slice(0, pos) + c + last.slice(pos + 1);
        if (!seen.has(word) && WORDS.has(word)) {
          seen.add(word);
          queue.push([...chain, word]);
        }
      }
  }
  return [];
}
