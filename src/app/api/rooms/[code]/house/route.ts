// The room host's view of the house deck (same operations as /api/house, but
// authorized by the host's seat instead of the deck key).
import { GameError } from "@/lib/hub/kit";
import { cleanCard } from "@/games/sway/engine";
import { hostHouseDeck, normalizeCode, refreshHouseCount } from "@/lib/server/rooms";
import { bearer, handle, readJson } from "@/lib/server/http";

type Ctx = RouteContext<"/api/rooms/[code]/house">;

export async function GET(req: Request, ctx: Ctx) {
  const code = normalizeCode((await ctx.params).code);
  return handle(async () => {
    const { store, keyHash } = await hostHouseDeck(code, bearer(req));
    return { cards: await store.listHouse(keyHash) };
  });
}

export async function PATCH(req: Request, ctx: Ctx) {
  const code = normalizeCode((await ctx.params).code);
  return handle(async () => {
    const { store, keyHash } = await hostHouseDeck(code, bearer(req));
    const body = await readJson(req);
    const existing = (await store.listHouse(keyHash)).find((c) => c.houseCardId === String(body.id ?? ""));
    if (!existing) throw new GameError("Card not found.", 404);
    const patch = (body.card ?? {}) as { deck?: string };
    const card = cleanCard({ ...existing, ...patch }, { id: existing.id, deck: String(patch.deck ?? existing.deck).slice(0, 32), source: "house" });
    await store.updateHouse(keyHash, existing.houseCardId, card);
    return { ok: true };
  });
}

export async function POST(req: Request, ctx: Ctx) {
  const code = normalizeCode((await ctx.params).code);
  return handle(async () => {
    const { store, keyHash } = await hostHouseDeck(code, bearer(req));
    const body = await readJson(req);
    const existing = (await store.listHouse(keyHash)).find((c) => c.houseCardId === String(body.id ?? ""));
    if (!existing) throw new GameError("Card not found.", 404);
    const copy = cleanCard(existing, { id: `cpy-${crypto.randomUUID().slice(0, 8)}`, deck: existing.deck, source: "house" });
    await store.addHouse(keyHash, [copy], code);
    await refreshHouseCount(code);
    return { ok: true };
  });
}

export async function DELETE(req: Request, ctx: Ctx) {
  const code = normalizeCode((await ctx.params).code);
  return handle(async () => {
    const { store, keyHash } = await hostHouseDeck(code, bearer(req));
    const id = new URL(req.url).searchParams.get("id") ?? "";
    if (!(await store.deleteHouse(keyHash, id))) throw new GameError("Card not found.", 404);
    await refreshHouseCount(code);
    return { ok: true };
  });
}
