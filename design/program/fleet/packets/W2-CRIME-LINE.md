# W2-CRIME-LINE — a crime names itself on the glass the moment it happens

Seat: Claude builder (one sim file, `heat.js`, plus the HUD's wanted alert and its text module). The design call is made below. Build exactly that. Commit by exact paths when your checks pass. Do not push.

Changes: a cloud test machine fired on a berth hauler in the opening. Heat went 0 → 0.1425 in ten bursts, and the HUD said nothing. The heat system deliberately plateaus unprovoked hits just under WANTED (`HIT_SUSPICION_MAX = WANTED_THRESHOLD * 0.95`), and the HUD's wanted alert (`hud.js ~5777-5826`, `syncWantedAlert`) only speaks at or above 0.15. A new player can shoot traffic, smuggle, or run the customs weir and never be told the law noticed.

After this change, the first heat rise from each crime shows one short amber line in the alert lane. It names the act and the victim and says how to stop. When heat crosses WANTED, the existing red WANTED line replaces it; that line already names the convicting incident.

Number: crime causes that raise heat with no line on the glass: 4 (unprovoked hit, smuggling bust, customs weir bolt, faction hostile) → 0.

Budget: 90 minutes.

## Why (lines on HEAD; re-find them with `git grep -n` before editing)
- `src/systems/heat.js`:
  - `_raise(delta, reason)` (~607) is the one writer.
  - `_emitChanged(reason, force, previousValue)` (~906) builds the `heat:changed` packet. The packet carries `reason` and `incident` (for validated receipts) but no victim for chip-level causes.
  - Callers: `_onDamage` (~574, 'unprovoked hit'), the smuggling bust listener ('smuggling bust'), `customs:weirBolt` ('customs weir bolt'), `faction:aggro` (~404, 'faction hostile').
- `src/ui/hud.js` `syncWantedAlert` raises `{ key: 'wanted', sev: 'danger' }` only when `v >= 0.15`.
- `src/ui/wantedReason.js` (`wantedKindText` ~162, `wantedAlertText` ~178) owns the wanted wording.

## Build (the design call; do not redesign it)
1. **`heat.js`: ids ride the packet; words do not.**
   - The packet's existing `reason` string already tells the four causes apart: 'unprovoked hit', 'smuggling bust', 'customs weir bolt', 'faction hostile'. Only two facts are new: who was hit, and whether it was a collision.
   - `_raise(delta, reason, facts = null)`. Only two callers pass facts:
     - `_onDamage`: `{ victimId: p.targetId, rammed: p.origin?.kind === 'collision' }`;
     - faction aggro: `{ factionId: p.factionId }`.
   - `_emitChanged` copies them onto the packet as plain **enumerable** fields: `victimId`, `rammed`, `factionId`. They are omitted when absent, never written as `null`. No labels and no strings: the words are built on the screen side.
   - Why enumerable: sim events cross from the worker to the main thread by structured clone, which drops non-enumerable fields. The HUD would never see them. (`previousLevel` is non-enumerable and already never reaches the main thread.)
   - Keep the facts only for the emit that the raise itself triggers. A throttled raise that does not emit drops them.
   - No other heat behaviour changes. Values, thresholds, the throttle and the grace stay as they are.
   - **The replay digest hashes every enumerable field of every event.** Acceptance is `check:sim` sha unchanged. The lead then runs every replay; any that moves must move only because of these new fields on `heat:changed`, which the lead checks with `BL_EVLOG`. Do not add any other field.
2. **`wantedReason.js`: one text function.** Add `suspicionLineText(packet, state)`. It builds the victim's words from `state` on the screen side: the entity's existing scan or display label (`data.scanLabel`, `data.name`), else a class word ("a hauler"), else "a ship". Reuse how this file already names victims. It returns:
   - 'unprovoked hit', not rammed: `Fired on <victim> · Security is watching · Hold fire`
   - 'unprovoked hit', rammed: `Rammed <victim> · Security is watching`
   - 'smuggling bust': `Contraband found · Security is watching`
   - 'customs weir bolt': `Ran the customs weir · Security is watching`
   - 'faction hostile': `<Faction> turned hostile · Security is watching`
   - any other reason: `null`.

   Follow the file's existing localisation and wording helpers. If its strings go through a `t()`/source-text table, add these there the same way.
3. **`hud.js`: the amber line.** In the existing `heat:changed` handler, when all of these hold:
   - `packet.value > packet.previousValue`;
   - `packet.value < packet.threshold`;
   - `suspicionLineText(packet, state)` is not null;

   then raise `{ key: 'suspicion', sev: 'warn', text, ttl: 5 }`.
   - Dedupe: the same reason and victim do not raise again within 6 s of sim time. A chip stream from one held trigger is one line, not ten.
   - **It must show in the opening.** The cloud run fired on a hauler before the first dock and saw nothing. Gunfire is never graced, so the player has to be told. Follow the line through the alert lane and every gate on the way, including the opening's one-voice rule in `hudAttention.js` (~192: "errors, warnings … still draw") and any Adventure-glass filter. Prove with a test that it reaches the lane while `openingQuiet(state)` is true. If a gate drops it, admit `key: 'suspicion'` at that gate. Do not widen the gate for anything else.
   - When the WANTED line raises, clear `'suspicion'`.
   - No new listener and no new timer. This lives beside `syncWantedAlert`.
4. **Grace guard (test only, unless it finds a hole).** In the opening (`openingCollisionGrace(state)` true), a pilot collision hit and a pilot collision kill on harbour traffic add zero heat by every path (damage chip, kill receipt, faction aggro) and raise no suspicion line. After the dock beat they do.
   - A cloud run saw 0 → 0.22 heat from one ~100 m/s first contact "pre-dock". If your test shows a path that still adds heat in the opening, fix it at that path: `faction:aggro` raised from a graced collision is the likeliest. Name it in your report.
   - If the test is green, the cloud run was most likely outside the onboarding lesson. Say so.

## Rules
- Edit only `src/systems/heat.js`, `src/ui/wantedReason.js`, `src/ui/hud.js` (the wanted/suspicion block only) and new or existing heat/wanted tests.
- Other builders are working in the phone HUD styles (`hudStyles.js`, `mobileCssSource.js`, `powerRail.js`, `markerCanvas.js`), and zcode is in `main.js`, `canvasTextureStore.js`, `clips.js` and `flightFootageCapture.js`. Stay out of those files.
- No game boots, no captures, no `ui-bench`, no `behaviour-lock` (the lead runs the replays).

## Checks
- New `test/heat-suspicion-line.test.mjs`. Drive the heat system with a fake bus and assert:
  - an unprovoked hit on a non-hostile hauler emits `heat:changed` with `reason === 'unprovoked hit'`, the hauler's `victimId` and `rammed === false`, and the packet survives `structuredClone` with those fields intact;
  - `suspicionLineText` gives the exact strings above;
  - the line reaches the alert lane while `openingQuiet(state)` is true;
  - ten hits inside 6 s produce one suspicion line;
  - crossing WANTED clears the suspicion line and raises the WANTED line;
  - the grace guard in item 4.
- Run every test that `git grep -ln "heat:changed\|wantedReason\|syncWantedAlert\|systems/heat.js" test` lists, plus the new one, through the watchdog, at most 8 per call:
  `pwsh -NoProfile -File .devshots/codex/deep-review/safe-test.ps1 <files>`.
  Anything red must be red on HEAD too (prove it by swapping the HEAD file in, then restoring and verifying with `git diff --stat`), or be fixed.
- `node --check` on every touched file.
- `npm run -s check:sim` must still print sha `63e8df38df2c427abe3060a79ff06a75c46b4fd2f5d85ce8b89b88a2ced4b31e`. If it moves, find out why before committing. Do not re-record anything.

## Report
Lead with done or not done. Give the commit sha, the five lines as a player sees them, which gate (if any) you had to admit the line at, what the grace guard found, and the `check:sim` sha.
