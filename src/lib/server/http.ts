import "server-only";
import { networkInterfaces } from "node:os";
import { GameError } from "@/lib/hub/kit";

export function bearer(req: Request): string | null {
  const h = req.headers.get("authorization");
  return h?.startsWith("Bearer ") ? h.slice(7) : null;
}

export function clientIp(req: Request): string {
  return req.headers.get("x-forwarded-for")?.split(",")[0].trim() || req.headers.get("x-real-ip") || "local";
}

export async function handle(fn: () => Promise<unknown>): Promise<Response> {
  try {
    return Response.json(await fn(), { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    if (err instanceof GameError) return Response.json({ error: err.message }, { status: err.status });
    console.error(err);
    return Response.json({ error: "Something went wrong on our side. Try again." }, { status: 500 });
  }
}

export async function readJson(req: Request): Promise<Record<string, unknown>> {
  try {
    if (Number(req.headers.get("content-length")) > 256_000) throw new GameError("That submission is too large.", 413);
    const text = await req.text();
    if (text.length > 256_000) throw new GameError("That submission is too large.", 413);
    const body = JSON.parse(text);
    return body && typeof body === "object" ? body : {};
  } catch (err) {
    if (err instanceof GameError) throw err;
    throw new GameError("Invalid request body.");
  }
}

/**
 * The address phones should use to join. On a deployed site that's just the
 * request origin; in local dev a TV at "localhost" needs the Mac's LAN address.
 */
export function joinOrigin(req: Request): string {
  if (process.env.NEXT_PUBLIC_JOIN_ORIGIN) return process.env.NEXT_PUBLIC_JOIN_ORIGIN.replace(/\/$/, "");
  const url = new URL(req.url);
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? url.host;
  const proto = req.headers.get("x-forwarded-proto") ?? url.protocol.replace(":", "");
  const [hostname, port] = host.split(":");
  if (hostname === "localhost" || hostname === "127.0.0.1") {
    const lan = Object.values(networkInterfaces())
      .flat()
      .find((i) => i && i.family === "IPv4" && !i.internal && /^(192\.168|10\.|172\.(1[6-9]|2\d|3[01]))/.test(i.address));
    if (lan) return `${proto}://${lan.address}${port ? `:${port}` : ""}`;
  }
  return `${proto}://${host}`;
}
