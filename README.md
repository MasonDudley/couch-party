# Sway — the party game of changing minds

One shared screen, everyone's phone as a controller. Pick a side in secret, see the
split, argue out loud, vote again, and score points for every mind you change
(and for being open enough to change yours).

> "Sway" is a working title. The spec leaves the final name open.

## Run it locally (no accounts needed)

```bash
pnpm install
pnpm dev            # serves on 0.0.0.0:3000 so phones on your Wi-Fi can join
```

1. Open http://localhost:3000 on the TV or laptop. A room and QR code appear
   automatically. The TV never needs to be touched, and reloading resumes the same room.
2. Phones scan the QR code (or go to `/join` and type the code). In dev the QR points
   to your Mac's LAN IP automatically.
3. The first phone to join becomes the host and runs everything, including TV sound
   and the house deck.

Without Supabase env vars the server keeps rooms **in memory**, which is ideal
for local play. Restarting the dev server clears rooms and house decks.

### Solo testing with bots

```bash
node scripts/bots.mjs ROOMCODE 4        # 4 bots join, write cards, and vote randomly
node scripts/simulate.mjs               # full scripted Crowd-mode game via the HTTP API
pnpm test                               # engine unit tests (scoring, privacy, succession…)
```

## Deploy (Vercel + Supabase)

1. Create a Supabase project and run `supabase/migrations/*.sql`
   (`supabase link` then `supabase db push`, or paste it into the SQL editor).
2. In Vercel, import the repo and set the env vars from `.env.example`.
3. Deploy. `vercel.json` schedules a daily cleanup of idle rooms (the Hobby plan
   allows daily crons). Rooms are also cleaned opportunistically on creation.

## How it works

| Concern | Approach |
| --- | --- |
| Source of truth | `src/lib/game/engine.ts`: a pure rules engine. The server applies every action. |
| Storage | One JSONB row per room with a `version` column. Every write is compare-and-set with retries, so simultaneous votes and double-taps never clobber each other. |
| Vote privacy | Votes live only on the server. `src/lib/game/view.ts` builds a separate snapshot per viewer (display, player, host). RLS blocks the anon key from every table. |
| Live updates | The server pings a Supabase Realtime broadcast channel ("changed", no data). Clients refetch their own snapshot. Polling is the fallback (1.2s locally, 4s with Realtime). |
| Timers | The server stores deadlines and clients count down against a server-clock offset. Whoever polls after a deadline triggers the transition, so a sleeping TV can't stall the game. |
| Seats and reconnecting | Joining issues a random seat token stored on the phone. The server only keeps its SHA-256 hash. Refreshing or waking the phone reclaims the same seat. |
| Host authority | Host actions are checked against `hostId`. Phase actions carry a `phaseId`, so stale or duplicate taps are no-ops. |
| Host succession | After 15s without a heartbeat the host counts as away. After a 30s grace period, host passes to the longest-joined connected player. |
| House decks | Keyed by a secret on the device that hosts the shared display. It can be shared to a phone with the "Manage on phone" QR at `/deck`. |
| Abuse limits | 10 rooms per IP per hour, 12 players per room, 1–3 cards per player, and length caps on all text. |

### Music and sound

All audio is original and synthesized live in the browser (`src/lib/client/music.ts`
and `sound.ts`). There are no audio files and no licensing to worry about. Each
phase has its own mood (lobby groove, voting suspense, a driving debate track that
picks up in the last 15 seconds, bright reveals, and a celebratory finale). The host
controls TV music, effects, and mute from their phone.

Browsers may block sound on a page nobody has clicked. The TV tries to start audio
automatically and shows a small note if it's blocked. To fix it once per TV
browser, allow autoplay/sound for the site in the browser's site settings (Chrome
and Edge: site settings → Sound/Media autoplay → Allow; Safari: Settings for this
website → Auto-Play → Allow All Auto-Play; Firefox: permissions → Autoplay → Allow
Audio and Video).

### Smart TV browsers

The TV only needs a browser: open the site and the QR code appears. TV browsers
lag years behind (Samsung and LG TVs from 2021–2023 ship Chromium 76–94), so the
build targets old Chromium (`browserslist` in package.json), polyfills missing
built-ins (`src/instrumentation-client.ts`), and lowers Tailwind's modern CSS
(`postcss.config.mjs`). `scripts/tv-check.mjs` plays a full game in an old
Chromium and screenshots every phase:

```bash
npx @puppeteer/browsers install chromium@882387 --platform mac_arm   # Chromium 92
CHROMIUM=<path printed above> node scripts/tv-check.mjs https://debate-party.vercel.app 1920 1080
```

### Editing content

Built-in decks live in `src/content/decks/*.json`. A card with `sideA`/`sideB` is a
versus card; otherwise it's a position card. Set `"retired": true` to hide a card
without deleting it.

### Scoring (first version)

- If people moved to your side and you held that side, you get +1 per mover.
- Changing sides earns +1 "open mind".
- A missing final vote counts as staying put.
