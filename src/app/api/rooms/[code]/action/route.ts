import { act, normalizeCode } from "@/lib/server/rooms";
import { parseAction } from "@/lib/server/parse";
import { bearer, handle, readJson } from "@/lib/server/http";

export async function POST(req: Request, ctx: RouteContext<"/api/rooms/[code]/action">) {
  const { code } = await ctx.params;
  return handle(async () => ({ view: await act(normalizeCode(code), bearer(req), parseAction(await readJson(req))) }));
}
