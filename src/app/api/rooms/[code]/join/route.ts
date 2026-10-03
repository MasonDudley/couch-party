import { joinRoom, normalizeCode } from "@/lib/server/rooms";
import { handle, readJson } from "@/lib/server/http";

export async function POST(req: Request, ctx: RouteContext<"/api/rooms/[code]/join">) {
  const { code } = await ctx.params;
  return handle(async () => {
    const body = await readJson(req);
    return joinRoom(normalizeCode(code), {
      name: String(body.name ?? ""),
      avatar: String(body.avatar ?? ""),
      color: String(body.color ?? ""),
    });
  });
}
