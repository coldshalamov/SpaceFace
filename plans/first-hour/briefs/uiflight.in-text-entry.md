# BUILD BRIEF: uiflight.in-text-entry — one "is the player typing" predicate, every caller moved

Lane SCREENS. Stage 2. First hour true. Priority: per jobs-v2.json (no priority field on the record; treat as normal). About 5 hours in two landing steps. movesSim false. dependsOn `ui-screens.hide-dev-surfaces` (landed: 3c2c8720905). Absorbs `ui-screens.text-entry-one-predicate`. Later jobs that depend on this one: `uiflight.in-bindings` (label half, also edits bindings.js, help.js, crucible.js, settings.js, drill.js), `uiflight.in-hub-listeners` (the SIM-file copy in autoTargetAssist.js).

Serves INVARIANTS I24 (input: one DeviceHub, a context stack with a "text entry" context, so the question "is a field taking keys" has exactly one owner) and I22 (one shell, one focus owner; keyboard walk on every screen).

## QUESTIONS FOR THE LEAD (build proceeds on the stated default; none block)

Q1. The intent says "keep the descriptor seam in core/inputCapture.js as the one predicate and re-export it from src/input/textEntry.js". On HEAD there is no such seam: `core/inputCapture.js` defines no predicate. It only imports `isTextEntryTarget` and `isUiCommandTarget` from `src/data/inputCapturePredicates.js` (inputCapture.js:21, used :181). And `src/input/` does not exist yet (no file in it). Default: `src/input/textEntry.js` becomes the ONE definition (pure, no imports, no DOM globals, safe on the sim worker); `data/inputCapturePredicates.js` loses its `isTextEntryTarget` (it keeps `isUiCommandTarget` and `shouldNeutralizeFlightInput`, which are different questions) and its three importers move to `src/input/textEntry.js`. No re-export shim is left behind. If you wanted the definition to stay in `data/` and `src/input/textEntry.js` to be the re-export, that is a two-line inversion; say so.
Q2. The intent says "17 private predicates". Live count is 13 private copies plus the one shared definition (section 2). The four SIM-file copies named in the intent reduce to one (autoTargetAssist.js:30; drill has none, `src/ui/screens/drill.js` has no text-entry test at all). Default: autoTargetAssist.js stays untouched here because the intent hands it to `uiflight.in-hub-listeners`; it is the one known leftover and the done-grep lists it.
Q3. The job's file list also names `src/data/inputBindingLabels.js`, `src/ui/controlPrompts.js`, `src/ui/screens/settings.js`, `src/ui/screens/drill.js`, `src/systems/mobile/view.js`. None of them has a typing check (section 2 table, "not text-entry"). The label formatters are `uiflight.in-bindings`' job by the intent's own words. Default: this job does not touch those five files.

## 1. What the player gets (plain words)

Nothing looks different. What changes is that one rule decides "you are typing, so the keys belong to the field" everywhere, and today the twelve places disagree. Concretely, on HEAD a player who picks from a dropdown or types in a composite field can still fire game keys on some screens and not on others:
- the Chart (galaxy map) ignores typing in a text box but not in a dropdown (galaxyMap.js:6114, no SELECT);
- the pause sheet's photo key, the Bar's number keys and the Ledger's keys fire from a dropdown (pause.js:1532, bar.js:867, ledger.js:241 test only INPUT and TEXTAREA);
- the voice-dismiss key ignores a `[data-text-input]` widget and a keypress bubbling from a child inside a contenteditable (bindings.js:93-94 reads `tagName` of the target itself, not `closest`);
- the Help pin key (C) ignores `contenteditable=""` (help.js:1222).
After this job all of those behave like the in-flight and title routers already do. A key typed into any text field, dropdown, composite widget or contenteditable never fires a game verb, on every screen. Keyboard, mouse, controller and touch reach everything they reached before (section 5 T4).

## 2. What exists today (verified on HEAD with `git grep -n`; re-verify before editing)

The one shared definition: `src/data/inputCapturePredicates.js:7-10`, `isTextEntryTarget(target)` = `target.closest('input, textarea, select, [contenteditable="true"], [contenteditable=""], [data-text-input]')`, false when `target.closest` is not a function. Its importers: `src/core/inputCapture.js:21,181` (the flight-input block decision), `src/ui/agentFeedback.js:14,70,1611,1618`, and the re-export `src/systems/input.js:10` (`export { isTextEntryTarget, isUiCommandTarget, shouldNeutralizeFlightInput } from ...`). Nothing in `src/` imports `isTextEntryTarget` from `systems/input.js` (git grep shows only the re-export line); tests import only `isUiCommandTarget` and `shouldNeutralizeFlightInput` from it.

Private copies of "is the player typing" (the 13):

| # | Site | What it tests today | Move to |
|---|---|---|---|
| 1 | `src/ui/input.js:471-479` (`function isTextEntryTarget`, uses :541, :598, :1361; `textEntry` local :598 feeds :656, :662, :663, :725) | exact copy of the shared selector, with a comment | delete the function, import |
| 2 | `src/ui/orrery/helpRig.js:1034-1036` (`isTextEntry`, used :1058) | exact copy | delete, import |
| 3 | `src/ui/screens/help.js:1222` (pin key C) | selector without `[contenteditable=""]` | call the predicate |
| 4 | `src/ui/bindings.js:92-94` (`voiceDismissBindingMatches`) | `tagName` INPUT/TEXTAREA/SELECT or `isContentEditable` on the target only | call the predicate |
| 5 | `src/ui/galaxyMap.js:6114-6115` (`textEntry`, used :6126) | `tagName` INPUT/TEXTAREA or `isContentEditable`, no SELECT | call the predicate, keep the Escape exception at :6126 |
| 6 | `src/ui/screens/crucible.js:4148-4153` | inside `if (target && target.tagName)`, local `tag` INPUT/TEXTAREA/SELECT or `isContentEditable` (`tag` is still used at :4154 for BUTTON) | replace only the :4153 line with `if (isTextEntryTarget(target)) return;`; keep the `tag` local and the BUTTON line |
| 7 | `src/ui/screens/pause.js:1530-1532` (photo key) | lowercase tag input/textarea or `isContentEditable`, no SELECT | replace :1530-1532 with `if (isTextEntryTarget(ev.target)) return;` (the `target` and `tag` locals have no other use there; delete them) |
| 8 | `src/ui/station/screens/bar.js:867` | INPUT/TEXTAREA/`isContentEditable`, no SELECT | call the predicate |
| 9 | `src/ui/station/screens/ledger.js:241` | same as bar | call the predicate |
| 10 | `src/ui/station/stationApp.js:542` (`handleDigitKey`) | INPUT/TEXTAREA/SELECT or `isContentEditable` | call the predicate |
| 11 | `src/ui/fieldBuild/fieldBuildMode.js:987` | tag INPUT/SELECT/TEXTAREA only (this file is NOT in the job's list: add it, it is a caller; no builder is in it) | call the predicate |
| 12 | `src/ui/orrery/yardCarousel.js:419-423` (`isControl`: walks up to `host`, true for BUTTON/INPUT/SELECT/TEXTAREA/A or `isContentEditable`) | part of it is the field test | keep the walk for BUTTON and A; replace the field half (INPUT/SELECT/TEXTAREA/contenteditable) with the predicate (note `closest` also looks above `host`; harmless, nothing above the yard host is an editable) |
| 13 | `src/systems/autoTargetAssist.js:30-33` (exact copy, plus its own `isUiCommandTarget` copy :35-38) | exact copy | NOT in this job (Q2): `uiflight.in-hub-listeners` |

Not text-entry (do not touch, so nobody "finds" them later): `src/ui/input.js:168` `PAD_WIDGET_TAG` (which widgets a pad press activates), `src/ui/kit/focusLadder.js:11` and `src/ui/screens/settings.js:224` `CONTROL_TAGS` (Tab stops), `src/ui/orrery/text.js:20` `NAME_CAPABLE` (accessible-name pinning), `src/ui/orrery/helpRig.js:1074` `isControl` (pointer gesture gate), `src/systems/mobile/view.js:15` `UI_SELECTOR` (a thumb on a page control is not flying), `src/render/npuPlayground.js:554` (a dev playground), `src/ui/station/screens/shipworks.js:5326` (the sealed-bid field: a specific `data-lot-bid` input; it stops propagation, which stays), and every `document.activeElement` use (focus restore, not typing). `src/ui/bindings.js:87` is called by `emitVoiceDismissFromBinding` (:102).

Test shapes the predicate must survive: several tests pass plain objects as event targets with no `closest`, for example `test/claim-specializations.test.mjs:1119,1141` (`{ tagName: 'INPUT', isContentEditable: false }`, expects the Chart to ignore typing), and `{ tagName: 'BODY', isContentEditable: false }` in `test/rep-gated-docking.test.mjs:16`, `test/swarm-floor.test.mjs:480`, `test/target-interaction-semantics.test.mjs:22`, `test/ui-correctness-sweep.test.mjs:44`. Sites 4-11 read `tagName` directly, so those fakes work today. A closest-only predicate would silently return false for them (see T1).

## 3. The design call (made by the lead and Neon; do not reopen)

One predicate, `isTextEntryTarget(target)`, in `src/input/textEntry.js`, used by every ui/ caller and every flight file alike. Its contract:
1. If `target.closest` is a function: `!!target.closest(TEXT_ENTRY_SELECTOR)` where the selector is the current six terms plus `[contenteditable="plaintext-only"]`. This is what the flight and title routers already do, and it catches a keydown bubbling out of a child span inside an editable or a `[data-text-input]` composite.
2. Else, if the target is a plain object (a test fake or a synthetic event target): `tagName` (any case) is INPUT, TEXTAREA or SELECT, or `isContentEditable === true`.
3. Null, undefined, a non-object: false.
All INPUT elements count, including checkbox and range (today's behaviour on the title, flight and the in-ui router: global hotkeys stay off while any native input is focused). Do not narrow this.
Replays exact: the predicate only runs in DOM handlers, never in the sim step.

## 4. Files owned and NOT to touch

Owned (exact): `src/input/textEntry.js` (new), `test/input-text-entry.test.mjs` (new), `src/data/inputCapturePredicates.js` (delete `isTextEntryTarget` only; fix the header comment), `src/core/inputCapture.js` (import line :21 only), `src/ui/agentFeedback.js` (import line :14 only), `src/systems/input.js` (re-export line :10 only), `src/ui/input.js` (function :471-479 plus its import; also the comment at :471-475 goes), `src/ui/bindings.js` (:93-94), `src/ui/galaxyMap.js` (:6114-6115), `src/ui/orrery/helpRig.js` (:1034-1036), `src/ui/orrery/yardCarousel.js` (:419-423), `src/ui/screens/help.js` (:1222), `src/ui/screens/pause.js` (:1530-1532 only, plus the import line), `src/ui/screens/crucible.js` (:4153), `src/ui/station/screens/bar.js` (:867), `src/ui/station/screens/ledger.js` (:241), `src/ui/station/stationApp.js` (:542), `src/ui/fieldBuild/fieldBuildMode.js` (:987).
NOT to touch: `src/systems/autoTargetAssist.js` (hub-listeners job), `src/data/inputBindingLabels.js`, `src/ui/controlPrompts.js`, `src/ui/screens/settings.js`, `src/ui/screens/drill.js`, `src/systems/mobile/view.js` (Q3), `src/ui/station/screens/shipworks.js`, everything in "Not text-entry" above, any `src/ui/hud.js`, `src/ui/kit/bind.js`, `src/ui/markerCanvas.js`, `src/render/spectrum/overlay.js` (the HUD binder builder), `src/save/`, `src/render/`, `src/main.js`, and every file under the sim directories.

## 5. Steps (each lands on its own, game working after each)

Step A, the seam (no behaviour change except one new selector term):
1. Create `src/input/textEntry.js`: `export const TEXT_ENTRY_SELECTOR` and `export function isTextEntryTarget(target)` per section 3. No imports, no `document`, no `window`.
2. Move the three shared importers: `core/inputCapture.js:21`, `ui/agentFeedback.js:14` import from `../input/textEntry.js` (right relative path); keep `isUiCommandTarget` imported from the data file in inputCapture.js. Delete `isTextEntryTarget` from `data/inputCapturePredicates.js` and trim its header comment (it now says "UI command surface and flight neutralisation"). Edit `systems/input.js:10` to export only `isUiCommandTarget, shouldNeutralizeFlightInput`.
3. Add `test/input-text-entry.test.mjs` (section 6).
Gate: `node --check` on every touched file, the new test, `test/input-lifecycle.test.mjs`, `test/input-contexts.test.mjs`, `check:sim`.

Step B, move every ui/ caller and delete the private copies:
4. `ui/input.js`: delete the local `isTextEntryTarget` (:471-479), `import { isTextEntryTarget } from '../input/textEntry.js'`. The `textEntry` local at :598 and its three exemptions (map toggle :654-656, F1 help :662, Escape) are behaviour, not predicates: keep them exactly.
5. `helpRig.js:1034-1036`: delete `isTextEntry`, import the one, update the call at :1058. `help.js:1222`: `if (isTextEntryTarget(ev.target)) return;`.
6. Sites 4-11 per the table: each becomes one call. `galaxyMap.js:6114`: `const textEntry = isTextEntryTarget(target);` and the Escape line :6126 stays. `bindings.js:93-94`: one line, `if (isTextEntryTarget(target)) return false;`.
7. `yardCarousel.js:419-423`: keep the parent walk; inside it return true on tag BUTTON or A, and call `isTextEntryTarget(node)` for the field half. Do not call `isUiCommandTarget` here (it matches `#ui-root`, an ancestor of the host, and would make every press a control).
8. Done-grep (section 8) must show only the Not-text-entry rows and autoTargetAssist.js.
Gate: node --check on every touched file; the tests in section 6; `check:sim`.

## 6. Tests to add and tests that pin something

Add `test/input-text-entry.test.mjs` (pure, no DOM; build fake nodes with a minimal `closest` that matches a tag list, class, or attribute; no boot):
1. every tag: INPUT, TEXTAREA, SELECT true; BUTTON, A, DIV, BODY, CANVAS false.
2. contenteditable: `contenteditable="true"`, `""`, `"plaintext-only"` true; `"false"` false; a child span inside an editable true (via closest); a child inside `contenteditable="false"` nested in an editable follows closest (true).
3. `[data-text-input]` on a div and a child of it: true.
4. plain-object fakes with no `closest`: `{tagName:'INPUT'}`, `{tagName:'select'}` (lowercase), `{isContentEditable:true}` true; `{tagName:'BODY', isContentEditable:false}` false; null, undefined, `{}`, a string, a number false.
5. fuzz: a seeded loop (own LCG, not Math.random) over 500 random targets built from random tag, random attribute set and random ancestor chain; assert the predicate equals an independent reference (walk the chain, match tag or attribute) for each.
6. one wiring test per moved screen that already has a test harness: `voiceDismissBindingMatches` returns false for a `[data-text-input]` child and for a SELECT, true for a plain div with the key; the Chart's `onKey` ignores a SELECT target for the letter `n`; this reuses `test/claim-specializations.test.mjs` fakes (no edit needed there).
7. source pin, in the one new file: the files in section 4 contain no `tagName === 'INPUT'` and no `isContentEditable` (read the source with `fs`; the point is a regression guard, and it names the rule in its message: "one predicate, src/input/textEntry.js").

Pinned tests to rewrite: none expected. Before editing, run `git grep -n "isTextEntryTarget\|isContentEditable\|data-text-input" -- test scripts` (HEAD result: `isTextEntryTarget` is named in no test or script; `isContentEditable` appears only as a fake-target field in the five test files above, which keep working through contract 2). If a test imports `isTextEntryTarget` from `src/systems/input.js` or `src/data/inputCapturePredicates.js`, repoint it to `src/input/textEntry.js` and list the file in the report.

## 7. Traps

T1. Fake targets without `closest` (section 2, last paragraph). Contract 2 of the predicate exists for them. Do not "simplify" the predicate to closest-only: `test/claim-specializations.test.mjs:1119,1141` would silently stop proving the Chart ignores typing, and the keyboard walk could regress without a red test.
T2. `pause.js` is dirty in the working tree right now (the autosave rules builder owns lines 397-405 and `crucibleDraft.js`/`clips.js` edits belong to the startup builder). Edit only :1530-1532, with an exact-string edit, never a whole-file write, and do not stage the file wholesale; commit your hunk with `scripts/fleet/own-commit.sh`. If `git diff -- src/ui/screens/pause.js` shows edits inside :1520-1540 that are not yours, stop and report. `src/ui/input.js` and `src/ui/bindings.js` are clean today; re-check `git status --short` for every file in section 4 before starting. `crucible.js` is not in the startup builder's list (only `crucibleDraft.js` is); if it is dirty when you start, edit only :4153.
T3. `help.js`, `bindings.js` and `crucible.js` are also in `uiflight.in-bindings`' list; that job starts after this one lands. Do not pre-edit label code to save it work.
T4. Keyboard, mouse, controller and touch stay reachable. This job removes a handler's early return only when the target is a field, so no screen loses a pad or touch route. A pad confirm on a focused button never passes through these checks (they read `ev.target` of a keydown). The one widened refusal is SELECT (and `data-text-input` / bubbled child) on the five screens in section 1; a native dropdown keeps its own arrow and letter keys, which is the point. Escape and the Chart's M/N exceptions stay exactly where they are (ui/input.js:654-663, galaxyMap.js:6126).
T5. `src/input/textEntry.js` is imported by the sim lane graph (`core/inputCapture.js` is main thread, but `systems/input.js` is in the worker bundle through simLaneMain). It must stay import-free and must not mention `document` or `window`.
T6. Do not widen `isUiCommandTarget` or change `shouldNeutralizeFlightInput`; they answer different questions (a button or `#ui-root` is a command surface but not a typing surface).
T7. The `textEntry` local in `ui/input.js:598` is used four more times after the predicate; deleting the function but keeping the local is correct, deleting the local is wrong.
T8. The hide-dev-surfaces job landed: the lab screens only register in a dev build. A dev-only screen with its own check (none found by grep) is not part of this list; do not hunt for one.

## 8. Checks (builder; no boots, no browsers, no captures)

- `node --check` on every file in section 4.
- `pwsh -NoProfile -File .devshots/codex/deep-review/safe-test.ps1 test/input-text-entry.test.mjs test/input-lifecycle.test.mjs test/input-contexts.test.mjs test/claim-specializations.test.mjs test/ui-correctness-sweep.test.mjs test/target-interaction-semantics.test.mjs test/help-input-echo-lifetime.test.mjs test/flight-hud-keyboard-focus.test.mjs` (8 files). Second call, 4 files: `test/rep-gated-docking.test.mjs test/swarm-floor.test.mjs test/ui-control-labels.test.mjs test/massline-input-grammar.test.mjs`.
- `npm run -s check:sim` must print `63e8df38df2c427abe3060a79ff06a75c46b4fd2f5d85ce8b89b88a2ced4b31e` (this job moves no sim state).
- Done-grep: `git grep -n "isContentEditable\|tagName === .INPUT\|TEXTAREA\|isTextEntry" -- src` lists only: `src/input/textEntry.js`, the importers' use sites, the Not-text-entry rows of section 2, `src/ui/input.js:168`-style tag sets, and `src/systems/autoTargetAssist.js` (Q2).
- The lead after landing: `node scripts/engine/behaviour-lock.mjs check --jobs=2`; `node scripts/check-gamepad-screens.mjs` (pad reachability); one keyboard pass on the Chart search, the Bar and Ledger, and a type-in-the-Help-search check. No boot by the builder.

## 9. Done means

- `src/input/textEntry.js` exists and holds the only definition; `git grep -n "function isTextEntryTarget\|function isTextEntry\b" -- src` prints 2 lines (textEntry.js and the autoTargetAssist.js copy owned by `uiflight.in-hub-listeners`). On HEAD it is 4 definitions (data file, ui/input.js, helpRig.js, autoTargetAssist.js) plus 9 inline tag checks.
- Twelve call sites moved (table rows 1-12), three importers repointed, `data/inputCapturePredicates.js` has two exports, not three; `systems/input.js:10` re-exports two.
- `test/input-text-entry.test.mjs` passes with the 500-case fuzz; the 11 existing files in section 8 pass; `check:sim` prints the golden above; `node --check` clean.
- Report order: what a player now gets (no game key fires from a dropdown or composite field on the Chart, pause photo key, Bar, Ledger, voice dismiss, Help pin); what was checked and what it showed; what is unverified (no boot, no real browser: `closest` on SVG and shadow-DOM targets is the browser's, the tests use fakes) and the one leftover, autoTargetAssist.js.

## Review folded

Changed:
- Section 2 row 6 (crucible.js): the check sits inside `if (target && target.tagName)` and `tag` is still used for the BUTTON line two lines down; the step now says replace only the :4153 line and keep the local. Without this a builder deleting `tag` breaks the BUTTON guard.
- Row 7 (pause.js): spelled out that the `target`/`tag` locals become dead and are deleted, so no unused-local left; owned list notes the import line.
- Row 12 (yardCarousel): noted `closest` climbs above `host`.
- Section 9: existing-test count corrected from 12 to 11 (section 8 lists 7 + 4 existing plus the new file).

Checked and confirmed on HEAD: all 13 site lines and the three shared importers (inputCapture.js:21, agentFeedback.js:14, systems/input.js:10); `src/input/` does not exist; no test or script imports `isTextEntryTarget` (only a local variable in scripts/lib/pq017WorldSitePublicRoute.mjs:11397, in a page.evaluate, unrelated); only pause.js is dirty among owned files and its one hunk is at :397-400, clear of :1530; `simLaneMain.js:107` and `autoTargetAssist.js:3` import only the two predicates that stay in the data file; no builder running now (startup-ceilings, adventure-sim-early, autosave-constants, hud-binder, the two cloud lanes) owns any file in section 4 except pause.js.
Refused: adding a modulepreload line for `src/input/textEntry.js` in index.html (:704 preloads the data file). The new module is imported at the same level as its siblings, so it adds no waterfall hop and the file is outside this job. Refused: keeping a re-export shim in the data file (Q1 default stands).

## LEAD ANSWERS (2026-12-06 16:40, final)
- Q1: agreed; `src/input/textEntry.js` is the ONE definition (pure, no DOM globals, safe on the sim worker); `data/inputCapturePredicates.js` loses `isTextEntryTarget`; its three importers move; no shim.
- Q2: NOT deferred: move `autoTargetAssist.js:30` onto `src/input/textEntry.js` in this job too (it is a one-line import swap of a pure predicate; leaving one private copy is a second system). The done-grep must find zero private copies.
- Q3: agreed; do not touch the five files with no typing check.
- Start: after zcode's uiflight.hud-binder lands (SCREENS lane, one writer). `pause.js` has the autosave builder's hunk at :397-405: commit your pause.js hunk with `scripts/fleet/own-commit.sh`.
