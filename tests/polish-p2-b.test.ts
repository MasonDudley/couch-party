import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/server", () => ({ after: () => {} }));

import { GET as cleanupGet } from "@/app/api/cron/cleanup/route";
import { GET as feedbackGet } from "@/app/api/feedback/route";
import { act, createRoom, getView, joinRoom, submitFeedback } from "@/lib/server/rooms";
import { getStore, resetMemoryStore } from "@/lib/server/store";

const savedEnv = { ...process.env };

beforeEach(() => {
  for (const k of [
    "SUPABASE_URL",
    "NEXT_PUBLIC_SUPABASE_URL",
    "SUPABASE_SERVICE_ROLE_KEY",
    "CRON_SECRET",
    "FEEDBACK_ADMIN_KEY",
  ]) {
    delete process.env[k];
  }
  resetMemoryStore();
});

afterEach(() => {
  process.env = { ...savedEnv };
  vi.restoreAllMocks();
});

describe("P2-10: fail-closed secrets and constant-time comparisons", () => {
  describe("/api/cron/cleanup", () => {
    it("rejects requests when CRON_SECRET is unset or empty without running cleanup", async () => {
      const cleanupSpy = vi.spyOn(getStore(), "cleanup");

      const noAuth = await cleanupGet(new Request("https://test/api/cron/cleanup"));
      expect(noAuth.status).toBe(401);

      const withHeader = await cleanupGet(
        new Request("https://test/api/cron/cleanup", { headers: { Authorization: "Bearer anything" } }),
      );
      expect(withHeader.status).toBe(401);

      process.env.CRON_SECRET = "";
      const emptySecret = await cleanupGet(
        new Request("https://test/api/cron/cleanup", { headers: { Authorization: "Bearer " } }),
      );
      expect(emptySecret.status).toBe(401);

      expect(cleanupSpy).not.toHaveBeenCalled();
    });

    it("rejects missing or wrong secrets and runs cleanup for a valid CRON_SECRET", async () => {
      process.env.CRON_SECRET = "cron-secret-value-12345";

      expect((await cleanupGet(new Request("https://test/api/cron/cleanup"))).status).toBe(401);
      expect(
        (
          await cleanupGet(
            new Request("https://test/api/cron/cleanup", {
              headers: { Authorization: "Bearer cron-secret-value-12346" },
            }),
          )
        ).status,
      ).toBe(401);
      expect(
        (
          await cleanupGet(
            new Request("https://test/api/cron/cleanup", {
              headers: { Authorization: "Bearer short" },
            }),
          )
        ).status,
      ).toBe(401);
      expect(
        (
          await cleanupGet(
            new Request("https://test/api/cron/cleanup", {
              headers: { Authorization: "Bearer cron-secret-value-12345-extra" },
            }),
          )
        ).status,
      ).toBe(401);

      const ok = await cleanupGet(
        new Request("https://test/api/cron/cleanup", {
          headers: { Authorization: "Bearer cron-secret-value-12345" },
        }),
      );
      expect(ok.status).toBe(200);
      expect(await ok.json()).toEqual({ deleted: 0 });
    });
  });

  describe("/api/feedback", () => {
    it("rejects requests when both FEEDBACK_ADMIN_KEY and CRON_SECRET are unset, even in memory store", async () => {
      const noAuth = await feedbackGet(new Request("https://test/api/feedback"));
      expect(noAuth.status).toBe(401);

      const bogus = await feedbackGet(
        new Request("https://test/api/feedback", { headers: { Authorization: "Bearer anything" } }),
      );
      expect(bogus.status).toBe(401);
    });

    it("rejects wrong secrets of any length and accepts matching FEEDBACK_ADMIN_KEY or CRON_SECRET fallback", async () => {
      const { code } = await createRoom({ houseKey: null, ip: "test", noTv: true });
      const host = await joinRoom(code, { name: "Host", avatar: "🦊", color: "#ffb020" });
      await submitFeedback(code, host.token, { game: "trivia", category: "bug", message: "hello" });

      process.env.CRON_SECRET = "fallback-cron-key";
      const req = (token?: string) =>
        feedbackGet(
          new Request("https://test/api/feedback", {
            headers: token !== undefined ? { Authorization: `Bearer ${token}` } : {},
          }),
        );

      expect((await req()).status).toBe(401);
      expect((await req("short")).status).toBe(401);
      expect((await req("fallback-cron-key-extra")).status).toBe(401);
      expect((await req("fallback-cron-kex")).status).toBe(401);

      const viaCron = await req("fallback-cron-key");
      expect(viaCron.status).toBe(200);
      expect((await viaCron.json()).feedback).toHaveLength(1);

      process.env.FEEDBACK_ADMIN_KEY = "dedicated-admin-key";
      expect((await req("fallback-cron-key")).status).toBe(401);
      expect((await req("wrong")).status).toBe(401);

      const viaAdmin = await req("dedicated-admin-key");
      expect(viaAdmin.status).toBe(200);
      expect((await viaAdmin.json()).feedback).toHaveLength(1);
    });
  });

  describe("room token authentication", () => {
    it("authenticates valid display, player, and spectator tokens and rejects invalid/removed ones", async () => {
      const { code, displayToken } = await createRoom({ houseKey: null, ip: "test" });
      const host = await joinRoom(code, { name: "Host", avatar: "🦊", color: "#ffb020" });
      const guest = await joinRoom(code, { name: "Guest", avatar: "🐸", color: "#ff5fa2" });

      const displayView = await getView(code, displayToken);
      expect(displayView.viewer).toBe("display");

      const hostView = await getView(code, host.token);
      expect(hostView.viewer).toBe("player");
      expect(hostView.spectatorToken).toBeTruthy();

      const spectatorView = await getView(code, hostView.spectatorToken!, { spectate: true, ip: "1.2.3.4" });
      expect(spectatorView.viewer).toBe("spectator");

      await expect(getView(code, "wrong-token")).rejects.toMatchObject({ status: 401 });
      await expect(getView(code, "wrong-spectator", { spectate: true, ip: "1.2.3.4" })).rejects.toMatchObject({
        status: 404,
      });

      await act(code, host.token, { type: "removePlayer", playerId: guest.playerId, block: true });
      await expect(getView(code, guest.token)).rejects.toMatchObject({ status: 403, code: "removed" });
    });
  });
});
