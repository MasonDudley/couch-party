// Player feedback inbox. Gated by FEEDBACK_ADMIN_KEY (or CRON_SECRET when that
// isn't set); fails closed when neither secret is configured.
import { GameError } from "@/lib/hub/kit";
import { getStore } from "@/lib/server/store";
import { bearer, handle, secretsEqual } from "@/lib/server/http";

export async function GET(req: Request) {
  return handle(async () => {
    const key = process.env.FEEDBACK_ADMIN_KEY || process.env.CRON_SECRET;
    if (!key || !secretsEqual(bearer(req), key)) throw new GameError("Wrong admin key.", 401);
    const params = new URL(req.url).searchParams;
    const feedback = await getStore().listFeedback({
      gameName: params.get("game") || undefined,
      category: params.get("category") || undefined,
    });
    return { feedback };
  });
}
