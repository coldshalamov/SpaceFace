# ui-screens.kit-components-a, part A: the kit card owns its padding; Rearm is its first caller

Lead brief, 2026-12-06 23:40. The design call is made; this is construction.

## What the player gets

Every card the kit draws keeps its words at least 12 px from its border. A screen can no longer ship a
card whose text touches its edge, because the padding belongs to the factory, not the screen. The first
screen on it is the Swarm Rearm, which the player meets after every Swarm round: three equal cards, the
wallet pill no longer pinched, and the selected card marked by its edge rather than by changed text.

## Build (part A only)

1. **`kit.card({ variant, selected, onPick })`** in a new `src/ui/kit/card.js`, exported through `src/ui/kit/index.js`.
   - It returns `{ root, head, body, foot, update(model), dispose }`. Refs are cached and writes happen only on change.
   - Padding comes from the token scale on every side: `--dp-pad-card` (16) and `--dp-pad-card-compact` (12), both of which already exist in `src/ui/deckplate/tokens.js`. Never less than that.
   - Gaps inside: 8 px between lines, 12 between blocks. Gaps between cards are the caller's grid: 16.
   - Variants: `plain`, `raised`, `selected`, `compact`, `media` (art bleeds to the edge, text keeps 16), `stat-box`.
   - **Selected** changes only the edge (a 2 px lamp edge, `--dp-lamp-edge`) and adds an 8 percent tint (`--dp-lamp-tint`). The text colours are unchanged.
   - Card text uses the three tones only: `--dp-text-1`, `--dp-text-2` and `--dp-text-3`.
   - The card owns its focus ring and hover. A card that is a button has a minimum height of 44 px.
2. **`kit.pill({ label, tone })`** for wallet and stat pills.
   - Inline padding 12 px, block padding 6-8 px, from the token scale.
   - The amber lamp colour is used for text only when the pill shows money or the one live value on the screen.
3. **Rearm as the first caller** (`src/ui/screens/crucibleDraft.js`, the plain-card path around the `orr-rearm-card-thumb` builder, ~:2560-2650, and the title/head around ~:1297-1320).
   - Rearm's three offers render through `kit.card` as three equal-height cells: icon 56 px, title, body, and one quiet line at 14 px, not 12.
   - The "64 Scrap" wallet renders through `kit.pill`.
   - The Rearm title and its one-sentence sub anchor top-left at the screen margin. They no longer float at mid-screen.
   - Whatever old crucible card CSS the Rearm path no longer uses is deleted from `styles/crucible.css` in the same change. Rules the armory, Refit or Pilot-Tree draft still use stay.
4. **Tests** in `test/kit-card.test.mjs` (new):
   - the computed padding is 16 on every side (12 for compact);
   - the text colours of a selected card equal those of a plain card;
   - a card that is a button is at least 44 px tall;
   - `dispose()` detaches its listeners.
   - Use the jsdom or happy-dom setup the existing kit tests use (look at `test/` for kit or deckplate tests first).

## Not in part A

- Row, Badge, Toggle, Slider and Select.
- The `dom.js` variant fold over its 49 users.
- The `.k-panel` -> `.k-hang` rename.
- The armory, Refit and Pilot-Tree draft cards. Those wait on `ui-screens.draft-split` and become `ui-screens.ds-swarm-shop`.
- Station Jobs, Market and People. A station builder is live in those files.

Leave those parts of the plan job open.

## Files

You own:
- `src/ui/kit/card.js` (new), `src/ui/kit/index.js`, `src/ui/kit/README.md`
- `styles/kit.css`
- `src/ui/screens/crucibleDraft.js` (the Rearm path only)
- `styles/crucible.css` (the Rearm rules only)
- `test/kit-card.test.mjs` (new)

Others edit this folder at the same time. Name any other file you need in your report instead of editing it.

## Checks

- `node --check` on every edited file.
- Tests through `node scripts/test-kit/own-tree.mjs --own=<your files> -- node --import ./scripts/test-kit/register.mjs --test <files>` (at most 8 per call). Include the existing crucible and draft tests: `git grep -l crucibleDraft -- test`.
- `npm run -s check:sim` through own-tree, compared with the `--own=` empty baseline. It must not move.
- Shots, each under the machine lock:
  - `node scripts/fleet/game-lock.mjs run -- node scripts/ui-bench.mjs --shot=crucible-rearm`, before and after, at 1920x1080, 1280x720 and 844x390 (`--viewports=`; phone shots need `--phone`).
  - Open every PNG and look.
  - Then `--walk` the Rearm controls under the lock.
- `node scripts/check-style-lint.mjs` or whatever `package.json` names the style lint: add your new and moved files to its `MOVED` list, so they hard-fail on raw colours and off-scale padding from now on.

## Commit

Commit by exact path, in two commits:
1. the factory and its test;
2. Rearm moving onto it, with the CSS deletions.

End each message with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`. Do not push.

## Report

Plain words, done or not done first:
- what the player now sees on Rearm;
- the before and after shots you opened;
- the test counts;
- check:sim;
- anything in this brief that turned out wrong against the code.
