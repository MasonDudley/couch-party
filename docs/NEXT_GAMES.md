# Couch Party arcade rulebook

All ten games below are implemented and selectable. Together with the original eight,
Couch Party now includes eighteen games in one room.

## Shared flow

Everyone receives the same challenge. Each round starts with a five-second countdown.
Choose three or five rounds and a 30/45/60/90/120/180-second play window. The host can
pause, add time, close a round, end a game, and select manual or automatic reveals.
Automatic reveals last at least fifteen seconds and allow four seconds per player;
a new five-second countdown precedes the next round. Scores accumulate; tied overall
winners share trophies. New arrivals join next round. Disconnections never extend a
deadline. Answers and private working boards stay hidden until the reveal.

| Game | Rules and score |
| --- | --- |
| Word Rush | Shared 5×5 letters; trace horizontally, vertically or diagonally, without reusing a cell. Each distinct dictionary word scores once: 3–4 letters = 1, 5 = 2, 6 = 3, 7 = 5, 8+ = 8. Optional unique-only mode cancels words found by multiple players. Default 90 seconds. |
| Tile Tangle | Identical bag of 24 letters; drag or tap-to-place on a personal 9×9 board. Zoom, scroll, swap, return to tray, undo and clear. All placed tiles must connect orthogonally. Every run of two or more letters must be in the dictionary; distinct words of three or more letters score using Word Rush's scale. Invalid crossings or disconnected layouts score zero. Unused tray tiles are allowed. Default 120 seconds. |
| Category Sprint | Shared category and first letter; up to 30 answers each. Host accepts/rejects grouped answers in an untimed review. Accepted answers score 1, unique answers 2; normalized duplicates count once. Default 90 seconds. |
| Memory Dash | Study 6/9/12 distinct symbols for twelve seconds, then put them back in their positions. 10 points per correct position, 20 extra for a perfect board, up to 20 speed bonus. Partial autosaves count at deadline. Default 60 seconds. |
| Codebreak | Secret 3/4/5-digit code using 1–6; repeats allowed. Ten guesses; feedback separates exact positions and misplaced digits. Solved: 100 + 10 per unused guess + up to 20 speed bonus. Unsolved: 10 per exact position in the best guess. Default 90 seconds. |
| Quick Sort | Order six items from earliest/smallest/nearest as prompted. 5 per correctly ordered pair, 50 perfect bonus and up to 20 speed bonus. Use drag handles or move arrows. Partial autosaves count at deadline. Default 90 seconds. |
| Pattern Panic | Tap Watch, then repeat the sequence. Each success adds one step, through ten levels. Two lives; 10 per longest completed level, up to 20 speed bonus for completing all ten. The watch clock pauses with the round. Default 90 seconds. |
| One Letter Away | Change exactly one letter each step to form a dictionary word; no repeated words, twenty steps maximum, undo available. Reach the goal: 100 + 5 per step below twenty + up to 20 speed bonus. Unfinished chains score zero. Shortest route appears at reveal. Default 90 seconds. |
| Tap Target | Tap the requested color and shape among twelve cells. One attempt per target. Targets change every 3/2.2/1.5 seconds by difficulty. Correct: 100 + up to 10 speed bonus. Miss: −25, round score cannot go below zero. A narrow 250 ms network grace accepts the previous target. Default 45 seconds. |
| Risk It | Six shared trivia questions, with individual progress. First correct answer makes a ten-point pot; each further correct doubles it. Bank to lock your score, or risk it. A wrong answer or deadline loses unbanked points. Sixth correct answer banks automatically. Select any of the eight trivia packs. Default 90 seconds. |

## Content and privacy

The English dictionary is vendored from MIT-licensed `word-list@4.1.0`; full license
and provenance are in the arcade source directory. Listed plurals and inflections
count. This broad lexicon includes uncommon vocabulary. Two-letter crossings are
allowed in Tile Tangle but never score. Word Rush generators require productive
boards and use a known productive fallback. Ladder pairs are solver-checked.
Quick Sort has sixteen six-item challenges, Category Sprint twenty-four prompts,
and Risk It uses the expanded 406-question bank.

Phone drafts for tile layouts, memory and sorting are saved locally and autosaved
to the server. Final submission waits for pending saves. Only the player's own
attempts are visible while playing. The TV reveals results and rotates through
individual boards afterwards. Codes, memory truth, sort order, word solutions,
ladder routes, other players' answers and trivia truth remain server-side until
appropriate reveal phases. Pattern sequences are sent only to the watching player.

## Verification

`pnpm test`, `pnpm typecheck`, `pnpm lint`, `pnpm build` and
`node scripts/simulate-arcade.mjs URL` cover rule validation and public HTTP flows.
Browser QA checks mobile and TV layout, controls, drafts and reveal behavior.
Physical finger accuracy, TV audio balance and a real group session still need
in-person feedback.
