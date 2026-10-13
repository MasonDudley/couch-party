import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { spawn, spawnSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { startPostgresCluster } from "./postgresCluster";

// Execute migrations against a disposable PostgreSQL cluster when its tools
// are installed. Never connect to the application's configured database.
const available = spawnSync("pg_config", ["--bindir"], { encoding: "utf8" });
const bin = available.stdout?.trim();
let dir: string;
let cluster: Extract<ReturnType<typeof startPostgresCluster>, { available: true }> | undefined;
let skipReason: string | undefined;
function command(name: string, args: string[], input?: string) {
  return cluster!.run(name, args, input);
}
const connection = () => ["-X", "-h", dir, "-p", "5432", "-U", "argon_test", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-At"];
function sql(text: string) { return command("psql", connection(), text); }
function concurrentSql(text: string) {
  return new Promise<string>((resolve, reject) => {
    const child = spawn(join(bin, "psql"), connection());
    let out = "", err = "";
    child.stdout.on("data", (b) => { out += b.toString(); });
    child.stderr.on("data", (b) => { err += b.toString(); });
    child.on("error", reject);
    child.on("close", (code) => code === 0 ? resolve(out.trim()) : reject(new Error(err)));
    child.stdin.end(text);
  });
}
describe.skipIf(available.status !== 0)("Argon PostgreSQL migrations", () => {
  beforeAll(() => {
    const started = startPostgresCluster(bin);
    if (!started.available) { skipReason = started.reason; return; }
    cluster = started;
    dir = cluster.dir;
    sql(`create role service_role; create role anon; create role authenticated;
      alter default privileges in schema public grant execute on functions to anon, authenticated;`);
    const migrations = join(process.cwd(), "supabase/migrations");
    for (const name of readdirSync(migrations).filter((n) => n.endsWith(".sql")).sort()) sql(readFileSync(join(migrations, name), "utf8"));
  }, 60_000);
  beforeEach((ctx) => { if (skipReason) ctx.skip(skipReason); });
  afterAll(() => {
    cluster?.stop();
  });
  it("1.3 simultaneous transactions create one destination with one quota charge", async () => {
    sql(`insert into rooms(code,state,creator_ip_hash) values ('OLD','{"code":"OLD"}','ip');`);
    const move = (code: string) => `select create_fresh_room('OLD',1,'{"code":"${code}"}','ip','2000-01-01',30);`;
    const results = await Promise.all([concurrentSql(move("AAA")), concurrentSql(move("BBB"))]);
    expect(results.sort()).toEqual(["conflict", "created"]);
    expect(sql("select count(*) from rooms where creator_ip_hash='ip';")).toBe("2");
    expect(sql("select version from rooms where code='OLD';")).toBe("2");
    expect(sql("select count(*) from rooms where code=(select state->>'movedTo' from rooms where code='OLD');")).toBe("1");
  });
  it("1.3 quota and collision failures leave both rooms unchanged", () => {
    sql(`insert into rooms(code,state,creator_ip_hash) values ('KEEP','{}','limited'), ('TAKEN','{}','other');`);
    expect(sql(`select create_fresh_room('KEEP',1,'{"code":"FREE"}','limited','2000-01-01',1);`)).toBe("limited");
    expect(sql(`select create_fresh_room('KEEP',1,'{"code":"TAKEN"}','limited','2000-01-01',30);`)).toBe("collision");
    expect(sql("select state::text || ':' || version from rooms where code='KEEP';")).toBe("{}:1");
    expect(sql("select count(*) from rooms where code='FREE';")).toBe("0");
  });
  it("1.3 rolls back destination creation if linking the source fails", () => {
    sql(`insert into rooms(code,state) values ('ROLL','{}');
      create function reject_move() returns trigger language plpgsql as $$ begin
        if new.code='ROLL' then raise exception 'simulated update failure'; end if; return new;
      end $$;
      create trigger reject_move before update on rooms for each row execute function reject_move();`);
    expect(() => sql(`select create_fresh_room('ROLL',1,'{"code":"DEST"}','rollback','2000-01-01',30);`)).toThrow(/simulated update failure/);
    expect(sql("select count(*) from rooms where code='DEST';")).toBe("0");
    expect(sql("select version from rooms where code='ROLL';")).toBe("1");
  });
  it("1.4 stores stable seat IDs across names and restricts fresh-room RPC access", () => {
    sql(`insert into game_feedback(game_name,room_code,player_name,player_id,category)
      values ('Trivia Night','OLD','Before','seat','bug'), ('Trivia Night','OLD','After','seat','bug');`);
    expect(sql("select count(*) from game_feedback where room_code='OLD' and player_id='seat';")).toBe("2");
    expect(sql("select has_function_privilege('anon','create_fresh_room(text,integer,jsonb,text,timestamptz,integer)','EXECUTE');")).toBe("f");
    expect(sql("select has_function_privilege('authenticated','create_fresh_room(text,integer,jsonb,text,timestamptz,integer)','EXECUTE');")).toBe("f");
    expect(sql("select has_function_privilege('service_role','create_fresh_room(text,integer,jsonb,text,timestamptz,integer)','EXECUTE');")).toBe("t");
  });
});
