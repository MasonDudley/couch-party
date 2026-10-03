import { act, normalizeCode } from "@/lib/server/rooms";
import { bearer, handle, readJson } from "@/lib/server/http";

export async function POST(req: Request, ctx: RouteContext<"/api/rooms/[code]/action">) {
  const { code } = await ctx.params;
  // The hub (and then the running game) validates the untrusted body.
  return handle(async () => ({ view: await act(normalizeCode(code), bearer(req), await readJson(req)) }));
}
