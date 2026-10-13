# Couch Party — Argon Subsystem Defect Hunt

**Date:** 2026-10-13

**Scope:** Full read-only audit of room lifecycle & hub engine, persistence & CAS concurrency, realtime sync & client polling, presence & host succession, and every game module (`sway`, `rounds` [`bluff`, `trivia`, `closecall`], `arcade` [10 games], `doodle`, `mafia`, `thinkalike`, `twotruths`, `sports` [`minigolf`, `pool`]).

---

## Resolution — 2026-10-13

The source report contains **32 numbered findings**, despite the request describing 26. All 32 were inspected: **25 fixed (including verified earlier fixes)** and **7 skipped with evidence**. Each finding below has its own status and regression explanation.

Work preserves the existing uncommitted baseline. Additional integration repairs restore normalized game defaults, hubVersion, missing exported settings/types, and a stable action-error clearer; lint issues were resolved without broad rule suppression. Browser-hook tests use Happy DOM as a development-only dependency.

The new `supabase/migrations/20261013000000_argon_fixes.sql` must be applied before a future deployment using these server changes. It was tested only in a disposable local PostgreSQL cluster; no production migration, commit, push, or deployment was performed.

Cross-review follow-up is complete: seven corrections implemented, Doodle rotation retained with evidence, and the latest full run passed 207 tests across 20 files. All eight follow-up outcomes and final validation appear at the end of this report.

---

## Executive Summary

| Severity | Count | Summary |
| :--- | :---: | :--- |
| **High** | 7 | Mid-session game hangs, out-of-bounds state crashes, broken core mechanics (Two Truths write-extension timer loop, Doodle missing `onPlayerRemoved` & replay out-of-bounds, Mafia `roles` phase stall on brief disconnect, Sway `finishReview` unrecoverable empty-queue error, Arcade `wordrush` stored solutions payload bloat, Pool turn-passing to disconnected player, Pool foul-on-8-ball loss logic). |
| **Medium** | 12 | Race conditions, state/UI desyncs, unfair scoring, and cross-game inconsistencies (`startFreshRoom` orphan room race, `uniqueName` truncation collision, `removePlayer` missing `maintain`, Sway `keep` phase deadlock on disconnect, Rounds Bluff duplicate-submission deadlock, Arcade `pause` double-tap overwriting `pausedAt`, Arcade `remainingBonus` clamp after `addTime`, Think Alike `split` clobbering third-party merges, Think Alike `onPlayerRemoved` during `group`, Mini Golf physics `prev` mutation before pocket check, Mini Golf stroke-limit skip of hole-out hold, `useRoom` error state not cleared on room change). |
| **Low** | 7 | Minor edge cases, rate-limit bypasses, and polish defects (`useCountdown` stale render after timer ends, `submitFeedback` rate-limit bypass via `rename`, `newCode` modulo bias, `readJson` memory buffering before size check, Sway `authorReveal: "never"` leaking via `keep.eligible`, Arcade `tiletangle` client/server check duplication, Pool `nextPlayer` fallback). |

---

## 1. Room Lifecycle, Persistence & Hub Engine
**Checked:** `src/lib/hub/engine.ts`, `src/lib/hub/kit.ts`, `src/lib/hub/view.ts`, `src/lib/server/rooms.ts`, `src/lib/server/store.ts`, `src/lib/server/http.ts`, `src/app/api/**`.

### [MEDIUM] 1.1 `uniqueName` can still produce duplicate display names when `name` ends with a space or suffix exceeds 1 digit

**Status: FIXED — Existing suffix-length-aware truncation and trimEnd keep names unique and within 16 characters. Added a 12-player, two-digit suffix and rename regression.**
- **Files:** `src/lib/hub/engine.ts:62-67`, `src/lib/hub/engine.ts:78`, `src/lib/hub/engine.ts:217`
- **Failure Scenario:**
  `uniqueName` computes `unique = `${name.slice(0, NAME_MAX - 2)} ${n}``.
  1. When `n >= 10` (e.g., 10 players join with the same base name or rename repeatedly), `unique` becomes 17 characters (`14 + 1 + 2`), exceeding `NAME_MAX` (16). If that player subsequently triggers `rename` with their current name, `clampText(a.name, NAME_MAX)` truncates the trailing digit, colliding with an earlier player.
  2. If a 15-character name has a space at index 13 (e.g. `"AAAA AAAA AAAA B"`), `name.slice(0, 14)` is `"AAAA AAAA AAAA "` (trailing space), producing `"AAAA AAAA AAAA  2"` (double space), which is not normalized by `clampText`.

### [MEDIUM] 1.2 `removePlayer` does not run `module.maintain()` after `onPlayerRemoved`

**Status: FIXED — Existing standalone removePlayer already invokes maintainHub. Added direct-dispatch coverage and fixed Two Truths completion when removal leaves no eligible voters, while temporary all-offline voters still wait for the timer.**
- **Files:** `src/lib/hub/engine.ts:186-195`, `src/lib/server/rooms.ts:242-243`
- **Failure Scenario:**
  When the host removes a player mid-game (`applyHubAction` case `"removePlayer"`), `module.onPlayerRemoved?.(hub.game.state, id, ...)` deletes the removed player from `participants` / `alive`, and then `act()` calls `maintainHub()`. However:
  - In **Sway** (`src/games/sway/engine.ts:404-420`), `removeFromSway` removes the player from `round.participants` and `round.keep.eligible`, and `maintainHub` subsequently runs `maintainSway` -> `checkComplete`. That works for Sway *only* when invoked through `act()`, not if `applyHubAction` is called standalone in tests/simulations.
  - Worse, in **Two Truths** (`src/games/twotruths/module.ts:292-304`), if a non-author voter is removed during `"guess"` and all remaining voters have already voted, `onPlayerRemoved` deletes `s.votes[id]`, and `maintain()` checks `Object.keys(s.votes).length > 0 && active.every((id) => id in s.votes)`. If the removed player was the *only* voter who had voted so far (`Object.keys(s.votes).length === 0`), `allVoted` evaluates to `false` even if `active` is now empty or all remaining connected voters had voted!

### [MEDIUM] 1.3 `startFreshRoom` creates an orphan room in the database before locking `old.state.movedTo`

**Status: FIXED — Destination creation and old-room movedTo/version update run in one Store transaction (Supabase create_fresh_room RPC; atomic memory equivalent). Both CAS paths share growing jittered retry backoff. The RPC explicitly revokes EXECUTE from PUBLIC, anon, and authenticated. Tests cover concurrent moves, quotas, collisions, rollback, default grants, and retry exhaustion.**
- **Files:** `src/lib/server/rooms.ts:144-174`
- **Failure Scenario:**
  If the TV and the host phone both tap "Start a fresh room" concurrently:
  1. Both requests read `old` where `old.state.movedTo` is `undefined`.
  2. Both requests call `store.createRoom(next, ipHash)`, creating **two** distinct rooms in Supabase (`ROOM_A` and `ROOM_B`) and counting twice against the IP's `ROOM_CREATE_LIMIT`.
  3. Both call `mutate(code, (draft) => { draft.movedTo ??= next.code; })`. One wins and sets `movedTo = ROOM_A`; `ROOM_B` is orphaned in the database until the 6-hour TTL cleanup.

### [LOW] 1.4 `submitFeedback` rate limit is keyed by mutable `player.name` instead of `player.id`

**Status: FIXED — Feedback now persists player_id and counts by stable room/seat identity in both backends. Removed the instance-local Supabase fallback. Migration adds the column/index. Tests cover renames and independent replacement seats.**
- **Files:** `src/lib/server/rooms.ts:276-286`, `src/lib/server/store.ts:138-140`, `src/lib/server/store.ts:288-295`
- **Failure Scenario:**
  `feedbackCountSince(code, player.name, ...)` checks feedback count by `player.name`. Because any player can send `{ type: "rename", name: "NewName" }` at any time via `/api/rooms/[code]/action`, a player can bypass `FEEDBACK_LIMIT` (10 per 10 minutes) indefinitely by renaming themselves between feedback submissions.

### [LOW] 1.5 `readJson` buffers the entire request body into memory before checking `maxBytes`

**Status: FIXED — Existing readJson checks Content-Length and caps streaming input at 256,000 bytes before buffering more. Added regressions for early header rejection, UTF-8 byte accounting, and immediate stream cancellation. The report's 64 KB limit is stale.**
- **Files:** `src/lib/server/http.ts:47-55`
- **Failure Scenario:**
  `const raw = await req.text(); if (raw.length > maxBytes) ...` reads the entire request stream into V8 memory before checking the 64 KB limit, rather than checking `Content-Length` or streaming with a byte cap.

### [LOW] 1.6 `newCode()` has modulo bias on `CODE_ALPHABET`

**Status: FIXED — Existing newCode uses crypto.randomInt(alphabet.length), which is unbiased, rather than byte modulo. Added generated-code alphabet and uniqueness coverage.**
- **Files:** `src/lib/server/rooms.ts:14`, `src/lib/server/rooms.ts:32-35`
- **Failure Scenario:**
  `CODE_ALPHABET` has length 20 (`256 % 20 = 16`). `b % 20` maps byte values `240..255` to indices `0..15`, making the first 16 letters (`B..T`) 7.7% more likely per position than the last 4 letters (`V, W, X, Z`).

---

## 2. Realtime Sync, Client State & Polling (`useRoom` & `useCountdown`)
**Checked:** `src/lib/client/useRoom.ts`, `src/app/play/[code]/page.tsx`, `src/app/tv/[code]/page.tsx`, `src/app/play/[code]/RoomScreen.tsx`, `src/app/play/[code]/HostMenu.tsx`.

### [MEDIUM] 2.1 `useRoom` does not clear `error`, `actionError`, or `offline` when `code` changes

**Status: FIXED — Existing room-change effect clears view/error/actionError/offline. Added room-aware fetch guards and in-flight tracking so old responses cannot restore errors or block the next room; equal-version snapshots are ordered by server time. Real React hook regressions cover pending room changes and late failures.**
- **Files:** `src/lib/client/useRoom.ts:34-39`
- **Failure Scenario:**
  When a room transitions to a fresh room (`view.movedTo`) or `code` prop changes, the effect resets `room.current = code`, `version.current = 0`, and `setView(null)`, but leaves `error`, `actionError`, and `offline` untouched until the first fetch completes. If the old room had set an `error` or `actionError`, it flashes on the new room screen.

### [MEDIUM] 2.2 `mutate()` compares whole state via `JSON.stringify(draft) === JSON.stringify(room.state)` on every read poll

**Status: FIXED — getView now detects upkeep writes through lazy nested change tracking instead of serializing the whole state twice. CAS no-op comparison uses isDeepStrictEqual without allocating JSON strings. Tests cover unchanged polls, nested writes, chain transitions, and untouched assets.**
- **Files:** `src/lib/server/rooms.ts:86`, `src/lib/server/rooms.ts:207-210`
- **Failure Scenario:**
  On every `GET /api/rooms/[code]` poll from the TV and up to 12 phones (every 1.2s–4s), `getView` clones the entire `HubState` (`structuredClone(state)`), runs `maintainHub`, and then serializes both `probe` and `state` with `JSON.stringify()` to check if anything changed. During **Doodle** (up to 12 chains × 8 steps × 80 strokes × 200 points) or **Word Rush** (where `s.item.solutions` stores every valid word path on the board in the room state), `state` is 100 KB–300 KB of JSON, causing multi-megabyte allocations and CPU spikes per second on serverless functions.

### [LOW] 2.3 `useCountdown` stops updating once `serverNow()` passes `endsAt` if the initial render before interval clear saw `1s`

**Status: SKIPPED — The alleged stopped interval does not exist: the 250 ms interval continues at zero, and the effect already observes view.now. A real React hook regression reaches zero, recovers after an offset jump with the same deadline, then returns to zero. No countdown behavior change needed.**
- **Files:** `src/lib/client/useRoom.ts:169-182`
- **Failure Scenario:**
  `useCountdown` uses `const [, setShown] = useState(0)` where `setShown(Math.ceil(Math.max(0, endsAt - serverNow()) / 1000))` triggers re-renders on a 250ms interval. That works while `endsAt` is fixed, **except** when `offset.current` is updated by `accept()` on a poll response without `endsAt` changing: if `setShown` already reached `0`, and `offset.current` shifts so `endsAt - serverNow()` is now positive (or vice versa), it recovers within 250ms; however, `serverNow` is a stable `useCallback(..., [])`, so `useCountdown` never re-runs its effect when `offset.current` jumps.

---

## 3. Presence & Host Succession
**Checked:** `src/lib/hub/engine.ts:20-27`, `src/lib/hub/engine.ts:226-267`, `src/lib/server/rooms.ts:186-193`.

### [MEDIUM] 3.1 Original host reclaiming host (`awayHostId`) does not check whether a new host was explicitly chosen unless `passHost` was used, and `awayHostId` is lost if a second succession occurs after the original host is removed

**Status: SKIPPED — Automatic reclaim is an explicit existing product rule, documented in HubState and tested in hub.test.ts. Explicit passHost, selectGame, gameSettings, and startGame already clear awayHostId. Added a configuration/reconnect regression. Remembering the original host rather than every temporary stand-in is deliberate; changing that policy would require a product decision.**
- **Files:** `src/lib/hub/engine.ts:236-262`
- **Failure Scenario:**
  1. Player A is host and goes offline (`isConnected(presence, A) === false`). After 30s (`HOST_GRACE_MS`), host passes to Player B and `hub.awayHostId = A`.
  2. Suppose Player A's phone wakes up briefly in their pocket 40 minutes later (single background tab poll) while Player B is actively running a game or configuring settings: `away && away.id !== hub.hostId && isConnected(presence, away.id, now)` immediately yanks host away from Player B back to Player A mid-action, and then when Player A's phone sleeps again 15s later, the room is stuck for another 30s–120s waiting on Player A!
  3. While `hub.awayHostId` is set to A, if B also goes offline, `hub.awayHostId ??= hub.hostId` keeps A. If the new host C then removes A (`removePlayer`), `if (hub.awayHostId === id) hub.awayHostId = null;` clears `awayHostId`, so B is forgotten as well.

---

## 4. Game Subsystem: Sway (`src/games/sway`)
**Checked:** `src/games/sway/engine.ts`, `src/games/sway/module.ts`, `src/games/sway/view.ts`, `src/games/sway/screens.tsx`, `src/games/sway/types.ts`.

### [HIGH] 4.1 `finishReview` throws a `400 GameError` and permanently traps the game in `"review"` if all approved cards are filtered out by `maxHeat`

**Status: FIXED — Existing buildQueue treats approved custom cards as host-vetted and applies maxHeat only to built-in/house cards. Added a custom-only crowd regression with every approved card above maxHeat.**
- **Files:** `src/games/sway/engine.ts:103-112`, `src/games/sway/engine.ts:114-131`, `src/games/sway/engine.ts:313-319`
- **Failure Scenario:**
  In Crowd mode (`mode: "crowd"`, `crowd.pool: "custom"`), players submit cards with heat 1–3, or the host edits card heat during review. If `settings.maxHeat` is `1` (or `2`) and every approved submission has `card.heat > settings.maxHeat`:
  - `buildQueue` filters `custom` by `heatOk` (`c.heat <= s.maxHeat`), returning `[]`.
  - `beginGame` throws `new GameError("No cards match these settings. Add decks, raise the heat, or approve more cards.")`.
  - Because the game is already running (`state.phase === "review"`), the host **cannot** change `settings.maxHeat` or `settings.decks` (`applyHubAction` case `"gameSettings"` throws `"Settings can only change between games."`), and if all submissions were already reviewed or rejected, the host cannot start the game and must end the game and lose all player submissions.

### [MEDIUM] 4.2 `keep` phase fails to auto-resolve when all remaining eligible voters have voted if no eligible voters are currently `connected`

**Status: FIXED — Existing result exit avoids non-host keep voting when no eligible voter is connected; completion requires a nonempty connected eligible set (or no eligible seats), with timeout as fallback. Added author-only and all-eligible-offline regressions.**
- **Files:** `src/games/sway/engine.ts:241-256`
- **Failure Scenario:**
  In `checkComplete`:
  ```ts
  } else if (state.phase === "keep" && round.keep && !round.keep.resolved && state.settings.keepThreshold !== "host") {
    const eligible = round.keep.eligible.filter((id) => active.includes(id));
    if (Object.keys(round.keep.votes).length > 0 && eligible.every((id) => id in round.keep!.votes)) {
      resolveKeep(state);
    }
  }
  ```
  Wait: if the card author is the only connected player (or all non-author players briefly drop presence right after one non-author casts a `keepVote`), `eligible` is `[]`, so `eligible.every(...)` is `true` and it immediately resolves `keep` before other non-author players who reconnect 2 seconds later can vote! Conversely, in `leaveResult` (`src/games/sway/engine.ts:192-198`), `eligible` is computed from `round.participants` without checking if any eligible participant is connected, so if the only non-author participant disconnected during the round, the game still enters the 20s `"keep"` phase with nobody connected who is allowed to vote.

### [LOW] 4.3 `authorReveal: "never"` leaks the card author during the `"keep"` phase

**Status: FIXED — In never mode, all round participants may Keep/Toss and the view suppresses isAuthor. The phone also checks authorReveal before its author-only waiting branch. Real phone rendering/click tests verify both buttons, recorded votes, and early resolution after every eligible phone votes; each/end modes still exclude authors.**
- **Files:** `src/games/sway/engine.ts:191-196`, `src/games/sway/view.ts:62-75`
- **Failure Scenario:**
  Even when `settings.authorReveal === "never"`, `leaveResult` sets `eligible = round.participants.filter((id) => id !== round.card.authorId)`. During the `"keep"` phase:
  1. Every player EXCEPT the author gets the Keep/Toss voting prompt (`me.canVoteKeep`), while the author sees the non-voting screen ("Authors don't vote on their own card"), which is visible to anyone glancing at phones or in `doneIds` (`round.keep.votes`).
  2. The `keep.eligible` count is `participants.length - 1`, and once everyone else votes, the single participant not in `doneIds` on the TV strip is revealed as the author.

---

## 5. Game Subsystem: Rounds — Bluffinitions, Trivia Night, Close Call (`src/games/rounds`)
**Checked:** `src/games/rounds/module.ts`, `src/games/rounds/screens.tsx`, `src/games/rounds/content.ts`, `src/games/rounds/packs.ts`.

### [MEDIUM] 5.1 Bluffinitions (`bluff`) gets stuck for the full 30s vote timer when all players submit the same fake definition

**Status: FIXED — Bluff locks single legal choices for connected players and reveals directly when none has a meaningful choice. Forced truth picks award zero discovery points; submitting the true definition and voluntarily finding it still award +2. Mixed forced/voluntary and offline-seat regressions cover scoring and a single phase transition.**
- **Files:** `src/games/rounds/module.ts:104-125`, `src/games/rounds/module.ts:394-409`
- **Failure Scenario:**
  In `bluff`:
  1. Suppose 3 players all submit the same obvious joke/fake definition (e.g., `"a type of cheese"`), or 2 connected players submit the same fake while the 3rd player timed out.
  2. In `close()`, `options` has 2 entries: `{ id: "0", truth: true, owners: [] }` and `{ id: "1", label: "a type of cheese", truth: false, owners: [p1, p2, p3] }`.
  3. Because `options.length === 2` (`!== 1`), the game enters `phase(s, "vote", 30, ctx)`.
  4. Now suppose all players actually submitted the **true** definition (`key(o.label) === key(text)` matches the `"truth"` option): then `options.length === 1` and `close()` skips `"vote"` and goes straight to `reveal()`.
  5. **However**, what if 2 players submit the true definition, and 1 player (`p3`) submits a fake definition, and then `p3` disconnects (or is the only person who doesn't own the fake)?
     Look at `maintain()` lines 397-400:
     ```ts
     const eligible =
       s.phase === "vote"
         ? active.filter((id) => s.options.some((o) => !o.owners.includes(id)))
         : active;
     ```
     For `p3` (who wrote the only fake definition), the `"truth"` option has `owners: [p1, p2]`, which does **not** include `p3`! So `p3` is `eligible` and can only vote for the truth.
     Now consider the reverse: `p1, p2, p3` all submit the **same fake definition**, and nobody submits the truth. Then `options` has:
     - Option A (truth): `owners: []`
     - Option B (shared fake): `owners: [p1, p2, p3]`
     Every player is blocked from voting for Option B (`if (s.id === "bluff" && o.owners.includes(actor.id)) throw new GameError("Choose someone else's definition.")`), so every player is forced to see only Option A (the truth) as their sole clickable choice, making the entire vote phase pointless and gifting everyone +2 discovery points automatically!

### [MEDIUM] 5.2 Bluffinitions (`bluff`): a player who submits the true definition is still allowed to vote in the `"vote"` phase and earn double discovery points (+4 instead of +2) or feed fake authors points

**Status: FIXED — Existing true-definition writers are pre-locked to truth, blocked from changing that choice, and awarded discovery points once. Added mixed truth/fake round coverage for completion and exact scores.**
- **Files:** `src/games/rounds/module.ts:104-125`, `src/games/rounds/module.ts:154-162`, `src/games/rounds/module.ts:327-336`, `src/games/rounds/module.ts:397-400`
- **Failure Scenario:**
  When Player A submits a definition that matches the real answer (`key(o.label) === key(text)`):
  1. `close()` adds Player A to `truth.owners` (`found.owners.push(id)`).
  2. If at least one other player submitted a fake definition, `options.length >= 2`, so the game enters `"vote"`.
  3. In `"vote"`, Player A's phone checks `o.own` (which is `true` on the truth option!), so the UI disables the truth option for Player A (`Choose someone else's definition`), **forcing Player A to vote for a fake definition**!
  4. Worse: because `s.options.some((o) => !o.owners.includes(id))` is `true` for Player A (since Player A does not own the fake option), `maintain()` **waits for Player A to vote** (`eligible` includes Player A) before ending the vote phase! So Player A, who already guessed the exact truth in the `answer` phase, is forced to give +1 point to someone else's fake definition in order for the round to advance!

### [MEDIUM] 5.3 Close Call (`closecall`) rejects valid integer answers in scientific notation or negative numbers, and `Number(text)` collapses `"0"`, `"0.0"`, `"00"` keys inconsistently with `submissions`

**Status: FIXED — Existing Close Call construction omits floor when a player estimate is zero, merging numeric spellings into n:0. Added zero-answer betting/payout coverage. Negative/scientific input remains intentionally outside the advertised nonnegative decimal input format.**
- **Files:** `src/games/rounds/module.ts:127-131`, `src/games/rounds/module.ts:169-170`
- **Failure Scenario:**
  In `closecall`, if the real answer in `NUMBERS` is `0` and no player submits `0`, `s.options` always starts with `{ id: "floor", label: "0 · The floor", owners: [], number: 0, odds: 6 }`. If a player submits `"0"`, `byNumber` ALSO creates `{ id: "n:0", label: "0", owners: [id], number: 0, odds: ... }`. Then in `reveal()`:
  ```ts
  const eligible = s.options.filter((o) => o.number! <= Number(s.item.answer));
  const best = Math.max(...eligible.map((o) => o.number!));
  const win = eligible.find((o) => o.number === best);
  ```
  When `best === 0`, `eligible.find((o) => o.number === 0)` returns the **first** match, which is `"floor"` (`id: "floor"`), **not** `"n:0"`! Any player who bet their chips on the player's `"0"` estimate (`id: "n:0"`) loses their bet even though `0` was the winning number!

---

## 6. Game Subsystem: Arcade (`src/games/arcade` — 10 Games)
**Checked:** `src/games/arcade/module.ts`, `src/games/arcade/words.ts`, `src/games/arcade/content.ts`, `src/games/arcade/screens.tsx`.

### [HIGH] 6.1 Word Rush (`wordrush`) stores the entire `solutions` dictionary map (`Record<string, number[]>`) inside the persisted room JSONB state on every round

**Status: FIXED — Existing Word Rush state stores only the top 30 reveal solutions. Validation remains independent of those samples. Added persisted-path cap and accepted-word coverage.**
- **Files:** `src/games/arcade/words.ts`, `src/games/arcade/module.ts:57`, `src/games/arcade/module.ts:154`, `src/games/arcade/module.ts:449-453`
- **Failure Scenario:**
  `letterBoard()` solves the 5×5 Boggle board for all valid words (often 150–400 words, each with an array of tile indices) and assigns the full `solutions` object into `s.item.solutions` on `State`.
  - `view()` only ever sends the top 30 longest solutions during `reveal` (`.slice(0, 30)`), and `apply()` validates player paths with `pathWord(s.item.board, 5, a.path)` + `WORDS.has(word)` (it never reads `s.item.solutions`!).
  - Yet `s.item.solutions` (all 150–400 words and paths) is stored inside `rooms.state` in Supabase and cloned/re-written on **every single word found by every player** (~50–150 database writes per 90-second round), inflating every CAS write and read payload by ~15–30 KB unnecessarily.

### [MEDIUM] 6.2 Calling `pause` twice (or `addTime` while paused) overwrites `s.pausedAt` and corrupts `startedAt`, `watchAt`, and `finishedAt` on `resume`

**Status: FIXED — Existing pause guard preserves the first pausedAt; remainingBonus uses extended timer.total and a logical paused deadline. Added double-pause, paused advance, and extended-round bonus regressions.**
- **Files:** `src/games/arcade/module.ts:571-583`, `src/lib/hub/kit.ts:75-92`
- **Failure Scenario:**
  Look at `src/games/arcade/module.ts:571-583`:
  ```ts
  if (a.type === "pause" && s.timer.endsAt !== null) s.pausedAt = ctx.now;
  if (a.type === "resume" && s.pausedAt !== null) {
    const delta = ctx.now - s.pausedAt;
    s.startedAt += delta;
    ...
    s.pausedAt = null;
  }
  timerAction(s.timer, a, ctx.now);
  ```
  Wait: what if the host pauses the game (`s.pausedAt = T1`, `s.timer.endsAt = null`, `s.timer.pausedMs = 45000`), and then while paused, the host taps **+30s (`addTime`)**?
  In `timerAction` (`src/lib/hub/kit.ts:86-91`):
  - When paused, `addTime` increases `timer.pausedMs += extra` and `timer.total += extra`.
  - When the host later taps `resume`, `s.startedAt += (T2 - T1)` shifts `startedAt` only by the pause duration, which is fine for `taptarget` elapsed time.
  - **However**, what if a player finished *before* the host tapped `+30s` (`addTime`), or finishes *after* `+30s`?
    Look at `remainingBonus` (`src/games/arcade/module.ts:242-254`):
    ```ts
    ((s.timer.endsAt ?? p.finishedAt) - p.finishedAt) / (s.settings.seconds * 1000)
    ```
    1. It divides by `s.settings.seconds * 1000` instead of `s.timer.total ?? s.settings.seconds * 1000`, so after `addTime`, anyone finishing with > `s.settings.seconds` remaining gets clamped at 100% bonus.
    2. Worse: if `reveal(s, ctx)` is triggered by the host clicking **Skip / Advance** early (`a.type === "advance"`) or after a pause that wasn't resumed before advancing (`s.phase === "play"` -> `close(s, ctx)` -> `reveal(s, ctx)`), `stage(s, "reveal", ...)` is called **after** `results(s, id)` in `reveal()`, so during `results(s, id)`, if the round was **paused** when the host clicked Advance, `s.timer.endsAt` is `null`!
    When `s.timer.endsAt` is `null`, `(s.timer.endsAt ?? p.finishedAt) - p.finishedAt` evaluates to `p.finishedAt - p.finishedAt = 0`! Every player who finished early loses **100% of their speed bonus** (`remainingBonus` returns `0`) if the host advances while paused!

### [MEDIUM] 6.3 Pattern Panic (`patternpanic`): `watch` and `pattern` use `ctx.now` instead of `logicalNow(s, ctx)` or `ctx.receivedAt`

**Status: FIXED — Existing Watch timestamps use ctx.receivedAt with ctx.now fallback, eliminating CAS processing delay from the watch window. Added a delayed-request regression. Pause rejects input, and resume already shifts watchAt.**
- **Files:** `src/games/arcade/module.ts:666-680`
- **Failure Scenario:**
  In `patternpanic`, when a player taps "Watch", the server sets `p.watchAt = ctx.now` and the client animates the sequence locally for `800 + p.level * 650` ms. As soon as the client animation finishes, the player taps the pattern and sends `a.type === "pattern"`.
  If the `watch` request experienced even a 250ms network/CAS retry delay on the server (`ctx.now > ctx.receivedAt`), `p.watchAt` on the server is set later than when the client started playing the animation. When the player taps the 1-step or 2-step sequence quickly, the server checks `ctx.now < watchEnd(p)!` and throws `409 GameError("Watch the whole sequence first.")`, rejecting a valid sequence input!

### [LOW] 6.4 Tile Tangle (`tiletangle`): `view()` recomputes `checkTiles(s.item.letters, p.layout)` on every poll for every player

**Status: SKIPPED — view checks only the viewing player's layout, not every player. checkTiles scans at most the submitted tiles and uses Set.has dictionary lookups; it does not scan the 270,000-word dictionary. Keeping authoritative server checks plus immediate client feedback is appropriate. Added viewer-specific validation coverage; no cache complexity introduced.**
- **Files:** `src/games/arcade/module.ts:471`
- **Failure Scenario:**
  Every time a phone polls `getView`, `view()` runs `checkTiles(s.item.letters, p.layout)` (which scans the 9×9 grid and checks every word against the 270,000-word `WORDS` Set), even though the client (`src/games/arcade/screens.tsx`) also imports and runs `checkTiles` locally.

---

## 7. Game Subsystem: Doodle (`src/games/doodle`)
**Checked:** `src/games/doodle/module.ts`, `src/games/doodle/screens.tsx`.

### [HIGH] 7.1 Doodle does not implement `onPlayerRemoved`, breaking active chains and stranding removed players' turns

**Status: FIXED — Doodle preserves submitted work and fixed rotation slots. Missing removed-player turns get explicit Player left pass entries. Replay captions use entry kind rather than author null, and ready counts exclude removed seats without discarding their drawing. Fixed slots are retained with the cross-review rebuttal and regression evidence below.**
- **Files:** `src/games/doodle/module.ts:302-406`
- **Failure Scenario:**
  `doodle` omits `onPlayerRemoved` completely. When the host removes a player mid-game (`removePlayer`):
  1. `s.players` still contains the removed player's `id`, and `s.chains` still has their chain.
  2. In `passOn` (`src/games/doodle/module.ts:218-225`):
     ```ts
     if (!(id in s.submissions) && !ctx.players.some((p) => p.id === id)) return;
     ```
     Because the removed player is no longer in `ctx.players`, `passOn` **skips pushing an entry** to `chain` on the step where the removed player was supposed to draw or guess!
  3. On the **next** step (`s.step + 1`), `s.step % 2` flips the room phase from `"draw"` to `"guess"` (or `"guess"` to `"draw"`). Now the next live player receives that chain, which **did not get an entry pushed** in the previous step!
     - Although `promptFor(chain, s.phase)` searches backward for a `"word"`/`"guess"` or `"draw"`, if the removed player missed step 0 (`"draw"`), the chain only has `[{ kind: "word" }]`. On step 1 (`"guess"`), the next player is asked to **guess a drawing**, and `promptFor(chain, "guess")` falls back to returning `{ kind: "word", text: "A penguin on a skateboard" }`.
     - Look at `src/games/doodle/screens.tsx` for what happens in `"guess"` phase when `prompt.kind === "word"`: the guess screen renders `<Canvas strokes={prompt.strokes ?? []} readOnly />` (a completely **blank** canvas because `prompt.strokes` is `undefined`!) and asks the player "What is this drawing?", forcing them to guess from an empty white rectangle!

### [HIGH] 7.2 Doodle `replay` crashes if all players disconnect and `passOn` produces a chain with 0 or 1 entry, or when `s.chains` is indexed without bounds check

**Status: SKIPPED — Every chain starts with a word, replay indices are validated at the action boundary, and nextReplay already handles a one-entry chain. The reported zero-entry/out-of-range state is not reachable through valid actions. Added invalid-index and single-entry replay regressions; the removal parity issue is fixed under 7.1.**
- **Files:** `src/games/doodle/module.ts:238-244`, `src/games/doodle/module.ts:282-290`
- **Failure Scenario:**
  In `nextReplay`, `s.replayEntry < s.chains[s.replayChain].entries.length - 1` advances through entries. Because `start()` seeds each chain with 1 `"word"` entry, `entries.length` is at least 1. However, if a player was removed on step 0 and all subsequent players on that chain were also removed, `entries.length` is `1` (only the initial word, no drawings or guesses), so the replay shows a chain with no drawings at all.

---

## 8. Game Subsystem: Mafia (`src/games/mafia`)
**Checked:** `src/games/mafia/module.ts`, `src/games/mafia/screens.tsx`.

### [HIGH] 8.1 Mafia `"roles"` phase fails to auto-advance if any living player is momentarily disconnected (`active.length === s.alive.length`)

**Status: FIXED — Mafia roles now checks every living player's recorded ready acknowledgement, independent of current connectivity. Unacknowledged roles still wait, with an explicit host cue to start the night. Tests cover both cases.**
- **Files:** `src/games/mafia/module.ts:304-312`
- **Failure Scenario:**
  Look at `maintain()` in `src/games/mafia/module.ts:304-312`:
  ```ts
  const active = s.alive.filter((id) => ctx.connected(id));
  if (
    s.phase === "roles" &&
    active.length === s.alive.length &&
    active.length > 0 &&
    active.every((id) => s.ready.includes(id))
  )
    night(s, ctx);
  ```
  1. Every player taps "Got it / Ready" (`s.ready` contains all 6 players in `s.alive`), except when the 6th player taps "Ready", Player 1's phone locked 16 seconds ago (`ctx.connected(p1) === false`, even though `s.ready.includes(p1)` is **already `true`**!).
  2. Because `active.length === s.alive.length` is `false` (`5 !== 6`), `maintain()` **refuses to advance to `night`** even though **100% of `s.alive` players have already tapped Ready** (`s.ready.length === s.alive.length`)!
  3. Worse: `"roles"` has **no timer** (`s.timer = noTimer()`) and **no `hostCue`** (`meta.hostCue` is only set for `"dawn"` and `"verdict"`, not `"roles"`!), so the game is completely stalled until the host notices and manually taps Advance.
  4. Why did the code check `active.length === s.alive.length && active.every((id) => s.ready.includes(id))` instead of `s.alive.every((id) => s.ready.includes(id))`? Because `active` is a subset of `s.alive`, `active.length === s.alive.length && active.every(...)` is strictly weaker and more fragile than `s.alive.every((id) => s.ready.includes(id))`—it blocks the game even when the disconnected player *already clicked Ready* before locking their phone!

### [MEDIUM] 8.2 Mafia `onPlayerRemoved` during `"dawn"` or `"verdict"` leaves `s.eliminated` pointing to a removed player or skips day/night context if `checkWin` doesn't fire

**Status: SKIPPED — eliminated and history deliberately retain the prior elimination as historical context. Removing a seat does not discard dawn/verdict or advance them automatically; checkWin may legitimately finish the game. Added removal regressions for both phases and their subsequent host-controlled day/night transitions.**
- **Files:** `src/games/mafia/module.ts:337-349`
- **Failure Scenario:**
  If the sole Detective or Doctor is removed during `"night"` after everyone else already submitted their `ready`, `onPlayerRemoved` removes them from `s.alive` and `s.ready`, and `maintain()` then advances to `dawn()`. However, if a player is removed during `"roles"` after everyone else is `ready`, `maintain()` only runs if `active.length === s.alive.length`.

---

## 9. Game Subsystem: Think Alike (`src/games/thinkalike`)
**Checked:** `src/games/thinkalike/module.ts`, `src/games/thinkalike/prompts.ts`, `src/games/thinkalike/screens.tsx`.

### [MEDIUM] 9.1 `split` action in `"group"` phase can create duplicate group `key`s or clobber another group if a normalized answer collides

**Status: FIXED — Removal during group now reveals when at most one group remains, matching closeAnswers. The claimed split/key collision does not reproduce: normalized groups are indivisible, and splitting one merge preserves unrelated merges. Added tests for both the confirmed removal stall and split invariants.**
- **Files:** `src/games/thinkalike/module.ts:242-254`
- **Failure Scenario:**
  In `apply()` case `"merge"` (`src/games/thinkalike/module.ts:231-240`), the host merges group `from` into group `to` (`to.members.push(...from.members)`).
  If the host merges Group A into Group B, and then later merges Group B into Group C, and then clicks `"split"` on Group C:
  `split` calls `groupAnswers(Object.fromEntries(g.members.map((id) => [id, s.answers[id]])))`, which splits ALL of Group A, B, and C at once. That's expected, **except** if `onPlayerRemoved` ran while in `"group"` (`src/games/thinkalike/module.ts:296-304`):
  - `onPlayerRemoved` deletes `s.answers[id]`, removes `id` from `g.members`, and filters out empty groups.
  - If only 1 group remains in `s.groups` after `onPlayerRemoved`, the game stays stuck in `"group"` with a single group until the host manually advances (even though `closeAnswers` normally skips `"group"` when `s.groups.length <= 1`).

### [MEDIUM] 9.2 Think Alike `winners()` returns `[]` (no winner awarded a trophy) if the highest scorer holds the black sheep and everyone else is at `0` points (or if all players hold 0 points)

**Status: SKIPPED — leaders intentionally awards only positive-score winners, and Black Sheep explicitly prevents its holder winning. Zero eligible points therefore produce no trophy. Running scores remain actual earned scores; the screens identify the sheep and recap uses eligible winnerIds. Added eligibility regression; no scoring-rule change warranted.**
- **Files:** `src/games/thinkalike/module.ts:287-295`, `src/lib/hub/kit.ts:95-100`
- **Failure Scenario:**
  In `thinkAlike.winners(s)`:
  ```ts
  const eligible = Object.fromEntries(
    Object.entries(s.scores).filter(([id]) => !(s.settings.sheep && id === s.sheep)),
  );
  return leaders(eligible);
  ```
  This is intentional for the Black Sheep rule ("you can't win holding it"), **but** look at `someoneWon(s)` (`src/games/thinkalike/module.ts:127-132`):
  If Player A reaches `target` (e.g. 8 points) while holding the Black Sheep (`id === s.sheep`), `someoneWon(s)` is `false` (game continues). On the next round, if Player B takes the Black Sheep (`s.sheep = playerB`) and nobody in Player A's group scores, Player A now has `>= target` and `id !== s.sheep`, so `someoneWon(s)` ends the game at the end of that round. That part works.
  **However**, during `"reveal"` on the final round, `buildView` only computes `winnerIds` when `s.phase === "recap"` (`src/games/thinkalike/module.ts:181-190`), while `meta.scores` is passed unmodified to the Hub (`s.scores` including the Black Sheep holder!). As a result, the TV/phone top score strip and any hub-level score sorting rank the Black Sheep holder in 1st place right up until the recap screen.

---

## 10. Game Subsystem: Two Truths & a Lie (`src/games/twotruths`)
**Checked:** `src/games/twotruths/module.ts`, `src/games/twotruths/screens.tsx`.

### [HIGH] 10.1 During `"write"`, once at least one player submits, disconnected players prevent auto-advance AND the expired timer never restarts nor advances if any connected player hasn't submitted!

**Status: FIXED — An empty write timeout extends the same phase timer without bumping phaseId, so existing host controls remain valid. Reveals now supply a host cue. Tests also verify that a partially submitted round advances on timeout; the heading's alleged submitted-entry stall does not reproduce.**
- **Files:** `src/games/twotruths/module.ts:266-277`
- **Failure Scenario:**
  Look closely at `maintain()` in `src/games/twotruths/module.ts:266-277`:
  ```ts
  if (s.phase === "write") {
    const active = ctx.players
      .filter((p) => ctx.connected(p.id))
      .map((p) => p.id);
    const allDone = active.length > 0 && active.every((id) => s.entries[id]);
    if (
      (timerExpired(s.timer, ctx.now) || allDone) &&
      Object.keys(s.entries).length > 0
    )
      beginGuessing(s, ctx);
    else if (timerExpired(s.timer, ctx.now) && ctx.players.some((p) => ctx.connected(p.id)))
      setPhase(s, "write", 60_000, ctx.now); // nobody finished: give a minute more (if anyone's here)
  }
  ```
  Wait—look at what happens when **nobody** has submitted (`Object.keys(s.entries).length === 0`) and the write timer expires:
  1. `setPhase(s, "write", 60_000, ctx.now)` resets `s.timer` to a new 60-second timer (`s.timer.total = 60_000`), and bumps `s.phaseId++`.
  2. Look at `src/games/twotruths/module.ts:212`:
     ```ts
     if (a.type !== "write" && a.phaseId !== undefined && Number(a.phaseId) !== s.phaseId)
       throw new GameError("That turn has moved on.", 409);
     ```
     If the host clicks **Pause**, **+30s**, or **Advance** right as the timer expires and `phaseId` bumps, their action is rejected (`409`) or dropped (`if (Number(a.phaseId) !== s.phaseId) return;`).
  3. **Even worse**: look at what happens in `"guess"` phase (`src/games/twotruths/module.ts:278-282`) when the **author** is the only person who hasn't disconnected, OR when there are 3 players (`A`, `B`, `C`), `A` is the author, `B` votes, and `C` disconnects (`ctx.connected(C) === false`):
     - `active` is `[B]`. `B` is in `s.votes`, so `allVoted` is `true` and it immediately reveals.
     - Now suppose `B` and `C` **both** havent voted yet when the 20s timer expires (`Object.keys(s.votes).length === 0`): `timerExpired(s.timer, ctx.now)` is `true`, so `revealTurn(s, ctx)` runs with 0 votes (`fooled = 0`, `caught = 0`), and then sets `setPhase(s, "reveal", null, ctx.now)`.
     - Look at `buildView` (`src/games/twotruths/module.ts:122-157`): **`meta.hostCue` is NEVER set in Two Truths!**
       In `src/lib/hub/engine.ts:231-234`:
       ```ts
       function waitingOnHost(hub: HubState, presence: Presence, now: number) {
         ...
         return Boolean(meta.hostCue) || meta.pausedMs !== null || meta.endsAt === null;
       }
       ```
       Because `meta.endsAt === null` in `"reveal"`, `waitingOnHost` is `true`, **but** on the TV and phone screens, `meta.hostCue` is `undefined`, so the TV banner ("Waiting on host to...") never appears in Two Truths!

### [MEDIUM] 10.2 `onPlayerRemoved` in Two Truths corrupts `s.turn` when removing a player whose index in `s.order` is `< s.turn`

**Status: FIXED — Removal deletes entries and removes earlier/future order slots, decrementing turn for earlier slots while preserving the current author. stageKey includes phaseId, so replacing the current author resets the screen even at the same turn index. Added both regressions.**
- **Files:** `src/games/twotruths/module.ts:290-304`
- **Failure Scenario:**
  Look at `onPlayerRemoved` in `src/games/twotruths/module.ts:290-304`:
  ```ts
  onPlayerRemoved(s, id, ctx) {
    delete s.votes[id];
    delete s.scores[id];
    if (s.phase === "write") delete s.entries[id];
    // If the removed player was on the spot, move on.
    if ((s.phase === "guess" || s.phase === "reveal") && author(s) === id) {
      s.order.splice(s.turn, 1);
      s.turn--;
      nextTurn(s, ctx);
    } else {
      const idx = s.order.indexOf(id);
      if (idx > s.turn) s.order.splice(idx, 1);
    }
  }
  ```
  1. If `idx > s.turn`, the removed player is spliced out of `s.order`, shrinking `s.order.length` by 1 while `s.turn` stays the same.
  2. If `idx < s.turn` (the removed player already had their turn earlier in the game), `id` is **left in `s.order`** and `s.entries[id]` is **not** deleted, so `s.order.length` in the badge (`Player ${s.turn + 1} of ${s.order.length}`) still counts the removed player, whereas removing a player who hasn't gone yet (`idx > s.turn`) shrinks `s.order.length` mid-game!
  3. Worse: if the removed player is the current author (`author(s) === id`) during `"guess"`, `s.order.splice(s.turn, 1); s.turn--; nextTurn(s, ctx);` immediately jumps to the next player's `"guess"` phase with `s.turn` unchanged (e.g. still `0`), so `stageKey` (`${s.phase}:${s.turn}` = `"guess:0"`) **does not change**! Because `stageKey` is identical (`"guess:0"` -> `"guess:0"`), client components keyed by `stageKey` and sound cues triggered by `stageKey` fail to reset/fire for the new author!

---

## 11. Game Subsystem: Sports — Club 9 Mini Golf & 8-Ball Pool (`src/games/sports`)
**Checked:** `src/games/sports/golf.ts`, `src/games/sports/pool.ts`, `src/games/sports/physics.ts`, `src/games/sports/screens.tsx`.

### [HIGH] 11.1 8-Ball Pool (`pool.ts`): `nextPlayer` passes the turn to disconnected players, stalling the game for 45–90 seconds per turn (`noTimer` if `shotSeconds === 0`)

**Status: FIXED — Existing team-based shooter selection skips disconnected teammates, and host advance can pass the cue; configured turn timers are bounded, with no zero-second option. Added connected-opponent selection coverage. The cited nextPlayer/order implementation is stale.**
- **Files:** `src/games/sports/pool.ts:127-133`, `src/games/sports/pool.ts:349-352`
- **Failure Scenario:**
  In `src/games/sports/pool.ts:127-133`:
  ```ts
  function nextPlayer(s: PoolState, from: string): string {
    const idx = s.order.indexOf(from);
    for (let step = 1; step <= s.order.length; step++) {
      const id = s.order[(idx + step) % s.order.length];
      if (s.teamOf[id] !== s.teamOf[from]) return id;
    }
    return s.order[0];
  }
  ```
  - Unlike Mini Golf (`activeOrder` in `src/games/sports/golf.ts:108-114` which filters `s.order` by `ctx.connected(id)`), Pool's `nextPlayer` **never checks `ctx.connected(id)`**!
  - In a 2v2 (4-player) Pool game, if one player on Team B locks their phone or drops offline while their teammate on Team B is connected and active, `nextPlayer` still hands the cue to the offline player!
  - Even worse: Pool allows `shotSeconds: 0` ("No limit" — `src/games/sports/pool.ts:288`), which sets `s.timer = noTimer()`. If the turn passes to a disconnected player when `shotSeconds === 0`, `maintain()` (`src/games/sports/pool.ts:384-396`) **never times out**, and there is no host "advance/skip turn" action in `pool.apply()`! The entire Pool match is permanently deadlocked unless the host kicks the player from the room.

### [HIGH] 11.2 8-Ball Pool (`pool.ts`): Pocketing the 8-ball on the break is treated as an instant loss instead of re-spotting or winning

**Status: FIXED — Existing break resolution awards no eight-ball loss and re-spots a pocketed eight; scratch still grants ball in hand. Added an actual simulated eight-on-break shot plus scratch resolution coverage.**
- **Files:** `src/games/sports/pool.ts:165-178`
- **Failure Scenario:**
  In `resolveShot` (`src/games/sports/pool.ts:165-178`):
  ```ts
  if (eightPocketed) {
    const cleared = myGroup !== null && remaining(s.balls, myGroup) === 0;
    const legalEight = cleared && !foul && firstHit === 8;
    return {
      ...
      winner: legalEight ? shooterTeam : otherTeam(shooterTeam),
      winReason: legalEight ? `${name} sank the 8-ball!` : ...
    };
  }
  ```
  On the break shot (`s.breaking === true`) or any open table (`myGroup === null`), `cleared` is `false`. If the 8-ball goes in on the break, `legalEight` is `false`, so the breaker **immediately loses the entire game** (`winner: otherTeam(shooterTeam)`), and even when `myGroup !== null`, if the shooter hits their last remaining group ball *and* pockets it *and* combinations the 8-ball in on the same shot, `firstHit === 8` is `false`, which correctly counts as an early 8-ball loss, **Wait**: what if the shooter's group was ALREADY cleared before the shot (`cleared === true`), and on the 8-ball shot they hit the 8-ball first (`firstHit === 8`), sink the 8-ball, AND a stray opponent ball is also knocked into a pocket on the same shot?
  Look at lines 155-161:
  ```ts
  const wrongFirst =
    myGroup !== null &&
    firstHit !== null &&
    (cleared ? firstHit !== 8 : groupOf(firstHit) !== myGroup);
  const foul = scratched || noContact || wrongFirst || (!s.breaking && pocketing.length === 0 && !sim.railAfterContact);
  ```
  That part allows sinking an opponent ball along with the 8-ball, **except** if `s.breaking` is `true` and the 8-ball is pocketed on the break: instead of re-spotting the 8-ball (standard 8-ball rules) or awarding a break win, it ends the match on shot #1 as a loss (`"sank the 8-ball early"`).

### [MEDIUM] 11.3 Club 9 Mini Golf (`golf.ts` & `physics.ts`): `stepWorld` overwrites `b.prev` before `stepGolf` checks segment-vs-cup intersection, making fast putts skip over the cup!

**Status: SKIPPED — Current physics uses a single 1/120-second simulation loop and checks cups/pockets each step. There is no stepWorld, stepGolf, or prev/substep overwrite in this checkout. Existing deterministic/putt coverage and a new fast-pocket regression pass; changing the physics for a nonexistent code path is unwarranted.**
- **Files:** `src/games/sports/physics.ts:276`, `src/games/sports/physics.ts:361-428`, `src/games/sports/golf.ts:52`
- **Failure Scenario:**
  Look at `stepGolf` in `src/games/sports/physics.ts:361-428`:
  1. At line 365, `stepGolf` calls `stepWorld([ball], w.walls, w.bumpers, dt, { ... })`.
  2. Inside `stepWorld` (`src/games/sports/physics.ts:276`), **before** moving the ball, it sets `b.prev = { x: b.x, y: b.y }`, and then moves `b.x += b.vx * subDt; b.y += b.vy * subDt`.
  3. However, `stepGolf` ALSO has `prev = { x: ball.x, y: ball.y }` saved in `simulateGolf` (`src/games/sports/golf.ts:52`):
     ```ts
     let prev: Vec = { x: b.x, y: b.y };
     for (let step = 0; step < MAX_STEPS; step++) {
       const res = stepGolf(b, course, DT, prev);
       prev = { x: b.x, y: b.y };
     ```
     Wait: inside `simulateGolf`, `prev` is `{ x: b.x, y: b.y }` BEFORE `stepGolf` is called, so `stepGolf` receives the true pre-step position as its `prev` parameter!
     **Wait**: look at what happens inside `stepGolf` when `ball` bounces off a wall or bumper inside `stepWorld`:
     - `prev` is the position before `stepWorld`, `ball` is the position after bouncing off the wall, so the straight line segment `segPointDist(course.cup, prev, ball)` cuts diagonally across the corner (not along the actual two-segment bounce path), AND in `stepPool` (`src/games/sports/physics.ts:448`), `segPointDist(p, b.prev, b)` uses `b.prev`, which was overwritten on **only the last substep** of `stepWorld` (`STEPS = 4` substeps per frame in `stepPool`)!
     - Because `stepWorld` runs `substeps = 4` and sets `b.prev = { x: b.x, y: b.y }` at the top of **each** substep (`src/games/sports/physics.ts:276`), after `stepWorld` returns to `stepPool`, `b.prev` only spans the final 1/4th of the frame's movement (`dt / 4`)! Any fast pool ball that passes over a pocket mouth during the first 3/4ths of the frame (`substep 0, 1, 2`) is **never checked against the pockets** until `substep 3`!

### [MEDIUM] 11.4 Club 9 Mini Golf (`golf.ts`): Reaching the 8-stroke limit (`MAX_STROKES = 8`) sets `ball.sunk = true` on the client during flight before the ball stops rolling

**Status: FIXED — Existing Golf separates done from holed, renders sunk only for actual hole-outs, and waits for every shot's until timestamp before revealing. Current cap is 12 strokes, not 8. Added a capped fairway shot regression covering visible outcome and animation hold.**
- **Files:** `src/games/sports/golf.ts:21-22`, `src/games/sports/golf.ts:357-363`, `src/games/sports/screens.tsx:167-178`
- **Failure Scenario:**
  In `golf.ts:357-363`:
  ```ts
  if (!sim.sunk && b.strokes >= MAX_STROKES) {
    // Mercy cap: pick up at 8 strokes (+1 penalty = 9) so nobody gets stuck.
    b.strokes = MAX_STROKES + 1;
    b.sunk = true;
  }
  ```
  Because `b.sunk = true` is set immediately on the server when the 8th stroke does not sink the ball:
  1. `s.lastShot` has `sunk: false` (`sim.sunk` is `false`), **but** `s.balls[id].sunk` is `true` and `s.balls[id].x, y` is the final resting spot (not the cup).
  2. On the TV and phones (`src/games/sports/screens.tsx:167-178`), once the shot animation finishes (`t >= shot.durationMs`), `liveBalls` renders every `b.sunk === true` ball as sunken/hidden in the cup (`if (b.sunk) continue;`), so the player's ball vanishes in the middle of the fairway as if it teleported into the hole, and `HOLE_OUT_HOLD_MS` (1400ms) is triggered (`allDone` is `true`), advancing the hole with the "Hole complete" celebration even though the player mercy-capped out on the fairway!

---

## Summary of Subsystem Coverage

| Subsystem | Files Audited | Status |
| :--- | :--- | :--- |
| **Room Lifecycle & Hub Engine** | `src/lib/hub/engine.ts`, `src/lib/hub/kit.ts`, `src/lib/hub/view.ts`, `src/lib/hub/types.ts`, `src/lib/server/rooms.ts`, `src/lib/server/store.ts`, `src/lib/server/http.ts`, `src/app/api/**` | Findings 1.1 – 1.6 |
| **Realtime Sync & Client Polling** | `src/lib/client/useRoom.ts`, `src/app/play/[code]/**`, `src/app/tv/[code]/**` | Findings 2.1 – 2.3 |
| **Presence & Host Succession** | `src/lib/hub/engine.ts`, `src/lib/server/rooms.ts` | Finding 3.1 |
| **Sway** | `src/games/sway/engine.ts`, `src/games/sway/module.ts`, `src/games/sway/view.ts`, `src/games/sway/screens.tsx` | Findings 4.1 – 4.3 |
| **Rounds (`bluff`, `trivia`, `closecall`)** | `src/games/rounds/module.ts`, `src/games/rounds/screens.tsx`, `src/games/rounds/content.ts`, `src/games/rounds/packs.ts` | Findings 5.1 – 5.3 |
| **Arcade (10 games)** | `src/games/arcade/module.ts`, `src/games/arcade/words.ts`, `src/games/arcade/content.ts`, `src/games/arcade/screens.tsx` | Findings 6.1 – 6.4 |
| **Doodle** | `src/games/doodle/module.ts`, `src/games/doodle/screens.tsx` | Findings 7.1 – 7.2 |
| **Mafia** | `src/games/mafia/module.ts`, `src/games/mafia/screens.tsx` | Findings 8.1 – 8.2 |
| **Think Alike** | `src/games/thinkalike/module.ts`, `src/games/thinkalike/prompts.ts`, `src/games/thinkalike/screens.tsx` | Findings 9.1 – 9.2 |
| **Two Truths & a Lie** | `src/games/twotruths/module.ts`, `src/games/twotruths/screens.tsx` | Findings 10.1 – 10.2 |
| **Sports (`minigolf`, `pool`)** | `src/games/sports/golf.ts`, `src/games/sports/pool.ts`, `src/games/sports/physics.ts`, `src/games/sports/screens.tsx` | Findings 11.1 – 11.4 |


## Initial-round Validation — 2026-10-13

- `pnpm test`: **17 files passed, 184 tests passed** (49 regressions added to the 135-test baseline). Includes real React hooks in Happy DOM and transactional migrations in a disposable local PostgreSQL cluster; no skipped tests in this run.
- `pnpm typecheck`: **passed**.
- `pnpm lint`: **passed**, no errors or warnings.
- `pnpm build`: **passed**, optimized Next.js production build and route generation.
- `git diff --check`: **passed**.

No commit, push, deployment, or production database change was performed. Apply the new migration before any later deployment of this code.

## Cross-review Follow-up — 2026-10-13

Opus 5.5 and the original Argon reviewer confirmed most earlier fixes and all seven original skips. All eight follow-up items were inspected against the existing uncommitted tree. Seven received code/test corrections; item 4 retains the rotation design with the evidence below.

1. **FIXED — Sway hidden-author phone voting (4.3).** The view no longer identifies the author in never mode, and the phone author-wait branch also respects that setting. `tests/review-screens.test.ts` renders the actual `SwayPhone`, clicks Keep and Pass, verifies the server votes, and clicks the other eligible phones through early resolution. It also covers a stale isAuthor flag and preserves each/end author exclusions.
2. **FIXED — Bluff forced-pick scoring (5.1).** Only truth writers and players with more than one legal option earn discovery points. Auto-locked single-option truth picks earn zero. The previous unanimous-fake expectation is now `{p0:0,p1:0,p2:0}`. Mixed rounds still give +2 to a player who voluntarily chooses truth.
3. **FIXED — Doodle captions and submitted work (7.1).** Only `kind: word` is captioned The original prompt. Removed-player pass entries are captioned A player left the room. Removal preserves a drawing already submitted that step, including its canvas aspect; it reaches the original assigned chain. Ready totals exclude removed seats. Server-state and actual replay-component tests cover these outcomes.
4. **RETAINED WITH EVIDENCE — Doodle fixed rotation slots.** See the design rebuttal below. No rotation rewrite was applied.
5. **FIXED — Migration grants and optional PostgreSQL startup.** The existing unapplied migration explicitly revokes EXECUTE from anon and authenticated in addition to PUBLIC, while retaining service_role access. The migration suite seeds Supabase-style default EXECUTE grants before creating the function and checks all three roles. Disposable-cluster startup is optional: missing binaries or failed startup produce a reasoned test skip and clean up temporary state; SQL/migration failures after successful startup still fail the suite. Tests cover missing initdb, refused pg_ctl startup, and stopping a partially launched cluster. A separate run with pg_config succeeding and pg_ctl failing exited zero with four migration tests skipped and zero failures.
6. **FIXED — Fresh-room retry pacing.** `startFreshRoom` and `mutate` share full jitter: `10 + random * min(400, 20 * 2^attempt)` milliseconds. They wait only when another attempt remains. Fake-clock tests prove no immediate conflict/collision retry, increasing bounded delays, and exactly 20 attempts followed by 503 without a final unnecessary wait.
7. **FIXED — Bluff answer normalization.** Matching again lowercases, applies NFKD, removes combining accents, and ignores punctuation/spacing. Tests cover its/it's, ice cream/icecream, café/CAFE, naïve résumé/naive resume, co-operate/cooperate, and merged fake-definition variants. Exact truth writers still receive one discovery bonus.
8. **FIXED — Bluff connected-voter completion.** `close` determines forced choices and remaining meaningful voters from connected, still-seated participants. If only an offline seat could choose, it transitions directly from answer to reveal with one phaseId increment. A connected seat with a meaningful choice still gets a vote phase.

### Doodle rotation rebuttal and evidence

Doodle starts **N independent chains** and gives each player **one private assignment per timed draw/guess phase**. A removed seat does not invalidate the work other players contributed to its chain. Keeping those N chains after removing a player leaves M < N available assignment slots. An injective mapping of every chain to one remaining player therefore does not exist under the current rules.

Simply skipping a dead slot independently for each chain creates duplicate assignments. For roster `[p0,p1,p2,p3]` with p1 removed, assigning each chain to the next live slot yields `[p0,p2,p2,p3]`. The current phone exposes one chain and the submission map holds one entry per player, so p2 cannot contribute separately to both chains. Reusing that submission would corrupt one chain's private prompt. Rotating among M players while retaining N chains has the same capacity problem.

Retiring a chain would discard its ongoing story; archiving or deferring it would require changing per-chain scheduling, phase identity, timer/input contracts, or allowing multiple tasks per phone. Those are broader game-rule changes, not an equivalent removal fix. Fixed slots preserve every original chain, each global draw/guess alternation, and the existing one-assignment interface. A dead slot produces a transparent Player left entry only when it has no saved submission; a later player receives the last usable drawing/word or an explicit missed-pass prompt.

`tests/cross-review.test.ts` verifies a six-player game after two removals across every remaining phase: four distinct live assignments, four real contributions and two explicit passes per phase, equal chain lengths, alternating drawing/guessing, no automatic timer waits on removed seats, and all six original chain owners preserved through replay. A separate regression demonstrates the duplicate-assignment failure of independent dead-slot skipping. The saved-drawing and rendered-caption regressions cover the defects found in the placeholder implementation.

Cross-review validation results follow below.


## Cross-review Final Validation — 2026-10-13

- `pnpm test`: **20 files passed, 207 tests passed, zero skipped**. This adds 23 tests to the previous 184-test run and includes actual phone button clicks, replay rendering, scoring/normalization, rotation constraints, retry timing, startup fallback, and isolated PostgreSQL migration execution.
- `pnpm typecheck`: **passed**.
- `pnpm lint`: **passed**, no errors or warnings.
- `pnpm build`: **passed**, optimized production build and route generation.
- `git diff --check`: **passed**.
- Separate simulated unavailable-cluster run: **exit 0, four migration tests skipped, zero failed** when pg_config succeeds but pg_ctl cannot start. Healthy-cluster SQL failures remain test failures.

The changed phone/replay components were checked against the React best-practices skill; function permissions were checked against current Supabase function-privilege documentation and verified with Supabase-style default grants in the local database.

No commit, push, deployment, or production migration was performed. The hardened migration remains unapplied and must precede any later deployment of these server changes.
