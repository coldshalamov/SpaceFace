# fu-take-win-hold: "Take the win" on the last Swarm wave needs the same real 0.6 s hold as cashing out

- **Player gets:** On the final wave, ending the run by choosing "Take the win" takes a deliberate 0.6 s hold, exactly like cashing out at the armory — no accidental one-tap run-end from a stray click, tap, or held key. Mid-run, the same button ("Launch") still answers instantly.
- **Design call (verified at HEAD):** The hold machinery already exists and is proven: `attachHoldVerb` (`src/ui/kit/holdVerb.js:17`, 600 ms) plus `bindHoldActivation` (`src/ui/screens/crucibleDraft.js:1307`), wired for the armory extract word by `bindRefitExtractWord` (:1410, commit `0f21ae76d6b`). The refit footer's `done` word (:3041–3046 at HEAD; `refitFootLines:995` labels it "Take the win" when `finishes`) still commits on any bare click (`run:refitCloseRequested`). A `_doneHold` (:3110) exists but only F / pad-X feed it when finishing; pointer, touch, focused Enter/Space and pad-A bypass it in one click. Footer wording already says "Hold F/X" when finishing (:3351–3363) — the behaviour must catch up with the words. Reuse the existing hold; do not build a second one.
- **Build (all in `src/ui/screens/crucibleDraft.js`; `holdVerb.js` unchanged):**
  1. Give `bindHoldActivation` an optional `enabled` predicate (default true). When it returns false the binder is fully inert — no feed, no click swallow, no key prevention — so mid-run "Launch" tap/Enter behaves exactly as today.
  2. Mirror `_bindExtractWord` with a `_bindDoneWord` that binds the `done` word to the existing `_doneHold` with `enabled: () => refitFootLines(run).finishes`; store the activation and dispose it beside `_doneHold`'s dispose (:3330).
  3. Gate the `done` click handler: when `finishes`, ignore clicks unless the hold just fired (a fired-flag the hold's `onFire` sets before it calls `done.click()`). The binder's `preventDefault` alone does not stop the earlier-registered `done` listener, so the gate is what makes the completed hold the single commit door for pointer, keyboard, F and pad. When not finishing, clicks pass through untouched.
  4. Test through the live producer in `test/sweep-armory-pad-extract-hold.test.mjs` (extend it; MiniDOM + fake clock as today): at `finishes=true`, a tap, a bare click, a held Enter and a long pointer press emit nothing until 0.6 s, then emit exactly once; at `finishes=false`, a tap still emits immediately (Launch regression guard).
- **Files:** `src/ui/screens/crucibleDraft.js`, `test/sweep-armory-pad-extract-hold.test.mjs`. **Lane:** screens
- **Out of scope:** the run-over win plate in `src/ui/screens/crucible.js` (`sf-runover__take-win`) is a different surface after the run; do not touch it in this job. If you find the player actually meets "Take the win" there instead of the refit footer on the ordinary last-wave route, say so in your report instead of editing it.
- **Dirty-tree note:** `crucibleDraft.js` carries unrelated uncommitted hunks from other agents (~354 `consumes`, ~2669/2727/2772). Run `own-commit.sh begin` before editing and commit only your hunks; leave theirs exactly as found.

## Risk tier and checks

- **Tier 2.** Checks: `node scripts/test-kit/own-tree.mjs --own=src/ui/screens/crucibleDraft.js,test/sweep-armory-pad-extract-hold.test.mjs -- node --import ./scripts/test-kit/register.mjs --test test/sweep-armory-pad-extract-hold.test.mjs test/crucible-refit-verbs.test.mjs test/crucible-refit.test.mjs`; `node --check src/ui/screens/crucibleDraft.js`. No game boot.

## Done when

- At `finishes=true` no single click, tap, held key or pad press ends the run; only a completed 0.6 s hold emits `run:refitCloseRequested`, exactly once, on every input path.
- At `finishes=false` the button's instant behaviour is unchanged.
- The new tests drive the real refit screen/binder (not a hand-set field) and pass; the commit contains only your hunks in the two listed files.

## Stop rules

- Hard budget: 45 minutes. At budget, commit what is green and wired in, or revert your own hunks, and say why in two lines.
- If `bindHoldActivation`'s shape at HEAD differs from the verified facts, adapt to the code in front of you with the smallest change that keeps the inert-when-disabled property, and note it in the report.
- Never write the word "demo". Keep line endings. Never touch the other agents' dirty hunks.
