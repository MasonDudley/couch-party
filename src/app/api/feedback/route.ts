// Mason's feedback inbox. Gated by FEEDBACK_ADMIN_KEY (or CRON_SECRET when that
// isn't set); open only when neither exists, i.e. local in-memory development.
import { GameError } from "@/lib/hub/kit";
import { getStore } from "@/lib/server/store";
import { bearer, handle } from "@/lib/server/http";

export async function GET(req: Request) {
  return handle(async () => {
    const key = process.env.FEEDBACK_ADMIN_KEY || process.env.CRON_SECRET;
    if (key ? bearer(req) !== key : getStore().kind !== "memory") throw new GameError("Wrong admin key.", 401);
    const params = new URL(req.url).searchParams;
    const feedback = await getStore().listFeedback({
      gameName: params.get("game") || undefined,
      category: params.get("category") || undefined,
    });
    return { feedback };
  });
}
