import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/server", () => ({ after: (fn: () => unknown) => fn() }));

import { createRoom } from "@/lib/server/rooms";
import { resetMemoryStore } from "@/lib/server/store";
import * as roomRoute from "@/app/api/rooms/[code]/route";

const env = { ...process.env };

beforeEach(() => {
  for (const k of ["SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"]) {
    delete process.env[k];
  }
  resetMemoryStore();
});

afterEach(() => {
  process.env = { ...env };
  vi.restoreAllMocks();
});

describe("P1-A server & CSS regressions", () => {
  it("P1-3: HEAD /api/rooms/[code] reports 200 for an existing room and 404 for an unknown code", async () => {
    const head = (roomRoute as { HEAD?: (req: Request, ctx: { params: Promise<{ code: string }> }) => Promise<Response> }).HEAD;
    expect(typeof head).toBe("function");

    const created = await createRoom({ ip: "p1-3-test", houseKey: null });
    const found = await head!(
      new Request(`http://localhost/api/rooms/${created.code}`, { method: "HEAD" }),
      { params: Promise.resolve({ code: created.code.toLowerCase() }) },
    );
    expect(found.status).toBe(200);

    const missing = await head!(
      new Request("http://localhost/api/rooms/WXYZ", { method: "HEAD" }),
      { params: Promise.resolve({ code: "WXYZ" }) },
    );
    expect(missing.status).toBe(404);
  });

  it("P1-6: QuickSort up/down arrows and drag handle in globals.css meet the 44px mobile touch target minimum", () => {
    const css = readFileSync(resolve(process.cwd(), "src/app/globals.css"), "utf8");

    const btnMatch = css.match(/\.sort-row\s+div\s+button\s*\{([^}]+)\}/);
    expect(btnMatch).not.toBeNull();
    const btnDecl = btnMatch![1];
    const btnWidth = btnDecl.match(/(?:^|;)\s*(?:min-)?width\s*:\s*(\d+)px/);
    const btnHeight = btnDecl.match(/(?:^|;)\s*(?:min-)?height\s*:\s*(\d+)px/);
    expect(Number(btnWidth?.[1] ?? 0)).toBeGreaterThanOrEqual(44);
    expect(Number(btnHeight?.[1] ?? 0)).toBeGreaterThanOrEqual(44);

    const handleMatch = css.match(/\.sort-handle\s*\{([^}]+)\}/);
    expect(handleMatch).not.toBeNull();
    const handleDecl = handleMatch![1];
    const handleWidth = handleDecl.match(/(?:^|;)\s*(?:min-)?width\s*:\s*(\d+)px/);
    expect(Number(handleWidth?.[1] ?? 0)).toBeGreaterThanOrEqual(44);
  });
});
