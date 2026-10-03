import { describe, expect, it } from "vitest";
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
});
