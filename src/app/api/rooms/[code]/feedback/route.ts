import { normalizeCode, submitFeedback } from "@/lib/server/rooms";
import { bearer, handle, readJson } from "@/lib/server/http";

export async function POST(req: Request, ctx: RouteContext<"/api/rooms/[code]/feedback">) {
  const { code } = await ctx.params;
  return handle(async () => submitFeedback(normalizeCode(code), bearer(req), await readJson(req)));
}
