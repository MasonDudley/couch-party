# Couch Party

**One TV. Everyone's phone. A whole night of games.**

A Jackbox-style party game collection where the TV is the host screen and phones are the controllers. Play together in the same room or go phones-only with a scaled room screen on each device.

🎮 **[Play the live demo](https://masondudley.com)**

## How It Works

- Open `/tv` on your shared screen (TV, monitor, or laptop)
- Players scan the QR code or visit `/join` and enter the four-letter room code
- Everyone stays in the same room between games
- The host picks games, changes settings, and controls playback from their phone

**No TV or playing remotely?** Start a phones-only room from `/join` (or host and play side-by-side on a laptop). Each phone shows a scaled room screen above its controls with optional phone-side audio, and remote households can open a read-only second-screen TV link from the room menu.

## The Games

| Game | Description | Players |
| --- | --- | --- |
| **Sway** | Secret vote, debate out loud, vote again. Change minds and earn points. | 2–12 |
| **Think Alike** | Answer like the majority. Don't finish with the black sheep. | 3–12 |
| **Two Truths & a Lie** | Submit three facts. Catch lies and fool the room. | 3–12 |
| **Bluffinitions** | Invent definitions for uncommon words. Find the truth among the fakes. | 3–12 |
| **Trivia Night** | Mix Disney, Marvel, Star Wars, Harry Potter, Bible, and general knowledge. | 1–12 |
| **Close Call** | Estimate numbers, place chips on guesses you trust. Closest without going over wins. | 3–12 |
| **Mafia** | Secret roles, night actions, detective investigations, and daytime voting. | 5–12 |
| **Doodle Telephone** | Draw prompts, guess drawings, pass it on. Replay chains on the TV. | 3–12 |
| **Word Rush** | Trace neighboring letters on a shared 5×5 board. | 1–12 |
| **Tile Tangle** | Arrange 24 tiles into a connected crossword on a 9×9 workspace. | 1–12 |
| **Category Sprint** | List answers for a category and letter; host reviews before scoring. | 1–12 |
| **Memory Dash** | Study a symbol board, then rebuild it from memory. | 1–12 |
| **Codebreak** | Deduce a secret code from exact and misplaced digit feedback. | 1–12 |
| **Quick Sort** | Put six items in order; earn points for correctly ordered pairs. | 1–12 |
| **Pattern Panic** | Watch and repeat increasingly long sequences with two lives. | 1–12 |
| **One Letter Away** | Build a word ladder by changing one letter each step. | 1–12 |
| **Tap Target** | Match the requested color and shape before the target changes. | 1–12 |
| **Risk It** | Answer trivia, then bank your pot or risk it to double. | 1–12 |
| **Mini Golf** | Play the same course together; fewest strokes wins across 3, 5, or 9 holes. | 1–12 |
| **Pool** | Eight-ball with phone aiming, solo practice, or head-to-head. | 1–12 |

Winners earn trophies across the night. The collection includes 406 trivia questions, 65 Bluffinitions words, and 60 Close Call estimates, all original content.

## Tech Stack

- **Framework:** Next.js 16 (App Router) with React 19
- **Language:** TypeScript
- **Database:** Supabase (PostgreSQL with Realtime)
- **Styling:** Tailwind CSS 4
- **Testing:** Vitest
- **Audio:** Browser-synthesized music (63 arrangements, generated locally) on TVs and phones-only rooms

## Running Locally

1. **Install dependencies:**
   ```bash
   pnpm install
   ```

2. **Start the development server:**
   ```bash
   pnpm dev
   ```
   The app runs at `http://0.0.0.0:3000` so phones on your Wi-Fi can connect.

3. **Open the app:**
   - TV/host screen: `http://localhost:3000/tv`
   - Players: `http://localhost:3000/join` (or scan the QR code)

**Without Supabase:** Rooms stay in memory and reset when the server restarts. This is perfect for local testing and play. To connect Supabase, copy `.env.example` to `.env.local` and add your credentials. Set `CRON_SECRET` or `FEEDBACK_ADMIN_KEY` if you want to enable `/api/cron/cleanup` or the `/feedback` inbox (both fail closed when unset).

### Available Commands

```bash
pnpm dev          # Start development server
pnpm build        # Build for production
pnpm test         # Run test suite
pnpm typecheck    # TypeScript validation
pnpm lint         # ESLint checks
```

### Testing with Bots

The repo includes simulation scripts to test games with automated players:

```bash
# After starting dev server, in another terminal:
node scripts/bots.mjs CODE 4                        # Add 4 bots to room CODE
node scripts/simulate-sports.mjs http://localhost:3000  # Complete golf and pool games
node scripts/simulate-arcade.mjs http://localhost:3000  # Three rounds of arcade games
node scripts/simulate-hub.mjs http://localhost:3000     # Run through all major games
```

## Architecture

- **Game Engine:** `src/lib/hub` manages rooms, players, host succession, and trophies
- **Game Modules:** Each game in `src/games` implements its own rules and UI
- **Privacy:** Server authorizes all actions and filters views (secret roles, votes, and answers stay hidden until reveal)
- **Storage:** Rooms live in Supabase JSONB with compare-and-set updates and retry logic
- **Realtime:** Supabase Realtime notifies clients of changes; clients fetch their own filtered view

## Contributing

Contributions are welcome! Here's how to get started:

1. Fork the repository
2. Create a feature branch (`git checkout -b feature/your-feature`)
3. Make your changes and test locally
4. Run `pnpm build && pnpm test && pnpm typecheck && pnpm lint` to verify
5. Commit your changes with clear messages
6. Push to your fork and open a pull request

### Development Notes

- The in-memory store works great for local development
- Use the bot scripts to test multi-player scenarios
- Run `pnpm test` to verify game logic, scoring, and privacy rules
- The app targets older smart TV browsers (Chrome 69+, Safari 12.1+)

## License

MIT © 2026 Mason Dudley. See [LICENSE](LICENSE) for details.

## Acknowledgments

- English dictionary: `word-list@4.1.0` (MIT license, atebits Words provenance)
- Full attribution in [`src/games/arcade/WORD_LIST_LICENSE.txt`](src/games/arcade/WORD_LIST_LICENSE.txt)
