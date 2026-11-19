// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeRoom } from "./helpers";

const ROOT = process.cwd();
const readSrc = (rel: string) => readFileSync(join(ROOT, rel), "utf8");

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.doUnmock("qrcode");
  vi.doUnmock("@/games/thinkalike/screens");
  vi.resetModules();
});

describe("P1-C cross-review Fix 1: Embedded TV virtual viewport (--tv-vw / --tv-vh)", () => {
  const TV_COMPONENT_FILES = [
    "src/components/TvScreen.tsx",
    "src/components/recap.tsx",
    "src/components/ui.tsx",
    "src/games/sway/Tv.tsx",
    "src/games/sway/Crowd.tsx",
    "src/games/arcade/screens.tsx",
    "src/games/rounds/screens.tsx",
    "src/games/doodle/screens.tsx",
    "src/games/thinkalike/screens.tsx",
    "src/games/twotruths/screens.tsx",
    "src/games/mafia/screens.tsx",
    "src/games/sports/screens.tsx",
  ];

  it("uses zero raw vw/vh units or Tailwind responsive breakpoint variants (sm:/md:/lg:/xl:/2xl:) in any TV-side component", () => {
    // Matches raw vw/vh (e.g. 4.4vw, 26vh, 15vw) while allowing phone-only svh/dvh.
    const rawViewportUnit = /(?<![a-zA-Z-])\d+(?:\.\d+)?(?:vw|vh)\b/g;
    // Matches Tailwind window-width breakpoint variants (sm:, md:, lg:, xl:, 2xl:, max-*:),
    // which leak outer viewport widths into the 1024x640 .embedded-tv stage.
    const responsiveVariant = /(?<![a-zA-Z0-9_-])(?:max-)?(?:sm|md|lg|xl|2xl):[a-zA-Z0-9_\[!-][^\s"'`}]*/g;
    const violations: string[] = [];

    for (const file of TV_COMPONENT_FILES) {
      const lines = readSrc(file).split("\n");
      lines.forEach((line, idx) => {
        const unitMatches = line.match(rawViewportUnit);
        if (unitMatches) {
          violations.push(`${file}:${idx + 1} -> ${unitMatches.join(", ")}`);
        }
        const bpMatches = line.match(responsiveVariant);
        if (bpMatches) {
          violations.push(`${file}:${idx + 1} -> ${bpMatches.join(", ")}`);
        }
      });
    }

    expect(violations).toEqual([]);
  });

  it("defines --tv-vw / --tv-vh on :root, overrides to 10.24px / 6.4px on .embedded-tv, and converts all TV CSS rules", () => {
    const css = readSrc("src/app/globals.css");

    // :root defines virtual TV viewport units
    const rootBlock = css.match(/:root\s*\{[^}]*\}/)?.[0] ?? "";
    expect(rootBlock).toContain("--tv-vw: 1vw;");
    expect(rootBlock).toContain("--tv-vh: 1vh;");

    // .embedded-tv pins them to the 1024x640 virtual viewport
    const embeddedBlock = css.match(/\.embedded-tv\s*\{[^}]*\}/)?.[0] ?? "";
    expect(embeddedBlock).toContain("--tv-vw: 10.24px;");
    expect(embeddedBlock).toContain("--tv-vh: 6.4px;");

    // Previously missed TV letter-cell rules must use --tv-vh
    expect(css).toMatch(/\.tv-letter-board\s+\.letter-cell\s*\{[^}]*var\(--tv-vh\)/);
    expect(css).toMatch(/\.tv-answer-board\s+\.letter-cell\s*\{[^}]*var\(--tv-vh\)/);

    // Highlight tile grid expands to 3 cols on wide standalone TVs (>= 96rem)
    // but stays pinned to 2 cols inside the 1024px .embedded-tv stage
    expect(css).toMatch(
      /@media\s*\(min-width:\s*96rem\)\s*\{[\s\S]*?\.tv-tiles\s*\{[^}]*grid-template-columns:\s*repeat\(3,\s*minmax\(0,\s*1fr\)\)/,
    );
    expect(css).toMatch(
      /\.embedded-tv\s+\.tv-tiles\s*\{[^}]*grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/,
    );

    // No raw vw/vh in TV-side CSS rules (only :root defaults and phone-only .letter-cell/.tile-cell)
    const allowedRawLines = [
      /--tv-vw:\s*1vw;/,
      /--tv-vh:\s*1vh;/,
      /^\.letter-cell\s*\{/,
      /^\.tile-cell\s*\{/,
    ];
    const rawViewportUnit = /(?<![a-zA-Z-])\d+(?:\.\d+)?(?:vw|vh)\b/g;
    const cssViolations: string[] = [];
    css.split("\n").forEach((line, idx) => {
      if (allowedRawLines.some((re) => re.test(line.trim()))) return;
      const matches = line.match(rawViewportUnit);
      if (matches) {
        cssViolations.push(`src/app/globals.css:${idx + 1} -> ${matches.join(", ")}`);
      }
    });
    expect(cssViolations).toEqual([]);
  });
});

describe("P1-C cross-review Fix 2: Lazy-chunk load failure resilience", () => {
  it("retries transient chunk load failures and resolves when a retry succeeds", async () => {
    const mod = await import("@/games/screens");
    const retryImport = (mod as { retryImport?: <T>(fn: () => Promise<T>, retries?: number, delayMs?: number) => Promise<T> })
      .retryImport;
    expect(retryImport).toBeTypeOf("function");

    let calls = 0;
    const result = await retryImport!(
      async () => {
        calls++;
        if (calls < 3) throw new Error("ChunkLoadError");
        return "loaded-screen";
      },
      2,
      5,
    );
    expect(result).toBe("loaded-screen");
    expect(calls).toBe(3);

    let failCalls = 0;
    await expect(
      retryImport!(
        async () => {
          failCalls++;
          throw new Error("ChunkLoadError permanent");
        },
        2,
        5,
      ),
    ).rejects.toThrow("ChunkLoadError permanent");
    expect(failCalls).toBe(3);
  });

  it("shows 'Couldn't load this game' and a Reload button inside ErrorBoundary when Tv, Phone, or Settings chunk fails to load", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.resetModules();
    vi.doMock("@/games/thinkalike/screens", () => {
      throw new Error("ChunkLoadError: Loading chunk thinkalike failed.");
    });

    const { SCREENS } = await import("@/games/screens");
    const r = makeRoom(3, (h) => {
      h.selectedGame = "thinkalike";
    });
    r.act("p0", { type: "startGame" });
    const hub = { ...r.view("p0"), code: "ABCD" };

    // 1. Tv screen failure stays contained inside its error boundary
    await act(async () => {
      root.render(
        createElement(
          "div",
          null,
          createElement("header", null, "Room ABCD"),
          createElement(SCREENS.thinkalike!.Tv, {
            hub,
            game: hub.game!.view as never,
            seconds: 30,
            paused: false,
          }),
        ),
      );
    });
    // Wait for retryImport backoff (200ms + 400ms) to finish and trigger the error boundary
    await act(async () => {
      await new Promise((res) => setTimeout(res, 750));
    });

    expect(container.querySelector("header")?.textContent).toBe("Room ABCD");
    const tvAlert = container.querySelector('[role="alert"]');
    expect(tvAlert).not.toBeNull();
    expect(tvAlert!.textContent).toContain("Couldn't load this game");
    const tvReloadBtn = [...tvAlert!.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Reload");
    expect(tvReloadBtn).toBeDefined();

    // 2. Phone screen failure stays contained inside its error boundary
    await act(async () => {
      root.render(
        createElement(
          "div",
          null,
          createElement("header", null, "Phone ABCD"),
          createElement(SCREENS.thinkalike!.Phone, {
            hub,
            game: hub.game!.view as never,
            sendGame: async () => true,
            seconds: 30,
          }),
        ),
      );
    });
    await act(async () => {
      await new Promise((res) => setTimeout(res, 750));
    });

    expect(container.querySelector("header")?.textContent).toBe("Phone ABCD");
    const phoneAlert = container.querySelector('[role="alert"]');
    expect(phoneAlert).not.toBeNull();
    expect(phoneAlert!.textContent).toContain("Couldn't load this game");
    const phoneReloadBtn = [...phoneAlert!.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Reload");
    expect(phoneReloadBtn).toBeDefined();

    // 3. Settings chunk failure stays contained inside its compact error boundary
    await act(async () => {
      root.render(
        createElement(
          "div",
          null,
          createElement("header", null, "Lobby ABCD"),
          createElement(SCREENS.thinkalike!.Settings!, {
            hub,
            settings: hub.settings,
            sendHub: async () => true,
          }),
        ),
      );
    });
    await act(async () => {
      await new Promise((res) => setTimeout(res, 750));
    });

    expect(container.querySelector("header")?.textContent).toBe("Lobby ABCD");
    const settingsAlert = container.querySelector('[role="alert"]');
    expect(settingsAlert).not.toBeNull();
    expect(settingsAlert!.textContent).toContain("Couldn't load this game");
    const settingsReloadBtn = [...settingsAlert!.querySelectorAll("button")].find(
      (b) => b.textContent?.trim() === "Reload",
    );
    expect(settingsReloadBtn).toBeDefined();
  });

  it("auto-focuses Reload on the full-size error screen and uses a non-network message for ordinary render bugs", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { ScreenErrorBoundary } = await import("@/games/screens");

    function RenderCrash(): never {
      throw new TypeError("Cannot read properties of undefined (reading 'score')");
    }

    await act(async () => {
      root.render(createElement(ScreenErrorBoundary, null, createElement(RenderCrash)));
    });

    const alert = container.querySelector('[role="alert"]');
    expect(alert).not.toBeNull();
    expect(alert!.textContent).toContain("Something went wrong");
    expect(alert!.textContent).not.toContain("Couldn't load this game");
    expect(alert!.textContent).not.toContain("connection may have dropped");
    const reloadBtn = [...alert!.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Reload");
    expect(reloadBtn).toBeDefined();
    expect(document.activeElement).toBe(reloadBtn);

    function ChunkCrash(): never {
      const err = new Error("Loading chunk 42 failed");
      err.name = "ChunkLoadError";
      throw err;
    }

    await act(async () => {
      root.render(
        createElement("div", { key: "chunk" }, createElement(ScreenErrorBoundary, null, createElement(ChunkCrash))),
      );
    });

    const chunkAlert = container.querySelector('[role="alert"]');
    expect(chunkAlert).not.toBeNull();
    expect(chunkAlert!.textContent).toContain("Couldn't load this game");
    expect(chunkAlert!.textContent).toContain("connection may have dropped");
  });

  it("shows a readable join URL fallback and retry button instead of a blank QR square when qrcode import fails", async () => {
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => unhandled.push(reason);
    process.on("unhandledRejection", onUnhandled);

    try {
      let shouldFail = true;
      vi.resetModules();
      vi.doMock("qrcode", () => ({
        default: {
          toString: vi.fn(async () => {
            if (shouldFail) throw new Error("ChunkLoadError: qrcode");
            return '<svg data-testid="qr-ok"></svg>';
          }),
        },
      }));

      const { QR } = await import("@/components/ui");
      await act(async () => {
        root.render(createElement(QR, { value: "https://couchparty.example/play/WXYZ", size: 220 }));
      });
      await act(async () => {
        await new Promise((res) => setTimeout(res, 30));
      });

      expect(unhandled).toEqual([]);
      // Must NOT leave a blank square claiming to be a QR code to screen readers
      expect(container.querySelector('[role="img"][aria-label^="QR code to join"]')).toBeNull();
      // Must render the fallback join URL as readable text + retry action
      const fallback = container.querySelector('[role="status"]');
      expect(fallback).not.toBeNull();
      expect(fallback!.textContent).toContain("couchparty.example/play/WXYZ");
      const retryBtn = [...fallback!.querySelectorAll("button")].find((b) => /retry/i.test(b.textContent ?? ""));
      expect(retryBtn).toBeDefined();

      // Clicking retry recovers once the qrcode module succeeds
      shouldFail = false;
      await act(async () => {
        retryBtn!.click();
      });
      await act(async () => {
        await new Promise((res) => setTimeout(res, 30));
      });

      const qrImg = container.querySelector('[role="img"][aria-label="QR code to join at https://couchparty.example/play/WXYZ"]');
      expect(qrImg).not.toBeNull();
      expect(qrImg!.querySelector('[data-testid="qr-ok"]')).not.toBeNull();
    } finally {
      process.off("unhandledRejection", onUnhandled);
    }
  });
});
