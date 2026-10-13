import { describe, expect, it, vi } from "vitest";
import { readJson } from "@/lib/server/http";
describe("bounded drawing submissions", () => {
  it("accepts a normal drawing request and rejects an oversized one", async () => {
    const req = new Request("https://test/api", {
      method: "POST",
      body: JSON.stringify({ type: "draw", strokes: [] }),
    });
    expect(await readJson(req)).toMatchObject({ type: "draw" });
    const large = new Request("https://test/api", {
      method: "POST",
      body: JSON.stringify({ text: "x".repeat(256001) }),
    });
    await expect(readJson(large)).rejects.toMatchObject({ status: 413 });
  });
  it("1.5 rejects oversized content-length without reading the stream", async () => {
    const req = new Request("https://test/api", { method: "POST", body: "{}", headers: { "Content-Length": "256001" } });
    const read = vi.spyOn(req.body!, "getReader");
    await expect(readJson(req)).rejects.toMatchObject({ status: 413 });
    expect(read).not.toHaveBeenCalled();
  });
  it("1.5 counts streamed UTF-8 bytes and cancels as soon as the cap is crossed", async () => {
    const encoder = new TextEncoder(), cancel = vi.fn();
    let chunks = 0;
    const body = new ReadableStream({
      pull(controller) { chunks++; controller.enqueue(encoder.encode("é".repeat(70_000))); }, cancel,
    }, { highWaterMark: 0 });
    const req = new Request("https://test/api", { method: "POST", body, duplex: "half" } as RequestInit);
    await expect(readJson(req)).rejects.toMatchObject({ status: 413 });
    expect(chunks).toBe(2); expect(cancel).toHaveBeenCalledOnce();
  });
});
