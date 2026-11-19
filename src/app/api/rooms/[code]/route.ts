import { getView, normalizeCode, roomExists } from "@/lib/server/rooms";
import { bearer, clientIp, handle, joinOrigin } from "@/lib/server/http";

export async function HEAD(_req: Request, ctx: RouteContext<"/api/rooms/[code]">) {
  const { code } = await ctx.params;
  const exists = await roomExists(normalizeCode(code));
  return new Response(null, {
    status: exists ? 200 : 404,
    headers: { "Cache-Control": "no-store" },
  });
}

export async function GET(req: Request, ctx: RouteContext<"/api/rooms/[code]">) {
  const { code } = await ctx.params;
  const spectate = new URL(req.url).searchParams.get("spectate") === "1";
  return handle(async () => ({
    view: await getView(normalizeCode(code), bearer(req), { spectate, ip: clientIp(req) }),
    joinOrigin: joinOrigin(req),
  }));
}
