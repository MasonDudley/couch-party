import { getViewConditional, normalizeCode, roomExists } from "@/lib/server/rooms";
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
  const ifNoneMatch = req.headers.get("if-none-match");
  return handle(async () => {
    const result = await getViewConditional(normalizeCode(code), bearer(req), {
      spectate,
      ip: clientIp(req),
      ifNoneMatch,
    });
    const headers = {
      "Cache-Control": "no-store",
      ETag: result.etag,
      "X-Server-Now": String(result.now),
    };
    if (result.notModified) {
      return new Response(null, { status: 304, headers });
    }
    return Response.json(
      { view: result.view, joinOrigin: joinOrigin(req) },
      { headers },
    );
  });
}
