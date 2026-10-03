import { normalizeCode, startFreshRoom } from "@/lib/server/rooms";
import { bearer, clientIp, handle } from "@/lib/server/http";

export async function POST(req: Request, ctx: RouteContext<"/api/rooms/[code]/fresh">) {
  const { code } = await ctx.params;
  return handle(() => startFreshRoom(normalizeCode(code), bearer(req), clientIp(req)));
}
