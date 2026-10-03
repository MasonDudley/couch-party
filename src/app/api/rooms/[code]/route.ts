import { getView, normalizeCode } from "@/lib/server/rooms";
import { bearer, handle, joinOrigin } from "@/lib/server/http";

export async function GET(req: Request, ctx: RouteContext<"/api/rooms/[code]">) {
  const { code } = await ctx.params;
  return handle(async () => ({ view: await getView(normalizeCode(code), bearer(req)), joinOrigin: joinOrigin(req) }));
}
