# SCREENS-POLISH-1 — every screen on the show route gets the same sleek finish as the HUD

Seat: a Fable subagent (vision and taste). The owner plays live tonight: the title, the Swarm door, rounds with level-up
cards between them, Run Over, Again, then Adventure (new game, the station dock screens, the first job).

He asked for the HUD to keep its idea but gain a modern finish: "more complex, less lopsided, more intentional versions
of what it is now, intentional shades and effects, bevel, borders, outdent... those microinteractions and tiny frontend
polish techniques that'd take this same UI and make it look totally sleek." HUD-POLISH-1 (another Fable agent) is doing
that to the flight HUD right now. **Your job is the same treatment for every other screen a player meets in the first
minutes, so the whole game feels like one polished product.**

## The rule: polish, never redesign
- **Keep:** layouts, positions, shapes, colour identities, information, copy, and the flow between screens.
- **Change:** the finish. Typography craft (no synthesized italics, tabular figures, consistent label styles), depth
  (raised plates with a crisp bevel and a static lift shadow, recessed wells for inputs and lists, outdented
  keycaps and buttons), rhythm (an 8 px grid, equal spacing, nothing lopsided), and microinteractions:
  - a hover or focus lift;
  - a press depress;
  - a selection glide;
  - crossfading text;
  - numbers that roll.

Motion is 80-300 ms, uses the existing `--dp-ease-out`, honours `html.sf-reduce-motion`, and animates transform and
opacity only.

## The finish vocabulary is shared
HUD-POLISH-1 adds the shared finish tokens to `src/ui/orrery/tokens.js` (bevel, inset, keycap, plate). Read them with
`git log -p -3 -- src/ui/orrery/tokens.js`.
- **Use them.** Never define a second set.
- If you need a token they have not added yet, add it to YOUR screen's CSS under a clearly named local custom
  property. Say so in your receipt, so the lead can fold it in later.

## Screens, in show order (shoot each with `node scripts/ui-bench.mjs --shot=<id>`; no game boot, no lock)
1. `title`, `title-save`, `mainMenu`: the first image the audience sees.
2. `new-game`, plus the Swarm door. List the bench ids with `node scripts/ui-bench.mjs --list` and find the door.
3. `swarm-teach`, `swarm-clear`, `pilot-tree-swarm`, `pilot-tree-run-over`: the level-up cards and the pilot tree
   between rounds.
4. `game-over`: Run Over, then the Again button.
5. `pause`, `settings`, `settings-access`, `help`.
6. `station-dock`, `station-hub`, and the market and job tabs: Adventure's first dock and first job.
7. The popups the first minutes show: `popup-decision`, `popup-confirm`, `popup-tooltip`, `flight-tutorial-card`,
   `flight-first-use`.

For each screen:
- shoot it before;
- **open the PNG and look**;
- refine it;
- shoot it after, with `--walk` to exercise every control;
- look again.

The bench's measurements must stay clean: no tangled, buried, cut-off or offscreen type, no empty boxes, controls
reachable.

## Checks
- `npm run check:plain-words`, `npm run check:src-syntax`, `npm run check:sim` (the sha256 unchanged: presentation only).
- No `backdrop-filter`; it is too expensive on this laptop's integrated GPU.
- Receipt: `.devshots/director/marathon/SCREENS-POLISH-1.RECEIPT.md`, with:
  - one row per screen: what changed (file:line), and the before and after shot paths;
  - at the top, **the 6 after-shots the lead should open first**.

## Rules
- Do not touch the flight HUD files (HUD-POLISH-1 owns `speedDial.js`, `flightCluster.js`, the power rail, the
  minimap and the HUD CSS), except to READ `tokens.js`.
- REVIEW-UI-1 (Devin) is fixing functional screen bugs (dead buttons, clipping, controller reach). Read its receipt
  `.devshots/director/marathon/REVIEW-UI-1.RECEIPT.md`, and `git log --since=today` on a file before editing it. If
  Devin has uncommitted edits in a file, stage only your own hunks.
- Shared checkout: commit each screen by exact paths, with the message `SCREENS-POLISH-1: <screen> — <one line>`. Never
  stash, reset, amend or rebase.
- Never write the word "demo".

## Continue (lead, 2026-12-01 10:40): new seat, ZCode (vision)
The first seat (a Fable agent) was stopped for budget after about 15 minutes, with nothing committed. Its uncommitted
edits are probably in these files. They are unverified, so judge every hunk:
- `src/ui/orrery/titleDoorsLayouts.js`, `src/ui/orrery/crucible-doorLayouts.js`, `src/ui/orrery/crucibleResultsLayouts.js`;
- `src/ui/pilotCardsCss.js`, `src/ui/promptDeck.js`, `src/ui/screens/settings.js`;
- maybe `styles/deckplate.generated.css`.

Other lanes (MOBILE-1, CONTROLLER-1, REVIEW-UI-1, WEB-FIRST-RUN-1) also edit `src/ui/**`, so run `git diff -- <file>`
first and keep to hunks that are screen-finish work.

The HUD agent landed the shared finish tokens (`99abb16b14`, `src/ui/orrery/tokens.js`, `--dp-fin-*`). Use them.
Shoot each screen before and after, look, and commit per screen by exact paths: `git apply --cached` your own hunks
when a file has foreign ones. A hunk that is half-done and does not look right gets removed from the file, not
committed.
