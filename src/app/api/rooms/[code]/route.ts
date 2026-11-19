import { getView, normalizeCode } from "@/lib/server/rooms";
import { bearer, clientIp, handle, joinOrigin } from "@/lib/server/http";

export async function GET(req: Request, ctx: RouteContext<"/api/rooms/[code]">) {
  const { code } = await ctx.params;
  const spectate = new URL(req.url).searchParams.get("spectate") === "1";
  return handle(async () => ({
    view: await getView(normalizeCode(code), bearer(req), { spectate, ip: clientIp(req) }),
    joinOrigin: joinOrigin(req),
  }));
}
