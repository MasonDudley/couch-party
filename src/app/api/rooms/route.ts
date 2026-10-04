import { createRoom } from "@/lib/server/rooms";
import { clientIp, handle, joinOrigin, readJson } from "@/lib/server/http";

export async function POST(req: Request) {
  return handle(async () => {
    const body = await readJson(req);
    const houseKey = typeof body.houseKey === "string" && body.houseKey.length >= 16 ? body.houseKey.slice(0, 64) : null;
    const room = await createRoom({ houseKey, ip: clientIp(req), noTv: body.noTv === true });
    return { ...room, joinOrigin: joinOrigin(req) };
  });
}
