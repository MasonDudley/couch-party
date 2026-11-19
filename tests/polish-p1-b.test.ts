import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { MafiaView, State as MafiaState } from "@/games/mafia/module";
import type { State as RoundState } from "@/games/rounds/module";
import { makeRoom } from "./helpers";

vi.mock("next/font/google", () => ({
  Bricolage_Grotesque: () => ({ variable: "--font-display" }),
  Inter: () => ({ variable: "--font-body" }),
}));
vi.mock("@/app/globals.css", () => ({}));

import { metadata as rootMetadata } from "@/app/layout";

function pngDimensions(buf: Buffer): { width: number; height: number } {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  expect(buf.subarray(0, 8).equals(sig)).toBe(true);
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
  };
}

describe("P1-9: Close Call server supports 1-chip auto-submitted bets on timeout", () => {
  it("accepts a 1-chip bet and pays 1x odds while still rejecting 3-chip overspends", () => {
    const r = makeRoom(3, (h) => {
      h.selectedGame = "closecall";
    });
    r.act("p0", { type: "startGame" });
    const st = () => r.state<RoundState>();
    st().item.answer = 100;
    for (const [i, text] of ["90", "110", "50"].entries()) {
      r.game(`p${i}`, { type: "answer", text, phaseId: st().phaseId });
    }
    expect(st().phase).toBe("bet");
    const opt90 = st().options.find((o) => o.number === 90)!;

    // 1-chip bet (placed before timeout) is accepted and scored accurately.
    r.game("p0", {
      type: "bet",
      bets: [{ option: opt90.id, stake: 1 }],
      phaseId: st().phaseId,
    });
    expect(st().bets.p0).toEqual([{ option: opt90.id, stake: 1 }]);

    // 3 chips is still rejected.
    expect(() =>
      r.game("p1", {
        type: "bet",
        bets: [{ option: opt90.id, stake: 3 }],
        phaseId: st().phaseId,
      }),
    ).toThrow(/two chips/);

    // Advance to reveal: p0 earns 1 * odds for their single placed chip.
    r.game("p0", { type: "advance", phaseId: st().phaseId });
    expect(st().phase).toBe("reveal");
    expect(st().scores.p0).toBe(opt90.odds);
  });
});

describe("P1-10: Mafia view exposes night readyCount without leaking identities", () => {
  it("tracks readyCount during night while keeping meta.doneIds null", () => {
    const r = makeRoom(5, (h) => {
      h.selectedGame = "mafia";
    });
    r.act("p0", { type: "startGame" });
    const st = () => r.state<MafiaState>();
    st().roles = {
      p0: "villager",
      p1: "mafia",
      p2: "doctor",
      p3: "detective",
      p4: "villager",
    };

    // Move to Night 1.
    r.game("p0", { type: "advance", phaseId: st().phaseId });
    expect(st().phase).toBe("night");
    expect((r.view("p0").game!.view as MafiaView).readyCount).toBe(0);

    // Two players lock in their night actions.
    r.game("p0", { type: "nightAction", phaseId: st().phaseId });
    r.game("p2", { type: "nightAction", target: "p0", phaseId: st().phaseId });

    const hostView = r.view("p0").game!.view as MafiaView;
    const tvView = r.view("display").game!.view as MafiaView;
    expect(hostView.readyCount).toBe(2);
    expect(tvView.meta.doneIds).toBeNull();
  });
});

describe("P1-11: Open Graph, Twitter, room metadata, and local preview images", () => {
  it("ships real PNG files in public/ with exact OG (1200x630) and Apple Touch Icon (180x180) sizes", () => {
    const ogBuf = readFileSync(resolve(process.cwd(), "public/og-image.png"));
    expect(pngDimensions(ogBuf)).toEqual({ width: 1200, height: 630 });

    const appleBuf = readFileSync(resolve(process.cwd(), "public/apple-touch-icon.png"));
    expect(pngDimensions(appleBuf)).toEqual({ width: 180, height: 180 });
  });

  it("configures setup-inclusive root metadata with local OG/Twitter images and Apple Touch Icon", () => {
    const title = String(rootMetadata.title ?? "");
    expect(title).not.toContain("party games on your TV");
    expect(title.toLowerCase()).toContain("tv");
    expect(title.toLowerCase()).toContain("phone");
    expect(title.toLowerCase()).toContain("remote");

    expect(rootMetadata.metadataBase).toBeInstanceOf(URL);

    const og = rootMetadata.openGraph as {
      title?: string;
      description?: string;
      images?: { url: string; width?: number; height?: number }[];
    };
    expect(og).toBeTruthy();
    expect(og.images?.[0]?.url).toBe("/og-image.png");
    expect(og.images?.[0]?.width).toBe(1200);
    expect(og.images?.[0]?.height).toBe(630);

    const twitter = rootMetadata.twitter as { card?: string; images?: string[] };
    expect(twitter?.card).toBe("summary_large_image");
    expect(twitter?.images).toContain("/og-image.png");

    const icons = rootMetadata.icons as { apple?: { url: string }[] };
    expect(icons?.apple?.[0]?.url).toBe("/apple-touch-icon.png");
  });

  it("generates room-specific OG/Twitter metadata for /play/[code] links", async () => {
    const { generateMetadata: generatePlayMetadata } = await import("@/app/play/[code]/layout");
    const meta = await generatePlayMetadata({ params: Promise.resolve({ code: "abcd" }) });
    expect(String(meta.title)).toContain("ABCD");
    expect(String(meta.title)).not.toContain("on your TV");
    const og = meta.openGraph as { images?: { url: string }[] };
    expect(og?.images?.[0]?.url).toBe("/og-image.png");
    const twitter = meta.twitter as { card?: string; images?: string[] };
    expect(twitter?.card).toBe("summary_large_image");
    expect(twitter?.images).toContain("/og-image.png");
  });
});

describe("P1-13: Pool phone CSS removes cramped 220px clamp and adds landscape rules", () => {
  it("sizes phone pool boards generously and unsticks controls in phone landscape", () => {
    const css = readFileSync(resolve(process.cwd(), "src/app/globals.css"), "utf8");
    expect(css).not.toContain("calc(100svh - 440px)");
    expect(css).toContain(".sports-board.pool-landscape");
    expect(css).toMatch(/@media\s*\(orientation:\s*landscape\)\s*and\s*\(max-height:\s*540px\)[^{]*\{[^}]*\.sports-controls\s*\{[^}]*position:\s*static/);
  });
});
