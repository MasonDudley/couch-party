import { getDoodleChain, normalizeCode } from "@/lib/server/rooms";
import { bearer, handle } from "@/lib/server/http";

export async function GET(req: Request, ctx: RouteContext<"/api/rooms/[code]/chain">) {
  const { code } = await ctx.params;
  const i = new URL(req.url).searchParams.get("i");
  return handle(async () => ({
    chain: await getDoodleChain(normalizeCode(code), bearer(req), i),
  }));
}
