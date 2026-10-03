# What comes next for Couch Party

These are game designs, not yet playable games in the picker.

## Letter games: two versions worth trying

### Word Rush — trace words on the same board

The quickest game to add and easiest to play one-handed. Everyone receives the
same fixed grid and drags a finger through neighboring letters to spell words.
Letters can connect horizontally, vertically, and diagonally, but a tile cannot
be used twice in the same word. Lift the finger to submit. Tiles never move.

- Start with 5×5 on phones. A 9×9 option needs zoom/pan or larger screens; eighty-one
  tiny touch targets are difficult to play accurately on an ordinary phone.
- Default: three 90-second rounds, with a shared five-second countdown before each.
  Offer 60/90/120 seconds and three/five rounds.
- Score each distinct word once: 3–4 letters = 1 point, 5 = 2, 6 = 3, 7 = 5,
  8 or more = 8. The same word can score for multiple players; this rewards finding
  words without making somebody else's discovery invalidate your work.
- Immediate private feedback: accepted, already found, not in dictionary, too short,
  or invalid path. Never publish players' words during the round.
- TV shows time, word counts, and total points, then the longest words and round
  winner. Cumulative points decide the overall winner; tied winners get trophies.
- Optional advanced mode: only unique-to-you words score. Announce this explicitly
  before play, as it creates a very different strategy.

Implementation: server generates one solvable board per round, sends the same board
to every participant, and validates cell paths and words. Choose a licensed offline
English word list, document the license/version, and set clear rules for plurals,
inflections, proper nouns, abbreviations, and offensive words. Validate dictionary
coverage before launch. A weighted letter generator with vowel constraints and a
solver should reject boards with too few valid words. Use pointer capture and a
live path highlight; support tapping cells as an accessible alternative. Freeze
server deadlines, reject submissions after time expires, and reconcile pending
submissions after reconnect. A per-round unique submission ID prevents retry scoring.

### Tile Tangle — rearrange letters into a crossword

This is the drag-and-drop version: each player gets the same set of letter tiles
and arranges them independently on a 9×9 workspace. Nobody can change anybody
else's layout. Words read left-to-right or top-to-bottom, and may cross on a shared
letter. Diagonal words are a separate, explicitly selected rule variant.

- Default: 24 identical starting letters, three two-minute rounds. Reserve some
  blank cells for rearranging. Offer a larger shared letter bag in advanced mode.
- Drag tiles from a tray or from one cell to another. Tap a tile, then a destination
  as an alternative. Auto-scroll near edges, optional zoom, undo, and clear.
- All connected strings of three or more letters must be valid words. Isolated
  tiles do not score; invalid crosswords remain highlighted and can be repaired.
  Define whether disconnected clusters are allowed before implementation; the
  recommended first version requires one connected crossword.
- Score the final valid layout, with the same length scale as Word Rush. Count a
  spelling once per player per round, even if built twice. Do not award points on
  every drag, as repeated rearrangement should never farm points.
- Identical letters make rounds comparable. Avoid personal tile draws initially;
  they introduce luck into a competitive contest.
- TV reveals each player's final layout and best words. Cumulative points and then
  longest valid word decide rank; true ties share the win.

This needs more interface work than Word Rush. Prototype the 9×9 board on a real
phone before committing to it; zoom should preserve the active drag destination.
The server validates tile conservation, position uniqueness, all crossing strings,
connectivity, and dictionary membership at the deadline. Save drafts locally and
send throttled layout revisions so a last-second disconnect does not erase a round.
A disconnect must never extend the player's deadline.

## Other simple mobile games that become group contests

| Game | What players do | How it competes | Why it fits |
| --- | --- | --- | --- |
| Category Sprint | Name as many things as possible in a category beginning with the shared letter. | Accepted distinct answers score; unusual answers get a reveal bonus. | Funny reveals, simple typing, host can resolve disputed answers. |
| Memory Dash | Study a shared arrangement, then recall positions on a hidden phone board. | Correct locations score; fastest clean recall wins a bonus. | Mostly visual, little reading, no expensive art required. |
| Codebreak | Crack the same hidden color or number pattern using private guesses and feedback. | Fewest attempts, with time as a tiebreaker. | Quiet strategy with an exciting shared race. |
| Quick Sort | Drag a handful of items into chronological or numerical order. | Correct pairs score, perfect orders earn a bonus. | Reuses trivia content with a fresh interaction. |
| One Letter Away | Change one letter at a time to connect the same starting and ending words. | Shortest valid chain wins, time breaks ties. | A word puzzle rather than another search grid. |
| Tap Target | Tap the requested shape/color while harmless distractors appear. | Accuracy first, then speed across short rounds. | Accessible arcade competition; offer a slower mode. |
| Pattern Panic | Repeat an increasing sequence of lights on the phone. | Longest correct sequence, with cumulative round points. | Clear rules and a natural use for new sound cues. |
| Risk It | Answer a question, then choose to bank points or risk the streak on another. | Highest banked total after a fixed number of questions. | Adds strategy to the growing trivia bank. |

Suggested order: Word Rush first, then Memory Dash or Codebreak for variety, then
Tile Tangle once the phone prototype feels good. Category Sprint needs careful
answer judging and is best with a host who can handle disputes.

All new games should use the existing shared room, ready countdowns, server-side
scoring, spectator behavior, host pause/end controls, reconnect handling, and
per-viewer privacy. Favor simultaneous play so twelve people do not spend most of
the night waiting for a turn. Use honest, clear tie rules and comfortable touch
controls. TV remains hands-off; instructions and reveals must rotate automatically
when there is more content than fits on one screen.
