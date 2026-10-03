// House deck management. The deck is identified by a secret key kept on the
// device that hosts the shared display (and anyone that device shares a link with).
import { GameError } from "@/lib/hub/kit";
import { cleanCard } from "@/games/sway/engine";
import { hashSecret } from "@/lib/server/rooms";
import { getStore } from "@/lib/server/store";
import { bearer, handle, readJson } from "@/lib/server/http";

function keyHash(req: Request) {
  const key = bearer(req);
  if (!key || key.length < 16) throw new GameError("Missing house deck key.", 401);
  return hashSecret(`house:${key}`);
}

export async function GET(req: Request) {
  return handle(async () => ({ cards: await getStore().listHouse(keyHash(req)) }));
}

export async function PATCH(req: Request) {
  return handle(async () => {
    const hash = keyHash(req);
    const body = await readJson(req);
    const id = String(body.id ?? "");
    const store = getStore();
    const existing = (await store.listHouse(hash)).find((c) => c.houseCardId === id);
    if (!existing) throw new GameError("Card not found.", 404);
    const card = cleanCard({ ...existing, ...(body.card as object) }, { id: existing.id, deck: String((body.card as { deck?: string })?.deck ?? existing.deck).slice(0, 32), source: "house" });
    await store.updateHouse(hash, id, card);
    return { ok: true };
  });
}

export async function POST(req: Request) {
  // Duplicate a card within the house deck (e.g. to make a variant).
  return handle(async () => {
    const hash = keyHash(req);
    const body = await readJson(req);
    const store = getStore();
    const existing = (await store.listHouse(hash)).find((c) => c.houseCardId === String(body.id ?? ""));
    if (!existing) throw new GameError("Card not found.", 404);
    const copy = cleanCard(existing, { id: `cpy-${crypto.randomUUID().slice(0, 8)}`, deck: String(body.deck ?? existing.deck).slice(0, 32), source: "house" });
    await store.addHouse(hash, [copy], "manual");
    return { ok: true };
  });
}

export async function DELETE(req: Request) {
  return handle(async () => {
    const id = new URL(req.url).searchParams.get("id") ?? "";
    if (!(await getStore().deleteHouse(keyHash(req), id))) throw new GameError("Card not found.", 404);
    return { ok: true };
  });
}
