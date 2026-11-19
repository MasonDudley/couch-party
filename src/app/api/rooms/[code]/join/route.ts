import { joinRoom, newToken, normalizeCode } from "@/lib/server/rooms";
import { handle, readCookie, readJson } from "@/lib/server/http";

const CLIENT_COOKIE = "cp_client";
const CLIENT_COOKIE_MAX_AGE = 7 * 24 * 60 * 60;

export async function POST(req: Request, ctx: RouteContext<"/api/rooms/[code]/join">) {
  const { code } = await ctx.params;
  const existingCookie = readCookie(req, CLIENT_COOKIE);
  const cookieId = existingCookie ?? newToken();
  const res = await handle(async () => {
    const body = await readJson(req);
    const bodyClientId = typeof body.clientId === "string" ? body.clientId.trim().slice(0, 64) : "";
    return joinRoom(normalizeCode(code), {
      name: String(body.name ?? ""),
      avatar: String(body.avatar ?? ""),
      color: String(body.color ?? ""),
      clientIds: [cookieId, ...(bodyClientId ? [bodyClientId] : [])],
    });
  });
  if (res.ok && !existingCookie) {
    const secure =
      req.headers.get("x-forwarded-proto") === "https" || new URL(req.url).protocol === "https:";
    res.headers.append(
      "Set-Cookie",
      `${CLIENT_COOKIE}=${encodeURIComponent(cookieId)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${CLIENT_COOKIE_MAX_AGE}${secure ? "; Secure" : ""}`,
    );
  }
  return res;
}
