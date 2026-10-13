# Couch Party — Play Modes & Setup Assessment

This document assesses how **Couch Party** operates across three distinct social setups—**(1) With a TV in the room**, **(2) Without a TV (in-person, phones only)**, and **(3) Long distance (remote homes, no shared physical screen)**—grounded in the current codebase across device routing, the TV/mirror screen architecture, game-by-game TV vs. phone screen implementations (all 20 games), the join flow, audio, and host controls.

---

## 1. How the App Works Today (Baseline Architecture)

### 1.1 Device Routing & Entry Points
- **`/` ([`src/app/page.tsx`](file:///Users/masondudley/couch-party/src/app/page.tsx))**: Inspects `deviceKind()` ([`src/lib/client/device.ts`](file:///Users/masondudley/couch-party/src/lib/client/device.ts)).
  - `"tv"` (Smart TV user-agents, game consoles, or any browser with `localStorage["cp.isTv"] === "1"`): Immediately renders `<AutoHost />`, which resumes `lastDisplay` or POSTs `/api/rooms` with `houseKey()` and redirects to `/tv/[code]`.
  - `"phone"` (mobile phones, Android tablets, and iPads detected via `Mac` + `maxTouchPoints > 1`): Redirects via `router.replace("/join")`.
  - `"unsure"` (laptops and desktop browsers): Renders two big buttons: **📺 Show the game on this screen** (calls `rememberTv()` and mounts `<AutoHost />`) and **📱 Join with a code** (links to `/join`).
- **`/tv` ([`src/app/tv/page.tsx`](file:///Users/masondudley/couch-party/src/app/tv/page.tsx))**: Unconditionally calls `rememberTv()` and mounts `<AutoHost />`.
- **`/join` ([`src/app/join/page.tsx`](file:///Users/masondudley/couch-party/src/app/join/page.tsx))**:
  - Has a 4-letter room code form (`ABCD` → `/play/[code]`).
  - Has a **📱 No TV? Play on your phones** card with a **"Start a phones-only room"** button that POSTs `/api/rooms` with `{ noTv: true }` and redirects the creator to `/play/[code]`.
  - Has a bottom override button: **📺 This is the TV, show the QR code** (sets `rememberTv()` and navigates to `/tv`).

### 1.2 Join Flow & Seat Persistence
- **`/play/[code]` ([`src/app/play/[code]/page.tsx`](file:///Users/masondudley/couch-party/src/app/play/[code]/page.tsx))**:
  - Checks `seats.get(code)` in `localStorage`. If no seat exists, renders [`JoinForm`](file:///Users/masondudley/couch-party/src/app/play/[code]/JoinForm.tsx) (pre-filling saved name/avatar/color from `cp.profile`).
  - The **first player to join** any room (`!hub.hostId` in [`addPlayer`](file:///Users/masondudley/couch-party/src/lib/hub/engine.ts#L67-L82)) becomes the host (`👑 Host`).
  - In `noTv: true` rooms, the lobby renders an `<Invite code={code} />` card ([`src/app/play/[code]/page.tsx:L293-L323`](file:///Users/masondudley/couch-party/src/app/play/[code]/page.tsx#L293-L323)) on **every player's phone** with a 168px QR code, the 4-letter code, and a **📤 Share invite link** button (`navigator.share` / clipboard copy of `${origin}/play/${code}`).
  - When a room is restarted via **"Start a fresh room"**, `view.movedTo` triggers [`MovedScreen`](file:///Users/masondudley/couch-party/src/app/play/[code]/page.tsx#L341-L356), which uses `quickJoin(to)` ([`src/lib/client/quickJoin.ts`](file:///Users/masondudley/couch-party/src/lib/client/quickJoin.ts)) to automatically carry over the player's saved profile into the new room with one tap.

### 1.3 The TV Display vs. The Embedded "Room Screen" (`noTv`)
- **TV Display (`/tv/[code]`, [`src/app/tv/[code]/page.tsx`](file:///Users/masondudley/couch-party/src/app/tv/[code]/page.tsx))**:
  - Authenticates with `displayToken` (`viewer: "display"`, `viewerId === null` on the server).
  - Renders `<Header />`, `<Lobby />` (340px QR code + selected game preview + connected players), or `<screens.Tv />`, plus `<PlayerStrip />` (showing who has locked in and live scores) and `<HostCue />` banner (`"👑 Waiting for [Host] to..."`).
  - Runs procedural Web Audio background music (`useSoundCues` + `useTvAudio` in [`src/lib/client/music.ts`](file:///Users/masondudley/couch-party/src/lib/client/music.ts)) and stage/countdown sound effects (`sfx`).
- **Phones-Only Mirror (`/tv/[code]?screen` + [`RoomScreen.tsx`](file:///Users/masondudley/couch-party/src/app/play/[code]/RoomScreen.tsx))**:
  - When `view.noTv` is `true` and a game is running, [`PlayPage`](file:///Users/masondudley/couch-party/src/app/play/[code]/page.tsx#L121) mounts `<RoomScreen />` above `<screens.Phone />`.
  - `RoomScreen` embeds an `<iframe src="/tv/[code]?screen">` rendered at `1024×640` and CSS-scaled down (`scale(width / 1024)`) to fit a ~340px–440px phone column, with a **Tap to enlarge** button that opens a full-screen modal (auto-rotated `90deg` when the phone is held in portrait) and a **Hide / Show the room screen** toggle persisted in `localStorage["cp.roomScreenHidden"]`.
  - For `minigolf` and `pool`, `inline` is `false`, so `RoomScreen` collapses to a **📺 Watch the room screen** button (since those games already render the SVG board on the phone).
  - Rather than opening a second polling loop, the parent `/play/[code]` page feeds its own `HubView` snapshot into the iframe via `window.postMessage` (`ROOM_SCREEN_VIEW`), falling back to `PollingMirror` (using the player's `seat.token`) if opened standalone or if no message arrives within 4 seconds.
  - Calling `setNoTv(view.noTv)` ([`src/components/game.tsx:L13-L16`](file:///Users/masondudley/couch-party/src/components/game.tsx#L13-L16)) changes `tv()` from `"the TV"` to `"your room screen"` in phone status prompts.

### 1.4 Host Controls & Presence Succession
- **In-round controls**: Rendered at the bottom of the host's phone screen via `<HostBar />` ([`src/components/game.tsx:L239-L286`](file:///Users/masondudley/couch-party/src/components/game.tsx#L239-L286)) or Sway's `<HostPanel />` (advance phase, pause/resume timer, `+15s`/`+30s`).
- **Host Menu (`⚙️` in `TopBar`, [`src/app/play/[code]/HostMenu.tsx`](file:///Users/masondudley/couch-party/src/app/play/[code]/HostMenu.tsx))**:
  - Game-specific section (e.g., Sway card skip, report/skip-request alerts, next-card peek).
  - Player management: Pass host (`👑`), Remove player, toggle `allowLateJoin` ("Let them in" vs. "Lock the room").
  - TV Sound sliders (Music %, Effects %, Mute/Unmute) — **hidden when `view.noTv` is true**.
  - House deck manager — **hidden when `view.noTv` is true**.
  - End game (with or without awarding trophies), Back to game picker, Start a fresh room.
- **Automatic Host Succession ([`maintainHub` in `src/lib/hub/engine.ts:L226-L263`](file:///Users/masondudley/couch-party/src/lib/hub/engine.ts#L226-L263))**:
  - A player is `connected` if seen within `15s` (`CONNECTED_MS`).
  - If the room is waiting on the host (`HOST_GRACE_MS = 30s`) or a timed phase is running (`HOST_GRACE_PLAYING_MS = 120s`) and the host is offline, host automatically transfers to the earliest-joined connected player (`hub.awayHostId` remembers the original host and hands the crown back when they reconnect!).

---

## 2. Game-by-Game Audit: Shared Screen vs. Phone Screen

The table below classifies all **20 games** in the catalog by how much they depend on a communal display vs. the phone screen, and what is currently missing on the phone itself (if a player is not looking at `/tv/[code]` or the scaled `RoomScreen` iframe).

| Game | Category | Communal Display Dependency | What Phone Shows During Active Play | What Phone Shows on Reveal / Recap (Without Looking at TV / `RoomScreen`) | Server Privacy / `view()` Notes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Sway** (`sway`) | Party / Debate | **Low–Medium** (Phone-driven, verbal debate) | Full `CardFace` (statement or A vs B), vote buttons, live vote count (`voted/voters`), timer, secret skip/report buttons, and `SplitBar` during `split`. | `ResultScreen` shows personal points (`+persuasion` / `+openness`), total score, and `Before → After` `SplitBar`. **Missing on phone**: who else won persuasion/openness awards, full standings table, card author (when `authorReveal === "each"`), and `Recap` highlight tiles / author list. | `buildSwayView` sends `round.awards`, `round.card.author`, `players` scores, and full `recap` (tiles, `authors`, `scores`) to **every** viewer (`viewerId` only scopes `me` and `host`). |
| **Think Alike** (`thinkalike`) | Party | **Medium** (Phone-driven input & host grouping; TV-heavy reveal) | Full prompt (`g.prompt`), `AnswerBox` (with auto-submit), timer. In `group`, host gets full `MergeAnswers` UI on phone; others get waiting `Status`. | `ThinkPhone` shows personal status (`"You're with the herd! +1"` / `"You're the black sheep!"` / `"Not in the herd"`) and own answer. **Missing on phone**: the actual answer groups (`g.groups`), what the herd answer was (if you missed it), who answered what, `RoundPoints`, and black sheep transfer banner. Recap uses `PhoneRecap` (top 5 only, no highlight tiles). | `g.groups` is already included in `ThinkView` for all players during `reveal`! `ThinkPhone` simply doesn't render `g.groups`. |
| **Two Truths & a Lie** (`twotruths`) | Party | **Low–Medium** (Phone-driven write & vote; TV-heavy reveal) | `write`: 3 inputs on phone. `guess`: Voters see all 3 statements (`OptionList`) on phone; spotlight author sees `"You're in the spotlight"`. | `TwoTruthsPhone` shows personal outcome (`"You spotted the lie! +100"`, or `"You fooled N of M!"`) and the lie text (`lie?.text`). **Missing on phone**: all 3 statements side-by-side with truth/lie badges and who voted for which statement (`s.votes`), plus `RoundPoints`. | `g.spotlight.statements` (including `isLie` and `votes` in `reveal`) is already sent to all players in `TwoTruthsView`. |
| **Doodle Telephone** (`doodle`) | Party / Drawing | **High in `replay` & `recap`** (Phone-driven write/draw/guess; 100% TV-dependent reveal) | `prompts`, `draw` (`<DrawingPad>` shows prompt), and `guess` (renders `<Drawing>` of the previous step right on the phone + `AnswerBox`) are 100% self-contained on phone. | **Completely missing on native phone UI**: In `replay`, `DoodlePhone` only says `"Watch the TV / your room screen"` (host gets chain switcher chips & `"Next step"` button). In `recap`, `DoodlePhone` only says `"Every chain is on the TV"` + host favorite-chain picker. Players cannot scroll or read chains natively on their phone without the `RoomScreen` iframe. | **Critical Server Gate**: In [`doodle/module.ts:L221`](file:///Users/masondudley/couch-party/src/games/doodle/module.ts#L221), `const full = viewerId === null \|\| ctx.noTv;` strips `chain.entries` and `allChains` from player views when `noTv` is `false`! |
| **Mafia** (`mafia`) | Social Deduction | **Low** (Mostly phone-driven; TV adds town status & vote tally) | 100% phone-driven: secret role card, Mafia `teamPicks` coordination, Doctor/Detective night actions, private `intel` & `intelHistory` log, and Day `vote` (`OptionList` of living players). | In `dawn` and `verdict`, `MafiaPhone` shows who was eliminated/exiled (`g.message`), but **misses**: the eliminated player's revealed role (`g.publicRoles[g.eliminated]`), the day vote breakdown (`g.votes`), and a persistent living/dead town roster. In `recap`, `MafiaPhone` shows Win/Loss `Status`, but **misses** the full role reveal list (`g.publicRoles`) shown on `MafiaTv`. | `g.publicRoles`, `g.alive`, `g.votes`, and `g.tally` are already in `MafiaView` for all viewers! |
| **Bluffinitions** (`bluff`) | Party / Word | **Medium** (Phone-driven write & vote; TV-heavy reveal) | `write`: Word (`g.prompt`), category (`g.sub`), and `AnswerBox` are on the phone. `vote`: Word and all shuffled definitions (`OptionList`) are on the phone (own bluff disabled). | `RoundPhone` shows personal points (`+N` or `"No points"`), `g.answer` (the real definition), and `g.explain` (how many you fooled). **Missing on phone**: which fake definition belonged to which player (`o.owners`), who got fooled by whom (`o.pickedBy`), and `RoundPoints`. | `g.options` (with `owners`, `pickedBy`, `correct` populated in `reveal`) is already sent to all players in `RoundView`. |
| **Trivia Night** (`trivia`) | Quiz | **Low** (Phone-driven; TV is leaderboard/spectacle) | Question (`g.prompt`), category (`g.sub`), and 4 options (`OptionList`) are on every phone. | `RoundPhone` shows personal speed points (`+N`), correct answer (`g.answer`), and factoid (`g.explain`). **Missing on phone**: who picked which option (`o.pickedBy`) and `RoundPoints`. | All data is already in `RoundView`. |
| **Close Call** (`closecall`) | Quiz / Betting | **Medium** (Phone-driven guess & bet; TV-heavy reveal) | `write`: Numerical question (`g.prompt`), unit (`g.sub`), and numeric `AnswerBox` on phone. `vote`: All player guesses (`o.text`) and their authors (`hint`) are on the phone (`OptionList`). | `RoundPhone` shows personal points (`+N`), exact answer (`g.answer`), and winning guess (`g.explain`). **Missing on phone**: full list of all guesses with who bet on each (`o.pickedBy`) and `RoundPoints`. | All data is already in `RoundView`. |
| **10 Arcade Games** (`wordrush`, `tiletangle`, `categorysprint`, `memorydash`, `codebreak`, `quicksort`, `patternpanic`, `oneletter`, `taptarget`, `riskit`) | Simultaneous Arcade / Puzzle | **Very Low** (100% phone-driven gameplay, including `memorydash` study board!) | Every arcade game renders the complete interactive board/puzzle/ladder on the phone (even `memorydash` renders the 12s `<MemoryStudy>` grid directly on `ArcadePhone`!). In `categorysprint` `review`, host gets full dispute toggle UI on phone. | `ArcadePhone` shows personal round points (`+N`), `me.detail`, rank chip (`"1st of 4 · 320 total"`), own found words, and `oneletter` shortest route. **Missing on phone**: `SharedAnswer` for `memorydash` (solution grid), `codebreak` (secret code), `quicksort` (correct order & values), `riskit` (correct answers), and other players' words/chains/boards (`g.players`). | Full `g` (including `g.board`, `g.players`, `g.SharedAnswer` data) is already sent to every player in `ArcadeView`. |
| **Mini Golf** (`minigolf`) | Sports | **Very Low** (Full course SVG rendered on every phone) | `GolfPhone` renders the full interactive `<Board>` SVG on the phone! Players drag to aim and putt directly on the course. | `GolfPhone` renders `<GolfScores>` (full hole-by-hole stroke table!) in both `reveal` and `recap`. **Differences from TV**: During `play`, `GolfPhone` only draws the player's own ball (`me`) on the course (until they hole out, or unless they open `RoomScreen`), whereas `GolfTv` draws all players' balls simultaneously. Also, `useSportsAudio` (putt/splash/cup SFX) only runs in `GolfTv`. | `g.players` (with every player's `x`, `y`, `shot` trajectory!) is already sent to every phone in `GolfView`. |
| **8-Ball Pool** (`pool`) | Sports | **Very Low** (Full table SVG rendered on every phone) | `PoolPhone` renders the full `<Board>` SVG with **all 16 balls and live shot animations** (`animated(g.balls, g.shot, time)`) on every player's phone—even when another player is shooting—plus `<PoolTeams>`! | `PoolPhone` shows winner banner + `<PoolTeams>` on `recap`. **Difference from TV**: `useSportsAudio` (cue clack, pocket, splash SFX) only runs in `PoolTv`. | Complete table state (`g.balls`, `g.shot`) is sent to all phones. |

---

## 3. Setup-by-Setup Assessment

---

### Setup 1: With a TV in the Room (Current Primary Design)
*Friends gathered in a living room around a Smart TV, Apple TV/console browser, or a laptop plugged into a TV via HDMI, with everyone joining on their phones.*

#### What Already Works
- **Zero-touch TV lifecycle**: Opening `/` on a TV UA or `/tv` on any device auto-creates/resumes a room (`AutoHost`), acquires a screen WakeLock (`useKeepAwake`), and follows `"Start a fresh room"` redirects (`view.movedTo`) automatically without touching a remote.
- **Frictionless join & host assignment**: Large 340px QR code and 4-letter vowel-free code (`BCDFGHJKLMNPQRSTVWXZ`). First joiner becomes host and controls game selection, settings, timers, and TV volume/mute from their phone.
- **Persistent House Deck**: Tied to `cp.houseKey` in the TV's `localStorage`, editable from the host's phone (`HostMenu` → `/api/rooms/[code]/house`) or standalone `/deck`.
- **Resilient real-time sync & clock**: Hybrid Supabase Realtime broadcast + `1200ms`/`4000ms` polling fallback, RTT-compensated server clock offset (`offset.current`), and automatic host succession (`maintainHub`) if the host's phone locks or disconnects.
- **Synthesized audio**: Zero-asset procedural music and sound effects on the TV controlled from the host's phone sliders.

#### What Breaks or Goes Missing (Gaps in Setup 1)

##### Gap 1.1: TV Browser Autoplay Blocking Leaves Audio Permanently Stuck Without Clicking the TV
- **What happens**: [`useTvAudio`](file:///Users/masondudley/couch-party/src/app/tv/[code]/page.tsx#L305-L330) tries `unlockAudio()` every 3 seconds without user gesture. Modern desktop/laptop browsers (Chrome, Safari, Firefox when HDMI-connected to a TV) and many Smart TV WebViews strictly block `AudioContext.resume()` until a physical `pointerdown` or `keydown` occurs *inside the TV browser window*. The TV header displays `"🔇 This browser is blocking sound. Allow autoplay for this site in its settings"`, forcing someone to walk up to the laptop or hunt for a TV remote cursor.
- **Difficulty**: **Trivial**
- **Scope**: Shared architecture ([`src/app/page.tsx`](file:///Users/masondudley/couch-party/src/app/page.tsx), [`src/app/tv/[code]/page.tsx`](file:///Users/masondudley/couch-party/src/app/tv/[code]/page.tsx), [`src/app/PlayPage`](file:///Users/masondudley/couch-party/src/app/play/[code]/page.tsx))
- **Rough Fix**:
  1. Call `unlockAudio()` inside the `"📺 Show the game on this screen"` click handler in `src/app/page.tsx` and `/join` before routing to `/tv`.
  2. On `/tv/[code]`, when `audioBlocked` is true, render a prominent, remote-focusable (`autoFocus`) **"🔊 Press OK / Click anywhere to enable sound"** banner in the lobby, AND allow the host's phone (`HostMenu` sound section) to toggle an optional **"Play room audio from my phone instead"** fallback so the room still gets music/SFX even if the TV is unreachable.

##### Gap 1.2: Mid-Game Joiners Are Blocked or Half-Initialized in Several Games
- **What happens**: Although `hub.allowLateJoin` defaults to `true` and [`addPlayer`](file:///Users/masondudley/couch-party/src/lib/hub/engine.ts#L71-L72) lets new players into `hub.players` mid-game, only **Sway** explicitly handles mid-game joiners (marking them `spectator: true` for the current card and promoting them into `state.players` on the next card). In **Arcade**, **Rounds**, **Think Alike**, **Two Truths**, **Doodle**, **Mafia**, **Mini Golf**, and **Pool**, `state.players` / `state.order` / `state.scores` are initialized once in `start()`. A player who scans the TV QR code during Round 1 of Trivia, Think Alike, or Word Rush gets `"Watch the TV — you'll be in the next game"` for the entire 15–25 minute game, or in `ThinkPhone` / `RoundPhone` sees a spectator placeholder until the whole game finishes.
- **Difficulty**: **Medium**
- **Scope**: Shared architecture (`GameModule` interface) + per-game `maintain()` / `advanceRound()` hooks
- **Rough Fix**: Add an optional `onPlayerJoined?(state, player, ctx)` hook to `GameModule` (mirroring `onPlayerRemoved`). In round-based games (`rounds`, `thinkalike`, `Arcade`, `minigolf`), enroll late joiners into `state.scores` / `state.players` immediately or at the next round boundary (`startRound`); keep them as clean spectators only in closed-structure games (`doodle` chains, `mafia`, `twotruths` when order is fixed, or `pool` teams).

---

### Setup 2: Without a TV — Friends Together in Person, Phones Only
*Friends at a restaurant table, park, airport gate, or couch with no TV/laptop—everyone is in earshot, holding only their phones.*

#### What Already Works
- **Dedicated creation flow**: `/join` has a first-class **"Start a phones-only room"** button (`POST /api/rooms` with `{ noTv: true }`).
- **In-phone Lobby Invite card**: When `view.noTv` is `true`, [`<Invite />`](file:///Users/masondudley/couch-party/src/app/play/[code]/page.tsx#L293-L323) renders a scannable QR code, the 4-letter room code, and a native **Share invite link** button right on the phones in the lobby.
- **Dynamic copy adaptation**: `setNoTv(true)` switches `tv()` to `"your room screen"` across status prompts, and hides TV-only sections in `HostMenu` (TV sound sliders) while adapting helper text.
- **Embedded `RoomScreen` iframe**: Every phone automatically gets a miniature `1024×640` live mirror of `<screens.Tv />` at the top of `/play/[code]` (`inline` for all games except `minigolf` and `pool`, which get a button), fed with zero extra network requests via `postMessage`.
- **Server-side Doodle `noTv` unlock**: [`src/games/doodle/module.ts:L221`](file:///Users/masondudley/couch-party/src/games/doodle/module.ts#L221) checks `const full = viewerId === null || ctx.noTv;` so that player snapshots in `noTv` rooms include `chain.entries` and `allChains` for the embedded `RoomScreen`.

#### What Breaks or Goes Missing (Gaps in Setup 2)

##### Gap 2.1: Complete Silence — No Music or Phase/Reveal Sound Effects in `noTv` Rooms
- **What happens**: [`MirrorScreen`](file:///Users/masondudley/couch-party/src/app/tv/[code]/page.tsx#L67-L88) intentionally omits `useSoundCues` and `useTvAudio` (so 6 phones don't all blast out-of-sync music), and [`HostMenu`](file:///Users/masondudley/couch-party/src/app/play/[code]/HostMenu.tsx#L88-L92) hides the sound section when `view.noTv` is `true`. As a result, a phones-only room has **zero background music, zero stage reveal stings/fanfares, zero countdown ticks, and zero sports SFX** (`useSportsAudio` only runs in `GolfTv`/`PoolTv` and requires `audioReady()`, which is never unlocked inside the `pointer-events-none` mirror iframe). The only sound in the entire room is a tiny button-lock beep (`sfx.lock()`) on Sway vote buttons.
- **Difficulty**: **Small**
- **Scope**: Shared architecture ([`src/app/play/[code]/page.tsx`](file:///Users/masondudley/couch-party/src/app/play/[code]/page.tsx), [`src/app/play/[code]/HostMenu.tsx`](file:///Users/masondudley/couch-party/src/app/play/[code]/HostMenu.tsx), [`src/games/sports/screens.tsx`](file:///Users/masondudley/couch-party/src/games/sports/screens.tsx))
- **Rough Fix**:
  1. In `noTv` rooms, designate the **host's phone** as the default room speaker: run `useSoundCues(view, countdown?.seconds ?? null)` on `/play/[code]` when `view.noTv && view.me?.isHost` (since the host taps `"Start Game"` on that phone, Web Audio is already unlocked by user gesture!).
  2. Re-enable the Sound sliders in `HostMenu` for `noTv` rooms (labeled **"🔊 Room sound (plays on your phone)"**).
  3. Call `useSportsAudio` on the host's phone (or every player's phone for their own shots) when `noTv` is `true`.

##### Gap 2.2: The Scaled `1024×640` `RoomScreen` Iframe Is Cramped, Eats Vertical Viewport Space, and Has `pointer-events-none`
- **What happens**:
  - On a 375px-wide phone (`px-4` = 343px inner width), `RoomScreen` scales a `1024×640` desktop/TV layout down by **0.335×** (`214px` tall). At 0.335× scale, TV text (`text-lg` / `text-xl` / `text-2xl`) shrinks to **6px–8px**, making multi-option reveals (Bluffinitions, Think Alike groups, Two Truths votes, Doodle captions, Recap highlight cards) very hard to read without tapping **Tap to enlarge**.
  - Keeping the `240px` `RoomScreen` above the phone controller pushes active inputs (`<DrawingPad>`, `<Board>`, `<OptionList>`, `HostBar`) below the fold during active play phases where the `RoomScreen` is only showing `<LockedIn />` ("2 of 5 locked in")!
  - Because the `<iframe>` has `className="pointer-events-none"`, any overflow container inside `<screens.Tv />` (such as long `DoodleTv` chains in `recap` or 12-player scoreboards) **cannot be scrolled** by the player even when enlarged to full-screen modal!
- **Difficulty**: **Medium**
- **Scope**: Shared architecture ([`src/app/play/[code]/RoomScreen.tsx`](file:///Users/masondudley/couch-party/src/app/play/[code]/RoomScreen.tsx)) + phone reveal views
- **Rough Fix**:
  1. Auto-collapse `RoomScreen` (or replace it with a compact 1-line status pill: `"3/5 locked in · ⏱️ 24s"`) during active phone-input phases (`write`, `draw`, `guess`, `answer`, `play`, `study`), and auto-expand or natively render results during `reveal` / `replay` / `recap`.
  2. When `RoomScreen` is opened in `full` modal mode, remove `pointer-events-none` on the iframe (or render `<Screen />` directly as a React component instead of an iframe!) so players can scroll long recaps and chains.

##### Gap 2.3: Native Phone Reveal & Recap Screens Omit Core Reveal Details Across 6 Game Families
- **What happens**: Even if players prefer not to squint at the 0.33× miniature TV iframe, the native `<screens.Phone />` components strip out the best part of the round reveal—**even though the server already sends the data in the player's `view` payload**:
  1. **Think Alike** ([`src/games/thinkalike/screens.tsx`](file:///Users/masondudley/couch-party/src/games/thinkalike/screens.tsx)): `ThinkPhone` does not render `g.groups` during `reveal`. Players can't see what the herd answer was or what everyone else wrote on their native phone card.
  2. **Bluffinitions / Trivia / Close Call** ([`src/games/rounds/screens.tsx`](file:///Users/masondudley/couch-party/src/games/rounds/screens.tsx)): `RoundPhone` does not render `g.options` during `reveal` (who wrote which bluff, who fell for which bluff, or who bet on which Close Call guess).
  3. **Two Truths & a Lie** ([`src/games/twotruths/screens.tsx`](file:///Users/masondudley/couch-party/src/games/twotruths/screens.tsx)): `TwoTruthsPhone` does not render the 3 statements with their `isLie` and `votes` breakdown during `reveal`.
  4. **Mafia** ([`src/games/mafia/screens.tsx`](file:///Users/masondudley/couch-party/src/games/mafia/screens.tsx)): `MafiaPhone` does not show `g.publicRoles[g.eliminated]` on `dawn`/`verdict`, day vote tallies (`g.votes`), or all players' roles (`g.publicRoles`) on `recap`.
  5. **Doodle Telephone** ([`src/games/doodle/screens.tsx`](file:///Users/masondudley/couch-party/src/games/doodle/screens.tsx)): `DoodlePhone` renders a placeholder (`"The replay is on your room screen"`) instead of rendering `<ReplayChain>` and `<AllChains>` directly in the mobile layout.
  6. **Arcade & Shared `PhoneRecap`** ([`src/components/recap.tsx`](file:///Users/masondudley/couch-party/src/components/recap.tsx), [`src/games/arcade/screens.tsx`](file:///Users/masondudley/couch-party/src/games/arcade/screens.tsx)): `ArcadePhone` omits `SharedAnswer` (the secret code in `codebreak`, correct order in `quicksort`, solution board in `memorydash`, answers in `riskit`) and other players' words/scores during `reveal`, and `PhoneRecap` omits the `highlights` awards and truncates the leaderboard at 5 players.
- **Difficulty**: **Medium** (each individual game is **Small**)
- **Scope**: Game phone screens (`thinkalike`, `rounds`, `twotruths`, `mafia`, `doodle`, `arcade`, and `components/recap.tsx`)
- **Rough Fix**: Render compact, native mobile reveal cards (all answer groups/options/votes, `SharedAnswer`, `<ReplayChain>`, Mafia roles, and full `PhoneRecap` highlights + scoreboard) directly inside `<screens.Phone />` during `reveal`, `replay`, and `recap`. Once `<screens.Phone />` is self-contained in every phase, phones-only players never *have* to use the tiny scaled-down TV iframe to enjoy the game!

##### Gap 2.4: House Deck Is Disabled in Phones-Only Rooms
- **What happens**: When `startWithoutTv()` creates a room in [`src/app/join/page.tsx:L17-L21`](file:///Users/masondudley/couch-party/src/app/join/page.tsx#L17-L21), it sends `{ noTv: true }` **without** `houseKey: houseKey()`. Furthermore, [`HostMenu.tsx:L94`](file:///Users/masondudley/couch-party/src/app/play/[code]/HostMenu.tsx#L94) hides the House Deck section whenever `view.noTv` is `true`. Thus, a group playing Sway in a phones-only room cannot play their saved House Deck or save new Crowd cards to the host's device deck.
- **Difficulty**: **Trivial**
- **Scope**: Shared architecture ([`src/app/join/page.tsx`](file:///Users/masondudley/couch-party/src/app/join/page.tsx), [`src/app/play/[code]/HostMenu.tsx`](file:///Users/masondudley/couch-party/src/app/play/[code]/HostMenu.tsx))
- **Rough Fix**: Pass `houseKey: houseKey()` in `startWithoutTv()` on `/join`, and remove the `!view.noTv` guard around the House Deck section in `HostMenu.tsx` (updating the caption from `"They live with this TV"` to `"They live with the host's device"` when `view.noTv` is true).

##### Gap 2.5: Cannot Switch a Room Between TV Mode and Phones-Only Mode Mid-Session
- **What happens**: `hub.noTv` is set once at room creation (`POST /api/rooms`). If a group starts a TV room and moves to the dining table (or a remote player joins and needs `noTv` on), or starts a phones-only room and later wants to put it up on a TV (remembering that `/tv/[code]` requires `displayToken`, which `startWithoutTv` discards), there is no way to toggle `noTv` or attach a TV to an existing room.
- **Difficulty**: **Small**
- **Scope**: Shared architecture (`src/lib/hub/engine.ts`, `src/app/play/[code]/HostMenu.tsx`)
- **Rough Fix**: Add a `setNoTv` action in `applyHubAction` (and a toggle in `HostMenu`), or allow any player to toggle **"Show room screen on my phone"** locally regardless of whether a TV is also connected.

---

### Setup 3: Long Distance — Friends and Family in Different Homes (No Shared Physical Screen)
*Players in different homes/cities playing over a voice/video call (Zoom, Discord, FaceTime, WhatsApp call) or async/text, with no shared physical TV in the same room.*

#### What a Remote Player Uses as Their Shared Screen
In a long-distance setup, remote players have **three realistic ways** to see the shared screen today:
1. **Every player uses their own phone (`noTv: true` mode)**: The host starts a `"Phones-only room"` from `/join` and shares the `${origin}/play/${code}` link in group chat. Every player's phone renders `<RoomScreen />` (or native phone views).
2. **One host screen-shares `/tv/[code]` over Discord / Zoom / FaceTime**: The host opens `/` on a laptop, clicks **"📺 Show the game on this screen"**, shares that browser tab/window on the video call, and everyone plays from their phones.
3. **Each remote household opens `/tv/[code]?screen` on a second device (laptop/tablet/desktop) while playing on their phone (or plays directly in a desktop browser)**:
   - *How this works today*: Because `/tv/[code]` without `?screen` requires the secret `displayToken` stored only in the creator browser's `localStorage`, a friend in another house **cannot** just open `/tv/ABCD` (it rejects them with `"This screen isn't hosting room ABCD"` and redirects to `/tv` to create a brand-new room!). And `/tv/ABCD?screen` only works if that browser *also* has a `cp.seat.ABCD` player token in `localStorage`!

#### What Already Works for Long Distance
- **Cloud-synchronized state & timers**: All state lives in the server store + Supabase Realtime channel `room-${code}`, with RTT-adjusted clock sync (`serverNow()`). Players in different time zones or networks stay in lockstep within ~100–300ms.
- **One-tap invite links**: In `noTv` rooms, `<Invite />` generates a direct `${origin}/play/${code}` URL with native share sheet / copy-to-clipboard.
- **IP rate-limit is generous**: `ROOM_CREATE_LIMIT = 30` per IP per hour, and remote homes each have their own IP.
- **16 of 20 games require zero verbal communication to play**: All 10 **Arcade** games, **Trivia Night**, **Bluffinitions**, **Close Call**, **Think Alike**, **Doodle Telephone**, **Mini Golf**, and **8-Ball Pool** are 100% playable mechanically without being in the same room (and **Sway**, **Two Truths**, and **Mafia** work seamlessly over any voice call like Discord/FaceTime/Zoom).

#### What Breaks or Goes Missing (Gaps in Setup 3)

##### Gap 3.1: Remote Players Cannot Open a Standalone Shared Screen (`/tv/[code]`) on Their Laptop/Tablet Without Joining Twice
- **What happens**: Imagine Player B is at home with a laptop and a phone. They join `/play/ABCD` on their phone. They want to put `/tv/ABCD` up on their laptop monitor (as their personal "TV") while using their phone as the controller.
  - If they open `/tv/ABCD` on their laptop, `displays.get("ABCD")` is `null`, so [`TvPage`](file:///Users/masondudley/couch-party/src/app/tv/[code]/page.tsx#L28) shows `"This screen isn't hosting room ABCD"` and kicks them to `/tv` (creating a separate room!).
  - If they open `/tv/ABCD?screen` on their laptop, `seats.get("ABCD")` is *also* `null` on the laptop, so `Mirror` renders a blank `<main className="stage min-h-dvh" />` forever!
- **Difficulty**: **Small**
- **Scope**: Shared architecture ([`src/lib/server/rooms.ts`](file:///Users/masondudley/couch-party/src/lib/server/rooms.ts), [`src/lib/hub/view.ts`](file:///Users/masondudley/couch-party/src/lib/hub/view.ts), [`src/app/tv/[code]/page.tsx`](file:///Users/masondudley/couch-party/src/app/tv/[code]/page.tsx))
- **Rough Fix**:
  1. Allow read-only spectator/display access to `/api/rooms/[code]` when no Bearer token (or a `?spectate=1` query) is provided: `authenticate()` can return `{ kind: "display" }` for unauthenticated `GET /api/rooms/[code]` requests (since `code` itself is the 4-letter room capability required to join, and `buildHubView` for `display` already strips all secret player state!).
  2. In `TvPage` (`src/app/tv/[code]/page.tsx`), if `token === null` on `/tv/[code]`, instead of kicking the user out with `<Restart />`, connect in read-only spectator/mirror mode (hiding only the destructive `"🔄 New room"` button if `token` is missing). That way, **any remote household can open `couch-party.../tv/ABCD` on their laptop, tablet, or TV and get a full-screen, live, musical shared display!**

##### Gap 3.2: Server Privacy Gate Strips Doodle Chains When `noTv` Is False (Even If a Remote Player Opens `?screen`)
- **What happens**: If the host created the room from a laptop using **"📺 Show the game on this screen"** (`noTv: false`) and a remote friend is playing on their phone (or opens `/tv/[code]?screen` with their player token), [`doodle/module.ts:L221`](file:///Users/masondudley/couch-party/src/games/doodle/module.ts#L221) computes `const full = viewerId === null || ctx.noTv;` which evaluates to `false` for players! Also, `RoomScreen` is hidden on phones when `noTv` is `false`.
- **Difficulty**: **Trivial**
- **Scope**: Shared architecture + Doodle ([`src/games/doodle/module.ts`](file:///Users/masondudley/couch-party/src/games/doodle/module.ts), [`src/app/play/[code]/page.tsx`](file:///Users/masondudley/couch-party/src/app/play/[code]/page.tsx))
- **Rough Fix**:
  1. In `doodle/module.ts`, during `replay` and `recap` phases, always include `chain.entries` and `allChains` for all viewers (there is no secret to protect once drawing/guessing is over!).
  2. Allow any player on `/play/[code]` to toggle `RoomScreen` on from their header/profile even if the room was started with `noTv: false` (so a remote player joining a hybrid living-room + remote party can still see the TV view on their phone).

##### Gap 3.3: No Shareable Invite Link or QR Code on the Host's Phone When `noTv` Is False (Hybrid / Screen-Share Rooms)
- **What happens**: `<Invite code={code} />` (with the **"📤 Share invite link"** button) is only rendered on `/play/[code]` when `view.noTv && !view.game` ([`src/app/play/[code]/page.tsx:L122`](file:///Users/masondudley/couch-party/src/app/play/[code]/page.tsx#L122)). If a host starts a room on their laptop/TV (`noTv: false`) for a remote Discord/Zoom call or hybrid gathering, their phone does not have the **Share invite link** button in the lobby or `HostMenu`—they have to manually type the URL and 4-letter code into chat.
- **Difficulty**: **Trivial**
- **Scope**: Shared architecture ([`src/app/play/[code]/page.tsx`](file:///Users/masondudley/couch-party/src/app/play/[code]/page.tsx), [`src/app/play/[code]/HostMenu.tsx`](file:///Users/masondudley/couch-party/src/app/play/[code]/HostMenu.tsx))
- **Rough Fix**: Include a compact **"📤 Share invite link (`ABCD`)"** button in `HostLobby`, non-host `Lobby`, and `HostMenu` regardless of whether `noTv` is true or false.

##### Gap 3.4: Desktop / Laptop Browser cannot easily "Start a Phones-Only / Remote Room" from `/`
- **What happens**: When a remote host opens `/` on a laptop or desktop (`deviceKind() === "unsure"`), [`src/app/page.tsx`](file:///Users/masondudley/couch-party/src/app/page.tsx) only shows:
  1. **📺 Show the game on this screen** (which creates a `display` room where the laptop is ONLY the passive TV and is NOT a player seat!)
  2. **📱 Join with a code** (which goes to `/join`)
  In a remote game on a laptop, a user who clicks **"Show the game on this screen"** is often surprised to discover they cannot actually *play* from that window—they have to open a second tab or grab their phone to join their own room!
- **Difficulty**: **Small**
- **Scope**: Shared architecture ([`src/app/page.tsx`](file:///Users/masondudley/couch-party/src/app/page.tsx), [`src/app/play/[code]/page.tsx`](file:///Users/masondudley/couch-party/src/app/play/[code]/page.tsx))
- **Rough Fix**:
  1. On `/` (for desktop/laptop), clarify the options or add **"🎮 Host & play on this device"** (which creates a `noTv: true` room and sends the browser straight to `/play/[code]`).
  2. On wide viewports (`lg:` / `≥1024px`) at `/play/[code]`, render a **side-by-side split layout**: the interactive player controller (`<screens.Phone />`) on one side and the live shared screen (`<screens.Tv />`) on the other! That gives remote laptop/desktop/iPad players the ultimate single-window experience without needing two devices.

##### Gap 3.5: Audio Per-Household Control in Remote Rooms
- **What happens**: In Setup 2 (in-person, phones only), only ONE phone (the host's) should play music/SFX so phones in the same room don't echo. In Setup 3 (long distance, different homes), if players are NOT on a shared screen-share with audio, non-host players in their own homes hear nothing unless they can opt in to local sound on their device.
- **Difficulty**: **Small**
- **Scope**: Shared architecture ([`src/app/play/[code]/ProfileSheet.tsx`](file:///Users/masondudley/couch-party/src/app/play/[code]/ProfileSheet.tsx), [`src/app/play/[code]/page.tsx`](file:///Users/masondudley/couch-party/src/app/play/[code]/page.tsx))
- **Rough Fix**: Add a per-device **"🔊 Play game sound on this device"** toggle (in `ProfileSheet` or `TopBar` when `noTv` is true), defaulting to `on` for the host (or anyone who opens `/tv/[code]`) and `off` (one-tap to enable) for other phones so in-person groups don't get multi-phone echo while remote players can turn sound on in their own home.

##### Gap 3.6: Verbal-Debate Games (`sway`, `mafia`, `twotruths`) Assume Voice Presence
- **What happens**:
  - **Sway** (`discussion` phase: `"Make your case, out loud!"`), **Mafia** (`day` phase: `"Debate out loud, then cast your vote"`), and **Two Truths & a Lie** (interrogating the spotlight player) rely on players talking to each other.
  - Over a voice/video call (Zoom/Discord/FaceTime), these 3 games work well as-is. Without a voice call (e.g., text-only remote play), players have no way to make an argument in Sway or accuse someone in Mafia.
- **Difficulty**: **Trivial** (for voice-call labeling) / **Medium** (if adding optional in-game one-liner arguments/notes)
- **Scope**: Catalog metadata (`src/games/catalog.ts`) or specific games (`sway`, `mafia`, `twotruths`)
- **Rough Fix**: Add a `"🗣️ Best on a voice call or in person"` badge to `sway`, `mafia`, and `twotruths` in the game picker when `noTv` is active (trivial), and optionally allow a short text pitch/alibi field during Sway `discussion` / Mafia `day` / Two Truths `guess` for quiet/text-only remote play (medium).

---

## 4. Master Gap Matrix & Difficulty Ratings

| ID | Gap Description | Setups Affected | Difficulty | Scope | Rough Fix Summary |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **G1** | **Doodle server gate (`full = viewerId === null \|\| ctx.noTv`)** hides chains from players in `noTv: false` rooms, and `DoodlePhone` has no native chain viewer. | Setup 2, Setup 3 | **Small** | One game (`src/games/doodle/module.ts`, `screens.tsx`) | Always send `chain` / `allChains` in `replay` & `recap`; render `<ReplayChain>` and `<AllChains>` directly in `DoodlePhone`. |
| **G2** | **Share Invite Link / QR** only appears in `noTv` lobby, missing from `noTv: false` phones and `HostMenu`. | Setup 1, Setup 2, Setup 3 | **Trivial** | Shared arch (`src/app/play/[code]/page.tsx`, `HostMenu.tsx`) | Add a compact share-link/code button to `Lobby` and `HostMenu` in all rooms. |
| **G3** | **House Deck disabled in `noTv` rooms** (`startWithoutTv` omits `houseKey`; `HostMenu` hides House Deck when `noTv` is true). | Setup 2, Setup 3 | **Trivial** | Shared arch (`src/app/join/page.tsx`, `HostMenu.tsx`) | Send `houseKey: houseKey()` in `startWithoutTv()` and show House Deck in `HostMenu` regardless of `noTv`. |
| **G4** | **TV autoplay audio block** requires touching the TV/laptop, with no lobby unlock button or phone-speaker fallback. | Setup 1, Setup 3 | **Trivial** | Shared arch (`src/app/page.tsx`, `src/app/tv/[code]/page.tsx`) | Call `unlockAudio()` on home/join TV button clicks and add a remote-focusable `"🔊 Enable sound"` prompt when `audioBlocked` is true. |
| **G5** | **Phones-only (`noTv`) rooms are completely silent** (no music, no reveal cues, no countdown ticks, no sports SFX). | Setup 2, Setup 3 | **Small** | Shared arch (`src/app/play/[code]/page.tsx`, `HostMenu.tsx`, `sports/screens.tsx`) | Run `useSoundCues` + `useSportsAudio` on the host's phone by default in `noTv` rooms (with `HostMenu` volume sliders), plus a per-device sound opt-in for remote players. |
| **G6** | **Remote players cannot open `/tv/[code]` on a second screen** without `displayToken` (gets kicked to `/tv` to create a new room). | Setup 3 | **Small** | Shared arch (`src/lib/server/rooms.ts`, `src/app/tv/[code]/page.tsx`) | Allow unauthenticated/player-authenticated `GET /api/rooms/[code]` to return the `display` view so any device visiting `/tv/[code]` acts as a live read-only shared screen. |
| **G7** | **Native phone `reveal` / `recap` screens omit shared results** (Think Alike groups, Bluff/Trivia/CloseCall option owners & voters, Two Truths vote breakdown, Mafia revealed roles & vote tally, Arcade `SharedAnswer`, and `PhoneRecap` highlights). | Setup 2, Setup 3 | **Medium** *(Small per game)* | 6 game screen files + `src/components/recap.tsx` | Render the reveal data (already present in each game's player `view` payload!) directly inside `ThinkPhone`, `RoundPhone`, `TwoTruthsPhone`, `MafiaPhone`, `ArcadePhone`, and `PhoneRecap`. |
| **G8** | **`RoomScreen` iframe UX on phones**: `1024×640` at 0.33× scale has tiny text, takes up vertical space during input phases, and `pointer-events-none` prevents scrolling even when enlarged. | Setup 2, Setup 3 | **Medium** | Shared arch (`src/app/play/[code]/RoomScreen.tsx`, `page.tsx`) | Auto-collapse `RoomScreen` during active input phases, enable scrolling/pointer-events when enlarged full-screen, and allow toggling `RoomScreen` in any room. |
| **G9** | **Desktop/Laptop split-screen & entry flow**: `/` nudges desktop users into a passive TV-only view where they can't play without a second tab/device. | Setup 3 | **Small** | Shared arch (`src/app/page.tsx`, `src/app/play/[code]/page.tsx`) | Add `"Host & play on this device"` on `/`, and render a responsive side-by-side (`Tv` + `Phone`) split view on `lg:` screens at `/play/[code]`. |
| **G10** | **Mid-game joiners wait out the entire game** in all games except Sway (`onPlayerJoined` not implemented). | Setup 1, Setup 2, Setup 3 | **Medium** | Shared arch (`GameModule`) + round-based games | Add `onPlayerJoined` to enroll mid-game joiners into `scores`/`players` immediately or at the next round boundary in `rounds`, `thinkalike`, `arcade`, and `minigolf`. |

---

## 5. Recommended Prioritized Roadmap

If you want **all three setups** to feel like first-class, polished experiences with minimal architectural churn, here is the highest-leverage order of execution:

1. **Phase 1 — Quick Architectural Unlocks (Trivial / Small, ~1–2 hours total)**
   - **G6**: Let `/tv/[code]` work as a read-only spectator/TV screen on *any* device without requiring the creator's `displayToken`. Instantly gives every remote household a working big screen on their laptop/tablet/TV.
   - **G2 + G3 + G4**: Enable the **Share invite link** button in all rooms, pass `houseKey()` in `startWithoutTv()`, and unlock Web Audio on button click + remote-focusable prompt.
   - **G5**: Turn on `useSoundCues` and `useSportsAudio` on the host's phone in `noTv` rooms (with a per-device toggle for remote players).
2. **Phase 2 — Native Phone Reveal Parity (Small-to-Medium, ~2–3 hours total)**
   - **G1 + G7**: Render the already-fetched reveal data natively in `DoodlePhone` (`<ReplayChain>`), `ThinkPhone` (`g.groups`), `RoundPhone` (`g.options` owners/voters), `TwoTruthsPhone` (statements + votes), `MafiaPhone` (revealed roles + vote tally), `ArcadePhone` (`SharedAnswer` + scoreboard), and `PhoneRecap` (highlights).
   - Once Phase 2 is done, **every single game in Couch Party is 100% playable and readable on a phone without ever needing to squint at the scaled `RoomScreen` iframe.**
3. **Phase 3 — Responsive Polish & Mid-Game Join (Small-to-Medium, ~2 hours total)**
   - **G8 + G9**: Auto-collapse `RoomScreen` during active input phases, allow scrolling in full-screen modal, and show a side-by-side TV + Controller layout when `/play/[code]` is opened on a laptop/desktop/tablet.
   - **G10**: Add `onPlayerJoined` so late-arriving friends jump in on the very next round instead of waiting for the next game.
