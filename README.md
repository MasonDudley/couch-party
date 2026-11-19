# Couch Party

**One TV. Everyone's phone. A whole night of games.**

Play at https://masondudley.com. Open `/tv` on the shared screen; phones scan
its QR code or enter the four-letter code at `/join`. The home page hosts by itself
on TVs, sends phones to `/join`, and asks laptops and desktops which one they are.

**No TV?** On `/join`, tap "Start a phones-only room". Friends join with the code, QR or
share link, and every phone shows a scaled copy of the TV ("the room screen") above its
controls (fed by the phone's own updates, so it adds no extra requests); tap it to fill the phone sideways. Golf and Pool keep their own phone board
and open the room screen from a button. The first player is the host.
They pick games, change settings, pause timers, and control TV sound from their phone.
Everyone stays in the same room between games. Tap your own icon or name at the top
of your phone to change your name, icon or color.

If the host's phone drops off, host passes to the longest-seated connected player
after 30 seconds when the room is waiting on the host (lobby, reveals, pauses), or
after two minutes while a game runs on its own clock. When the original host
reconnects, host goes back to them, unless someone passed host on purpose.

Sway is the debate game inside Couch Party. The project and private repository are
now named `couch-party`: https://github.com/MasonDudley/couch-party.
The original `debate-party.vercel.app` address continues to work.

## The lineup

| Game | How it plays | Players |
| --- | --- | --- |
| Sway | Secret vote, debate out loud, vote again. Change minds and earn points. | 2–12 |
| Think Alike | Answer like the majority. The host can merge equivalent answers. Don't finish with the black sheep. | 3–12 |
| Two Truths & a Lie | Submit three personal facts. Catch lies and fool the room. | 3–12 |
| Bluffinitions | Invent definitions for uncommon words. Find the truth hidden among the fakes. | 3–12 |
| Trivia Night | Mix Disney, Marvel, Star Wars, Lord of the Rings, Harry Potter, Pixar, Bible, and general knowledge. | 1–12 |
| Close Call | Estimate a number, then put two chips on the estimates you trust. Closest without going over pays out. | 3–12 |
| Mafia | Secret roles, private night actions, doctor protection, detective investigations, and daytime voting. | 5–12 |
| Doodle Telephone | Draw a secret prompt, guess someone else's drawing, and pass it on. Replay each chain on the TV. | 3–12 |
| Word Rush | Trace neighboring letters on the same 5×5 board. | 1–12 |
| Tile Tangle | Arrange the same 24 tiles into a connected crossword on a 9×9 workspace. | 1–12 |
| Category Sprint | List answers for a category and letter; host reviews before scoring. | 1–12 |
| Memory Dash | Study a shared symbol board, then rebuild it from memory. | 1–12 |
| Codebreak | Deduce a secret code from exact and misplaced digit feedback. | 1–12 |
| Quick Sort | Put six items in order; earn points for correctly ordered pairs. | 1–12 |
| Pattern Panic | Watch and repeat increasingly long sequences with two lives. | 1–12 |
| One Letter Away | Build a dictionary word ladder by changing one letter each step. | 1–12 |
| Tap Target | Match the requested color and shape before the target changes. | 1–12 |
| Risk It | Answer trivia, then bank your pot or risk it to double it. | 1–12 |
| Mini Golf | Play the same course together; fewest strokes wins across 3, 5, or 9 holes. | 1–12 |
| Pool | Eight-ball with phone aiming, solo practice, head-to-head or rotating teams. | 1–12 |

Winners earn trophies across the night. Ties award each winner a trophy. Mafia
awards trophies to the winning team, including eliminated teammates. Doodle
Telephone is cooperative and awards no competitive trophies. A host ending a game
early chooses between crowning the current leader and ending without trophies.

Sports use server-resolved physics and synchronized shot replays. The TV has a shared
landscape board. Pool phones have a portrait board, aim guide, fine adjustment, power
slider and explicit shot button. Golf phones putt like a slingshot: drag back from
anywhere on the tall course board and let go; pull distance sets the power, and a
"Precise aim and power" drawer keeps the slider controls. Music includes 63 arrangements across the lineup.

### Rules worth knowing

- **Mini Golf:** nine 1400×700 holes with doglegs, corridors, an island green, sand,
  water, slopes and moving bumpers. Everyone plays their own ball on the same hole. Water adds a penalty
  stroke and returns the ball to its previous spot. Sand slows the ball; later holes
  include slopes and moving bumpers. Unfinished holes score 12. Late arrivals join
  the next hole with 12 strokes for missed holes. Lowest total wins.
- **Pool:** groups are assigned on the first legal pocket after the break. A legal
  own-group pocket keeps the turn. Scratches, wrong first contact, no contact, and
  no cushion after contact give the next shooter ball in hand. Clear your group
  before the eight; an early eight or scratch with it loses the rack. Eight on the
  break is spotted. Play one rack or best of three. Larger rooms split into two
  teams with rotating shooters. Late arrivals spectate. Solo practice clears all
  fourteen object balls before the eight. Spin and jump shots are not included.
- **Bluffinitions:** +2 for identifying the real meaning, +1 for each voter fooled
  by your fake. Identical fakes are combined; their authors share the fooling points.
  If your submitted definition matches the real one, you earn +2 discovery points.
  You cannot vote for an option you wrote.
- **Trivia:** each correct answer earns 100 points. Speed mode adds up to 100 more,
  based on remaining time on the server. Answers lock on the first tap. Relaxed
  mode removes the speed bonus. The bank contains 406 original questions,
  across eight packs; a small selected pool caps the number of rounds.
- **Close Call:** use exactly two chips, either stacked or split. Payouts are shown
  before betting, from 2:1 to 6:1. The highest estimate no greater than the answer
  wins. The zero floor is available if all estimates seem too high. Exactly
  matching the answer earns a separate +2 estimate bonus. Chips refresh each round;
  scores accumulate without deducting losing chips.
- **Mafia:** one Mafia for 5–7 players, two for 8–12; one doctor and one detective.
  Mafia attack votes resolve by unique plurality; ties mean no attack. The doctor
  may protect themselves. Day votes also use unique plurality, with a spare-everyone
  choice. Mafia win at parity; town wins when all Mafia are gone. Roles of eliminated
  players are revealed by default, or kept secret by the host's setting. Mafia
  phones show where teammates are aiming at night so they can agree, and the
  detective keeps a list of every investigation.
- **Doodle Telephone:** each player starts a different chain. Work rotates to a new
  player each pass, alternating drawing and guessing, up to one pass per player.
  The pass count is rounded down to an even number so every chain ends on a guess.
  A missed turn leaves a "missed this pass" frame, and the next player works from the
  last real word, guess or drawing. Players removed mid-game are skipped. The host
  advances the replay one frame at a time, or selects another chain. Drawing happens
  on a fullscreen whiteboard (shrink it to reach host controls) with ink colors, an
  eraser, undo, and locally saved drafts. When the clock runs out, whatever is on the
  board or typed in the guess box is passed on automatically; the server keeps each
  phase open three extra seconds for those last-second sends.

Late arrivals can play from the next round in round-based games. Mafia and Doodle
Telephone keep their original roster; late arrivals watch until the next game.

## Player feedback

When a game ends, every phone gets a small feedback sticker over the bottom of the
leaderboard: tap Bug, Error, Improvement or Game request, add an optional line, and
send (up to ten notes per player per room every ten minutes). Skip ✕ closes it for
that game; the leaderboard and host buttons stay
scrollable above it. Submissions go to the `game_feedback` table
(`supabase/migrations/20261005000000_game_feedback.sql`). Read them at `/feedback`
(not linked in the app), newest first, filtered by game and type. The feedback inbox
always needs `FEEDBACK_ADMIN_KEY` or `CRON_SECRET` (`FEEDBACK_ADMIN_KEY` takes
precedence when set), including locally — set one in `.env.local`.

## Development

```bash
pnpm install
pnpm dev                      # 0.0.0.0:3000, for phones on your Wi-Fi
pnpm test                     # rules, privacy, scoring, timers, roles, chains
pnpm typecheck
pnpm lint
pnpm build
node scripts/bots.mjs CODE 4   # bots support all 20 games
node scripts/simulate-sports.mjs http://localhost:3000 # complete golf match and pool shots
node scripts/simulate-arcade.mjs http://localhost:3000 # three rounds in each of ten arcade games
node scripts/simulate.mjs     # complete Sway Crowd-mode game
node scripts/simulate-hub.mjs http://localhost:3000 # all seven additional games
node scripts/qa-screens.mjs "wordrush,pool" # TV + phone screenshots in /tmp/qa (needs Chrome)
BOTS=10 node scripts/qa-flow.mjs   # lobby, recap and play-again screens with a full room
node scripts/qa-phones.mjs trivia  # phones-only room: invite, room screen, full screen
BASE=http://localhost:3001 node scripts/qa-feedback.mjs  # feedback sticker: send, skip, admin inbox
node scripts/load-burst.mjs http://localhost:3001 12  # 12 phones answering Trivia at the same instant
BASE=http://localhost:3001 node scripts/perf-probe.mjs "trivia,minigolf,pool"  # TV/phone CPU load (4x throttled) and poll rate per game
```

Without Supabase credentials, rooms stay in memory and disappear when the server
restarts. For isolated local checks, start a separate server with empty credentials:

```bash
COUCH_PARTY_BUILD_DIR=.next-qa SUPABASE_SERVICE_ROLE_KEY='' \
NEXT_PUBLIC_SUPABASE_URL='' NEXT_PUBLIC_SUPABASE_ANON_KEY='' \
pnpm exec next dev -H 0.0.0.0 -p 3001
node scripts/simulate-hub.mjs http://localhost:3001
```

Add `COUCH_PARTY_STORE_DELAY_MS=40` to that server to give the in-memory store
Supabase-like latency, so `load-burst.mjs` produces real write collisions.

`COUCH_PARTY_BUILD_DIR` separates test or build artifacts from another running dev
server. Example: `COUCH_PARTY_BUILD_DIR=.next-build pnpm build`.

## Architecture and privacy

`src/lib/hub` owns the room, players, host succession, sound, settings, and trophies.
`src/games` contains each game's server rules and separate TV/phone screens.
Game modules implement `start/apply/maintain/end/view`. Only the server decides
scores and transitions. Each viewer receives a filtered snapshot: secret roles,
answer keys, definitions' authors, drawings in flight, votes, and detective results
stay hidden until the appropriate reveal. Round-sensitive actions carry a phase ID
so a stale tap cannot affect the next round. Drawing input and request size are bounded.

Rooms live in a Supabase JSONB row with compare-and-set version checks and up to
twenty retries with random backoff. Speed bonuses are timed from when a tap reached
the server, so retries under a burst don't cost points.
Seat tokens are random; the database stores their hashes. Supabase Realtime sends
only a change notification, and clients fetch their own view; polling is the fallback.
Anon access to the game tables is blocked by RLS. Host succession follows heartbeat
presence, and idle rooms are cleaned nightly and during room creation.

Device storage uses the `cp.` prefix and reads the former `dp.` keys for compatibility.
Browser storage is per domain: existing seats and house decks remain available on
the original address. A different address starts with that domain's local storage.

## Hosting

The existing Vercel and Supabase projects were renamed, preserving project IDs,
credentials, database records, and GitHub automatic deployment. Configure the
variables from `.env.example`; never commit `.env.local`. Database setup remains
in `supabase/migrations`. Pushing `main` deploys production automatically.

## TV sound and compatibility

Original music and effects are synthesized in the browser. Different phases have
different moods, including quiet nights, voting suspense, debate, and celebrations.
The host controls volume and mute. Browsers may block untouched-page autoplay; allow
sound for the site once in the TV browser if needed. The game itself never waits on
sound or requires a TV click.

The browser target includes older smart TVs. Core-JS polyfills and PostCSS lowering
handle older browser features. `scripts/tv-check.mjs` checks the Sway TV flow in an
older Chromium. Actual Samsung/LG TV play and finger input on physical phones still
need game-night validation. Motion respects the device's reduced-motion setting.

Built-in Sway decks remain in `src/content/decks`; each other game's starter content
is in its own game module or `src/games/rounds/content.ts`. Themed questions are original
text with no official artwork or copied commercial card decks.

## Trivia pace, question bank, and audio

Trivia Night now has 406 authored questions: 112 general knowledge and 42 in each
of the seven themed packs. Bluffinitions has 65 words; Close Call has 60 estimates.
Question and answer text stays on the server until the corresponding phase.

Trivia begins with a configurable get-ready countdown (3/5/7/10 seconds). Each
answer reveal lasts 5/7/10/15/20 seconds in automatic mode, then the next countdown
begins. Defaults are a 7-second reveal and a 3-second ready countdown. Host controls
can pause or extend timers; manual pace preserves host-controlled reveals. Speed
bonuses start with the actual answer clock, after the hidden countdown, and every
new question gets a full answer window even after server or polling delays.

The synthesized music library has 57 named arrangements across all eighteen games
and menus, with distinct melodies, grooves, instruments, and phase changes. Tracks
vary between rooms and game visits. Existing volume/mute controls remain on the
host's phone; readiness, question opening, drawing, betting, and secret-role phases
have additional cues. Music is generated locally with no audio download. Physical
TV playback, volume balance, and group comfort still need a real game-night check.

See [the arcade rulebook](docs/NEXT_GAMES.md) for Word Rush, the 9×9 Tile Tangle
workspace, and the eight other new competitive games. All ten are playable in the picker.

## Arcade game rules

See [the implemented rulebook](docs/NEXT_GAMES.md) for the ten new games. All use a
shared five-second ready countdown, server deadlines, three/five rounds, configurable
round time, cumulative scores and tied trophies. The host can advance reveals manually
or enable automatic countdowns. Memory adds a twelve-second study period. Late joiners
play next round. Pausing freezes the timer and animation clocks.

The offline English dictionary is `word-list@4.1.0` (MIT; atebits Words provenance).
Full attribution is in `src/games/arcade/WORD_LIST_LICENSE.txt`. Listed inflections
and plurals are accepted; this is a broad word-game lexicon, not a curated school
vocabulary. Word Rush scores words of three or more letters; Tile Tangle accepts
listed two-letter crossings but only scores distinct words of three or more letters.
The dictionary and answer keys stay in server modules, never in phone bundles.

The soundtrack library has 57 original synthesized arrangements across the menu and
18 games. TV audio requires the browser's first user gesture; phones remain quiet.
Automated tests and browser checks do not replace a physical phone/TV play session.
