// Deletes rooms idle longer than ROOM_TTL_MS. Scheduled in vercel.json; Vercel
// sends CRON_SECRET as a bearer token. Fails closed when CRON_SECRET is unset.
import { ROOM_TTL_MS } from "@/lib/server/rooms";
import { getStore } from "@/lib/server/store";
import { bearer, handle, secretsEqual } from "@/lib/server/http";

export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || !secretsEqual(bearer(req), secret)) {
    return new Response("Unauthorized", { status: 401 });
  }
  return handle(async () => ({ deleted: await getStore().cleanup(Date.now() - ROOM_TTL_MS) }));
}
