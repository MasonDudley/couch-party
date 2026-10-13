import { describe, expect, it, vi } from "vitest";
import { existsSync } from "node:fs";
import { basename, dirname } from "node:path";
import { startPostgresCluster } from "./postgresCluster";

describe("Optional PostgreSQL test startup", () => {
  it("skips cluster startup failures even when pg_config found the binaries", () => {
    const runner = vi.fn((file: string, args: string[]) => {
      const succeeds = basename(file) === "initdb";
      return { pid: 0, output: [], stdout: "", stderr: args.includes("start") ? "could not bind socket" : "not running", status: succeeds ? 0 : 1, signal: null };
    });
    const result = startPostgresCluster("/test/postgres/bin", runner);
    expect(result).toEqual({ available: false, reason: "Local PostgreSQL unavailable: pg_ctl: could not bind socket" });
    const data = runner.mock.calls[0][1][1];
    expect(existsSync(dirname(data))).toBe(false);
  });
  it("skips a missing initdb instead of failing the migration suite", () => {
    const runner = vi.fn(() => ({ pid: 0, output: [], stdout: "", stderr: "", status: null, signal: null, error: new Error("spawn ENOENT") }));
    expect(startPostgresCluster("/test/postgres/bin", runner)).toEqual({ available: false, reason: "Local PostgreSQL unavailable: initdb: spawn ENOENT" });
  });
  it("stops a partially launched cluster when pg_ctl reports startup failure", () => {
    const runner = vi.fn((file: string, args: string[]) => ({
      pid: 0, output: [], stdout: "", stderr: "startup timed out", status: basename(file) === "pg_ctl" && args.includes("start") ? 1 : 0, signal: null,
    }));
    expect(startPostgresCluster("/test/postgres/bin", runner).available).toBe(false);
    expect(runner.mock.calls.some(([, args]) => args.includes("stop"))).toBe(true);
  });
});
