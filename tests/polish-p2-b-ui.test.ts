// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DrawingPad } from "@/components/drawing";
import type { Stroke } from "@/games/doodle/module";

let root: Root;
let container: HTMLDivElement;

class MockResizeObserver {
  private cb: ResizeObserverCallback;
  constructor(cb: ResizeObserverCallback) {
    this.cb = cb;
  }
  observe(target: Element) {
    this.cb(
      [
        {
          target,
          contentRect: {
            width: 600,
            height: 400,
            top: 0,
            left: 0,
            right: 600,
            bottom: 400,
            x: 0,
            y: 0,
            toJSON: () => ({}),
          },
          borderBoxSize: [],
          contentBoxSize: [],
          devicePixelContentBoxSize: [],
        } as unknown as ResizeObserverEntry,
      ],
      this as unknown as ResizeObserver,
    );
  }
  unobserve() {}
  disconnect() {}
}

function mockSvgGeometry(svg: SVGSVGElement) {
  Object.defineProperty(svg, "getBoundingClientRect", {
    configurable: true,
    value: () => ({
      left: 0,
      top: 0,
      width: 600,
      height: 400,
      right: 600,
      bottom: 400,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    }),
  });
  Object.defineProperty(svg, "setPointerCapture", {
    configurable: true,
    value: vi.fn(),
  });
}

function pointerEvent(type: string, opts: { pointerId: number; clientX: number; clientY: number }) {
  const Ev = typeof PointerEvent !== "undefined" ? PointerEvent : MouseEvent;
  const ev = new Ev(type, {
    bubbles: true,
    cancelable: true,
    clientX: opts.clientX,
    clientY: opts.clientY,
  });
  Object.defineProperty(ev, "pointerId", { value: opts.pointerId });
  return ev;
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("ResizeObserver", MockResizeObserver);
  localStorage.clear();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("P2-6: DrawingPad performance and clear minimize control", () => {
  it("does not re-render completed SVG strokes on pointermove or timer ticks", async () => {
    const draftKey = "test.p2b.perf";
    const initialStrokes: Stroke[] = [
      { color: "#20242f", width: 5, points: [[0.1, 0.1], [0.2, 0.2], [0.3, 0.25]] },
      { color: "#ed476f", width: 5, points: [[0.4, 0.1], [0.5, 0.3], [0.6, 0.4]] },
      { color: "#3f6fe0", width: 12, points: [[0.7, 0.2], [0.8, 0.5], [0.85, 0.6]] },
    ];
    localStorage.setItem(draftKey, JSON.stringify({ aspect: 1.5, strokes: initialStrokes }));

    // Wrap JSON.parse for initial draft load so we can count every time a completed
    // stroke's points array is read during rendering.
    let completedPointsReads = 0;
    const realParse = JSON.parse;
    const parseSpy = vi.spyOn(JSON, "parse").mockImplementation((text, reviver) => {
      const parsed = realParse(text, reviver);
      if (parsed && typeof parsed === "object" && Array.isArray(parsed.strokes)) {
        parsed.strokes = parsed.strokes.map((s: Stroke) => {
          const pts = s.points;
          const instrumented: Stroke = { color: s.color, width: s.width, points: pts };
          Object.defineProperty(instrumented, "points", {
            enumerable: true,
            get() {
              completedPointsReads++;
              return pts;
            },
          });
          return instrumented;
        });
      }
      return parsed;
    });

    await act(async () =>
      root.render(
        createElement(DrawingPad, {
          draftKey,
          prompt: "A skateboard",
          seconds: 30,
          paused: false,
          onSubmit: async () => true,
        }),
      ),
    );
    parseSpy.mockRestore();

    const svg = container.querySelector('svg[aria-label="Draw here with your finger"]') as SVGSVGElement;
    expect(svg).not.toBeNull();
    mockSvgGeometry(svg);
    expect(svg.querySelectorAll("path")).toHaveLength(3);
    expect(completedPointsReads).toBeGreaterThan(0);

    // Reset read count after initial mount.
    completedPointsReads = 0;

    // Start a 4th stroke and move across 15 points.
    await act(async () => {
      svg.dispatchEvent(pointerEvent("pointerdown", { pointerId: 1, clientX: 60, clientY: 60 }));
    });
    for (let i = 1; i <= 15; i++) {
      await act(async () => {
        svg.dispatchEvent(
          pointerEvent("pointermove", { pointerId: 1, clientX: 60 + i * 20, clientY: 60 + i * 10 }),
        );
      });
    }

    // Active stroke should be rendered alongside the 3 completed strokes, with all 16 points.
    const pathsDuringDrag = svg.querySelectorAll("path");
    expect(pathsDuringDrag).toHaveLength(4);
    const activeD = pathsDuringDrag[3].getAttribute("d") ?? "";
    expect(activeD.split(" ")).toHaveLength(16);

    // Completed strokes must NOT have been re-rendered during pointerdown/pointermove.
    expect(completedPointsReads).toBe(0);

    // Timer ticks (seconds prop updates) must also keep completed strokes stable.
    await act(async () =>
      root.render(
        createElement(DrawingPad, {
          draftKey,
          prompt: "A skateboard",
          seconds: 29,
          paused: false,
          onSubmit: async () => true,
        }),
      ),
    );
    expect(completedPointsReads).toBe(0);

    // Finish the stroke and verify all 4 strokes are persisted identically.
    await act(async () => {
      svg.dispatchEvent(pointerEvent("pointerup", { pointerId: 1, clientX: 360, clientY: 210 }));
    });
    expect(svg.querySelectorAll("path")).toHaveLength(4);
    const saved = realParse(localStorage.getItem(draftKey) ?? "null") as { aspect: number; strokes: Stroke[] };
    expect(saved.aspect).toBe(1.5);
    expect(saved.strokes).toHaveLength(4);
    expect(saved.strokes[3].points).toHaveLength(16);
  });

  it("labels the minimize button clearly instead of a cryptic bare triangle", async () => {
    const draftKey = "test.p2b.minimize";
    await act(async () =>
      root.render(
        createElement(DrawingPad, {
          draftKey,
          prompt: "A penguin",
          seconds: 40,
          paused: false,
          onSubmit: async () => true,
        }),
      ),
    );

    const header = container.querySelector('[aria-label="Whiteboard"] > div:first-child')!;
    const headerButton = header.querySelector("button") as HTMLButtonElement;
    expect(headerButton).not.toBeNull();
    // Visible text must explain what the button does, not just a bare "▾".
    expect(headerButton.textContent?.trim()).toMatch(/minimize/i);
    expect(headerButton.getAttribute("aria-label")).toMatch(/minimize/i);

    // Clicking it minimizes the whiteboard and lets the user return.
    await act(async () => headerButton.click());
    expect(container.querySelector('[aria-label="Whiteboard"]')).toBeNull();
    const returnBtn = [...container.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("Back to the whiteboard"),
    );
    expect(returnBtn).toBeDefined();
    await act(async () => returnBtn!.click());
    expect(container.querySelector('[aria-label="Whiteboard"]')).not.toBeNull();
  });

  it("preserves drawing, undo, clear, submit, and auto-submit mid-stroke behavior", async () => {
    const draftKey = "test.p2b.behavior";
    const onSubmit = vi.fn(async () => true);

    await act(async () =>
      root.render(
        createElement(DrawingPad, {
          draftKey,
          prompt: "A rocket",
          seconds: 30,
          paused: false,
          onSubmit,
        }),
      ),
    );

    const svg = container.querySelector('svg[aria-label="Draw here with your finger"]') as SVGSVGElement;
    mockSvgGeometry(svg);

    // Draw stroke 1 (single tap -> circle).
    await act(async () => {
      svg.dispatchEvent(pointerEvent("pointerdown", { pointerId: 1, clientX: 120, clientY: 120 }));
      svg.dispatchEvent(pointerEvent("pointerup", { pointerId: 1, clientX: 120, clientY: 120 }));
    });
    expect(svg.querySelectorAll("circle")).toHaveLength(1);

    // Draw stroke 2 (multi-point -> path).
    await act(async () => {
      svg.dispatchEvent(pointerEvent("pointerdown", { pointerId: 2, clientX: 150, clientY: 150 }));
      svg.dispatchEvent(pointerEvent("pointermove", { pointerId: 2, clientX: 240, clientY: 200 }));
      svg.dispatchEvent(pointerEvent("pointerup", { pointerId: 2, clientX: 240, clientY: 200 }));
    });
    expect(svg.querySelectorAll("circle")).toHaveLength(1);
    expect(svg.querySelectorAll("path")).toHaveLength(1);

    // Undo removes stroke 2.
    const undoBtn = [...container.querySelectorAll("button")].find((b) => b.textContent?.includes("Undo"))!;
    await act(async () => undoBtn.click());
    expect(svg.querySelectorAll("circle")).toHaveLength(1);
    expect(svg.querySelectorAll("path")).toHaveLength(0);

    // Clear removes remaining stroke and resets draft.
    const clearBtn = [...container.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Clear")!;
    await act(async () => clearBtn.click());
    expect(svg.querySelectorAll("circle")).toHaveLength(0);
    expect(JSON.parse(localStorage.getItem(draftKey) ?? "null")).toEqual({ aspect: null, strokes: [] });

    // Start a stroke without releasing and let the timer hit 1s (auto-submit).
    await act(async () => {
      svg.dispatchEvent(pointerEvent("pointerdown", { pointerId: 3, clientX: 180, clientY: 100 }));
      svg.dispatchEvent(pointerEvent("pointermove", { pointerId: 3, clientX: 300, clientY: 200 }));
    });
    await act(async () =>
      root.render(
        createElement(DrawingPad, {
          draftKey,
          prompt: "A rocket",
          seconds: 1,
          paused: false,
          onSubmit,
        }),
      ),
    );
    expect(onSubmit).toHaveBeenCalledTimes(1);
    const [submittedStrokes, submittedAspect] = onSubmit.mock.calls[0] as unknown as [Stroke[], number];
    expect(submittedStrokes).toHaveLength(1);
    expect(submittedStrokes[0].points).toHaveLength(2);
    expect(submittedAspect).toBe(1.5);
    expect(localStorage.getItem(draftKey)).toBeNull();
  });

  it("does not extend the previous stroke when moving after Undo mid-stroke", async () => {
    const draftKey = "test.p2b.midstroke-undo";
    await act(async () =>
      root.render(
        createElement(DrawingPad, {
          draftKey,
          prompt: "A castle",
          seconds: 30,
          paused: false,
          onSubmit: async () => true,
        }),
      ),
    );

    const svg = container.querySelector('svg[aria-label="Draw here with your finger"]') as SVGSVGElement;
    mockSvgGeometry(svg);

    // Complete stroke 1 (two points -> one path).
    await act(async () => {
      svg.dispatchEvent(pointerEvent("pointerdown", { pointerId: 1, clientX: 60, clientY: 80 }));
      svg.dispatchEvent(pointerEvent("pointermove", { pointerId: 1, clientX: 180, clientY: 120 }));
      svg.dispatchEvent(pointerEvent("pointerup", { pointerId: 1, clientX: 180, clientY: 120 }));
    });
    expect(svg.querySelectorAll("path")).toHaveLength(1);
    const stroke1PathBefore = svg.querySelector("path")!.getAttribute("d");

    // Start stroke 2 without releasing pointer 2.
    await act(async () => {
      svg.dispatchEvent(pointerEvent("pointerdown", { pointerId: 2, clientX: 240, clientY: 160 }));
      svg.dispatchEvent(pointerEvent("pointermove", { pointerId: 2, clientX: 300, clientY: 200 }));
    });
    expect(svg.querySelectorAll("path")).toHaveLength(2);

    // Trigger Undo while pointer 2 is still down.
    const undoBtn = [...container.querySelectorAll("button")].find((b) => b.textContent?.includes("Undo"))!;
    await act(async () => undoBtn.click());
    expect(svg.querySelectorAll("path")).toHaveLength(1);
    expect(svg.querySelector("path")!.getAttribute("d")).toBe(stroke1PathBefore);

    // Continued movement and release from pointer 2 must not extend stroke 1 or revive stroke 2.
    await act(async () => {
      svg.dispatchEvent(pointerEvent("pointermove", { pointerId: 2, clientX: 420, clientY: 280 }));
      svg.dispatchEvent(pointerEvent("pointermove", { pointerId: 2, clientX: 480, clientY: 320 }));
      svg.dispatchEvent(pointerEvent("pointerup", { pointerId: 2, clientX: 480, clientY: 320 }));
    });
    expect(svg.querySelectorAll("path")).toHaveLength(1);
    expect(svg.querySelector("path")!.getAttribute("d")).toBe(stroke1PathBefore);

    const saved = JSON.parse(localStorage.getItem(draftKey) ?? "null") as { aspect: number; strokes: Stroke[] };
    expect(saved.strokes).toHaveLength(1);
    expect(saved.strokes[0].points).toHaveLength(2);
  });
});
