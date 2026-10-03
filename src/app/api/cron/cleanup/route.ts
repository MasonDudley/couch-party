// Deletes rooms idle longer than ROOM_TTL_MS. Scheduled in vercel.json; Vercel
// sends CRON_SECRET as a bearer token.
import { ROOM_TTL_MS } from "@/lib/server/rooms";
import { getStore } from "@/lib/server/store";
import { bearer, handle } from "@/lib/server/http";

export async function GET(req: Request) {
  if (process.env.CRON_SECRET && bearer(req) !== process.env.CRON_SECRET) {
    return new Response("Unauthorized", { status: 401 });
  }
  return handle(async () => ({ deleted: await getStore().cleanup(Date.now() - ROOM_TTL_MS) }));
}
