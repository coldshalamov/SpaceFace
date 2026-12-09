# fu-title-pad-first-control: the title pad poller's first control is the title's real primary button, scoped to the title

- **Player gets:** On a gamepad at the title screen, pressing a direction or A/Start with nothing focused lands focus on the title's primary door (Continue when a save exists, otherwise Swarm) — never on a stray button elsewhere on the page, and no longer on Swarm when Continue is the real seat.
- **Design call (verified at HEAD):** `firstControl()` in `src/ui/titlePadPoller.js:48-50` queries `.sf-main-menu button[data-action], button[data-action]`. The `.sf-main-menu` class exists nowhere else at HEAD (the title root is `[data-screen="mainMenu"]`, `src/ui/screens/mainMenu.js:633-639`), so the scoped branch is dead and the global fallback wins by document order — correct today only because Swarm happens to be DOM-first (`titleVerbOrder`, `mainMenu.js:542-544`). The title's own focus seat is `_currentTarget()` (`mainMenu.js:1288-1294`): the lit primary (`.dp-lit__item--primary`, stamped by `_render` at `:1257-1258`; `titlePrimaryAction` :439-441 = continue if a save exists else swarm), else the first live ladder door. The poller must mirror that seat, scoped to the title screen. Canonical scoping elsewhere is `[data-screen="mainMenu"] …` (e.g. `scripts/lib/titleRoute.mjs:16`).
- **Build (only `src/ui/titlePadPoller.js` + its test; no `mainMenu.js` change):**
  1. Replace the comma selector with two sequential queries (a comma list returns document-order first, so renaming alone would not scope or prioritise): `[data-screen="mainMenu"] .dp-lit__item--primary`, then `[data-screen="mainMenu"] button[data-action]`, then `null`. The fallback covers mount-before-`_render`, where DOM-first is Swarm.
  2. Rewrite/extend `test/title-pad-poller.test.mjs` through the real title markup: reuse the harness pattern in `test/title-door-ladder.test.mjs:36-85` (real `mainMenuScreen.mount` + `onShow` on the MiniDOM rig). Blur `activeElement`, arm the poller with a fake pad, send a d-pad edge, and assert focus lands on the real `[data-screen="mainMenu"] [data-action="swarm"]` button (stamped primary by the live `_render`). Add a decoy `button[data-action]` earlier in `body`, outside the title: the old code focuses it, the new code must not — this is what makes the test fail pre-fix. Keep the existing fake-rig tests if they still pass against the sequential queries.
- **Files:** `src/ui/titlePadPoller.js`, `test/title-pad-poller.test.mjs`. **Lane:** screens

## Risk tier and checks

- **Tier 2.** Checks: `node --check src/ui/titlePadPoller.js`; `node scripts/test-kit/own-tree.mjs --own=src/ui/titlePadPoller.js,test/title-pad-poller.test.mjs -- node --import ./scripts/test-kit/register.mjs --test test/title-pad-poller.test.mjs test/title-door-ladder.test.mjs`. No game boot.

## Done when

- `firstControl` never returns a control outside `[data-screen="mainMenu"]`, prefers the lit primary over DOM order, and returns `null` when no title is mounted.
- The new/extended test builds the real title markup, fires a real pad edge through the poller, fails against the old selector (decoy assertion), and passes after the fix.
- No other file changes; line endings kept.

## Stop rules

- Hard budget: 30 minutes. At budget, commit what is green and wired in, or revert your own edits, and say why in two lines.
- If the mounted title markup differs from the verified facts (e.g. no lit stamp at poll time), keep the sequential primary-then-first-action shape and note the adaptation in your report.
- Never write the word "demo".
