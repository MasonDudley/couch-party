import { spawnSync, type SpawnSyncOptionsWithStringEncoding, type SpawnSyncReturns } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

type Runner = (file: string, args: string[], options: SpawnSyncOptionsWithStringEncoding) => SpawnSyncReturns<string>;

/** Optional disposable test infrastructure. SQL failures after startup must
 * still fail tests; unavailable binaries/cluster startup may skip the suite.
 */
export function startPostgresCluster(bin: string, runner: Runner = spawnSync) {
  const dir = mkdtempSync(join(tmpdir(), "couch-party-argon-pg-"));
  const data = join(dir, "data");
  const run = (name: string, args: string[], input?: string) => {
    const result = runner(join(bin, name), args, { encoding: "utf8", input, timeout: 15_000 });
    if (result.status !== 0) throw new Error(`${name}: ${result.error?.message ?? result.stderr}`);
    return result.stdout.trim();
  };
  const stop = () => {
    const status = runner(join(bin, "pg_ctl"), ["-D", data, "status"], { encoding: "utf8", timeout: 5000 });
    if (status.status === 0) run("pg_ctl", ["-D", data, "-m", "immediate", "-w", "stop"]);
    rmSync(dir, { recursive: true, force: true });
  };
  try {
    run("initdb", ["-D", data, "-U", "argon_test", "--auth=trust", "--no-locale"]);
    run("pg_ctl", ["-D", data, "-l", join(dir, "log"), "-o", `-F -k ${dir} -h '' -p 5432`, "-w", "start"]);
    return { available: true as const, dir, run, stop };
  } catch (error) {
    // pg_ctl can report a failed start after launching postgres. Check and stop
    // that cluster too, rather than leaking it when tests are skipped.
    stop();
    return { available: false as const, reason: `Local PostgreSQL unavailable: ${error instanceof Error ? error.message : String(error)}` };
  }
}
