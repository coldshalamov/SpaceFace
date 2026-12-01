# CONTROLLER-1 — the whole show route on a gamepad, with the right glyphs

Seat: DeepSeek. Players from tonight's link will use controllers. Owner: "game controllers deserve some planning".
Mostly lock-free.

## The mapping (the lead's decision; implement this)
| Pad (standard layout) | Flight | Menus |
|---|---|---|
| Left stick | move | move focus |
| Right stick | aim | scroll |
| RT | fire | — |
| LT | the Line, same grammar as RMB: tap latch, tap throw, hold reel | — |
| RB | boost (tap + direction = dash) | next tab |
| LB | Plow (5) | previous tab |
| A | Pull (1) | confirm |
| B | Shove (2) | back |
| X | Pin (3) | — |
| Y | Bomb (4), press again to detonate | — |
| D-pad up | interact (E): dock, pads, the depot | focus |
| D-pad down | More (Q) | focus |
| R3 | chase camera | — |
| Start / Menu | pause | — |
| View / Back | map (Adventure), scoreboard (Swarm) | — |

## Do
1. **Read the input owners and write the mapping down.**
   - Read `src/systems/gamepad.js`, `input.js`, `inputEdgeBuffer.js`, `masslineInputGrammar.js`, and the prompt owner
     (`src/ui/promptDeck.js` and the HUD power tiles).
   - Map what exists against the table above. Where they differ, this table wins.
   - Write the mapping into `docs/CONTROLS.md` (create it).
2. **Every action on the show route is reachable on the pad, with no keyboard:**
   - the title;
   - the Swarm door: the three-ship ring, pick a hull, Launch;
   - the rounds: fire, Line, powers, boost, the depot pad, level-up cards;
   - Run Over and Again;
   - Adventure New Game: fly, latch lesson, dock, the station's places, take the first job, undock;
   - pause and Settings.

   Menus show a visible focus ring. Focus never lands on a hidden or disabled control.
3. **Glyphs.**
   - When the pad was the last input used, every prompt and every power tile shows the pad glyph instead of the key: a
     neutral lettered disc for A/B/X/Y, LT/RT/LB/RB, a D-pad arrow.
   - The moment the mouse or keyboard is used, they flip back.
   - No glyph ever prints a blank or "unbound".
4. **Rumble.** Honour the shake setting: 0 when it is off.
   - Heavy hit taken: 120 ms, strong.
   - Rope at overload: a low continuous pulse.
   - Boost kick: 60 ms.
   - A throw kill: 80 ms.
5. **Tests, lock-free.** Drive the input layer with synthetic Gamepad objects (mock `navigator.getGamepads`).
   - One test per row of the table.
   - The Line's tap/hold grammar on LT.
   - The glyph flip.
   - Keyboard and mouse behaviour must be byte-identical: keep or extend the existing input tests.
6. **One lock turn.** Inject a fake gamepad into a capture (a page script that overrides `navigator.getGamepads`).
   - Play Swarm round 1 and one Again with pad input only.
   - Write the frames out. You cannot see them; the lead looks.
   - Command: `node scripts/fleet/game-lock.mjs run -- node scripts/probe-owner-baseline.mjs ...` (read its hooks
     option).

## Checks
- `npm run check:sim` (sha256 unchanged) and `npm run check:src-syntax`.
- Your tests.
- `node scripts/ui-bench.mjs` shots of the screens you touched (no lock).
- Receipt: `.devshots/director/marathon/CONTROLLER-1.RECEIPT.md`.

## Rules
- Shared checkout. Never stash, reset, amend or rebase.
- Never write the word "demo".
