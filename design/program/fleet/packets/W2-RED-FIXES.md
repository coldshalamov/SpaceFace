# W2-RED-FIXES — the red-test list holds only real game bugs again, and a mid-weight kill plays one authored voice

Seat: Claude builder (tests across lanes, plus the audio lane's kill-voice fix). Every fix below was diagnosed on HEAD, then checked by a second, adversarial agent; the verdict and the corrected fix are given for each one. Apply them exactly as written. Commit by exact paths when your checks pass. Do not push.

Changes: twenty-eight tests that fail today are fixed.
- Most of them pin a rule the owner has since changed (STALE_RULE) or use a test fake that drifted (BROKEN_FAKE). Each gets its new rule written into its assertion message.
- One test imports a function that was deleted on purpose (MISSING_CODE). Its dead case is removed.
- One is a real game bug (GAME_BUG). Since the kill-sound ladder was renamed, a player's kill of a mid-weight ship plays two voices (body plus confirm blip) instead of the one authored kill-confirmed voice. The kill-confirmed voice also lacks the crackle layer the new ladder added. Both are fixed, and the three kill-ladder sounds get captions.

Number:
- Known red tests in these files: 28 → 0.
- Player kills of mid-weight ships that play the doubled body plus confirm: all of them → 0.

Budget: 2.5 hours. Commit in four groups, one commit each:
1. audio/title;
2. adventure/law;
3. swarm content and render;
4. missions/HUD/localisation plus powers/fields.

## Rules for this job
- Edit only the files each fix names. Other builders are editing other files in this checkout at the same time:
  - the Maw body (`partsLibrary.js`, `modelTruth.js`, `collisionProxyManifests.js`, `ironMawFirebox.js`, forge);
  - the pause dial (`arcRail.js`, `hud.js`, `test/hud-receipt-geometry.test.mjs`);
  - image encoding (`canvasTextureStore.js`, `main.js`, `saveLoad.js`, `slotStill.js`, `flightFootageCapture.js`).
  - Never touch their files. Never run a tree-wide git reset, restore, checkout, clean or stash.
- Line numbers are approximate. Re-find each spot with `git grep -n`.
- Prove each fix by running its test before and after, through the watchdog only:
  - `pwsh -NoProfile -File .devshots/codex/deep-review/safe-test.ps1 <up to 8 files>`, output redirected to a file, then grep `^ℹ (tests|pass|fail)|^✖`.
  - Exit 99 means it was killed; exit 3 means low RAM, so wait and retry.
- If a fix as written does not turn its test green, read the code, fix it the way the verdict's reasoning says, and say so in your report. Never weaken an assertion just to pass. Every rewritten assertion carries the new rule in its message.
- `test/helpers/fake-dom.mjs` is shared by many tests. After adding `configurable: true`, run 8 other tests that import it (`git grep -ln "helpers/fake-dom" test`), and they must stay green.
- The audio fix does not move the simulation. `npm run -s check:sim` must still print sha `63e8df38df2c427abe3060a79ff06a75c46b4fd2f5d85ce8b89b88a2ced4b31e`.
- Do not boot the game or take captures.

## The fixes (verbatim from the adversarial check)

## audio-title

- [confirmed/STALE_RULE] FB-078 kill mass picks a body, adds a confirm, and does not hush a light hull (test/grok-audio-fb-ear.test.mjs)
  files: test/grok-audio-fb-ear.test.mjs  movesSim:false
  fix: Lines 45-47 expect sfx.killLight / sfx.killMedium / sfx.killHeavy (VANQUISH-1 293f3ab6208 made the ladder three layered thump+crackle bodies and rewrote test/fb-kill-mass-ladder.test.mjs the same way). Keep the other assertions. Message: 'VANQUISH-1: the kill ladder is three authored layered bodies'. Related real bug found while checking (see the L-EAR entry): captions for those three recipes are missing.

- [confirmed/STALE_RULE] FB-122 Helios stays harmonic and Sker stays percussive without rewriting state weights (test/grok-audio-fb-ear.test.mjs)
  files: test/grok-audio-fb-ear.test.mjs  movesSim:false
  fix: Line ~179: pass five stems, mixAudibleStemWeights({A:1,B:1,C:1,D:1,E:1},{A:1,B:1,C:1,D:1,E:1}) and expect {A:1,B:1,C:1,D:1,E:1}. Message: 'a neutral sector leaves all five stem weights (A-D plus the boss stem E) unchanged'. THEME_STEM_WEIGHTS already carries E (themeMatrix.js:150-157) and STEM_KEYS has five entries (line 15), so the code is right.

- [confirmed/MISSING_CODE] test/inf-detail-ear-4242.test.mjs fails to load (attractFlashSize import)
  files: test/inf-detail-ear-4242.test.mjs  movesSim:false
  fix: Delete the attractFlashSize import (line 20) and the test 'title attract impact blooms shrink under flash reduction and restore when it is off' (~lines 255-260). Do not restore the function: git history shows b777cc5bbfe TITLE-ATTRACT-1 removed it when the recorded-replay impact flashes were replaced by the production Foundry fight, and nothing in src or other tests references it (git grep).

- [corrected/GAME_BUG] L-EAR seed 4242: a mid-band player kill plays the signature once, no split doubling (test/l-ear-verb-one-voice.test.mjs)
  files: src/audio/audioSystem.js, src/data/audioRecipes.js, src/ui/captions.js, test/l-ear-verb-one-voice.test.mjs  movesSim:false
  fix: Two source fixes plus test edits. (1) src/audio/audioSystem.js:6011 change to `const signatureBundle = killedByPlayer && body.band === 'medium';` and fix the comment at 6005-6010 (it still says killSmall). The bundle was killed accidentally by VANQUISH-1, which renamed the medium recipe to sfx.killMedium without touching this condition, so the L-EAR fix (875f919508c: the authored sfx.killConfirmed plays once instead of body+confirm) is dead again. (2) BUT restoring the bundle alone would silently undo VANQUISH-1 for the commonest player kill, because sfx.killConfirmed's layers (audioRecipes.js:1779-1783) are ['sfx_kill_sine','sfx_kill_noise','sfx_kill_confirm'] and have no sfx_kill_crackle, which sfx.killMedium now carries. So also add 'sfx_kill_crackle' to the sfx.killConfirmed layers (sine, noise, crackle, confirm). Other users of killConfirmed (combatVerbCues kill verb, environmentMix vfx.kill, captions, sample binding kill_confirm_chime at audioRecipes.js:4395) are unaffected by an extra layer. (3) Test edits: line 123 deepEqual layers -> ['sfx_kill_sine','sfx_kill_noise','sfx_kill_crackle','sfx_kill_confirm'] with message 'the composite IS the medium body (thump, noise, crackle) plus the rising confirm'; line 133 -> !ids.includes('sfx.killMedium'); line 140 -> light.includes('sfx.killLight'); line 146 -> npc.includes('sfx.killMedium'). The bundle test at line 131 then passes (ids == ['sfx.killConfirmed']). Re-run test/fb-kill-mass-ladder.test.mjs, test/vanquish-1.test.mjs, test/audio-audit-1.test.mjs and test/inf50-al-pr-13.test.mjs (they touch kill recipe ids). SECOND REAL BUG found, same lane: src/ui/captions.js:239-241 has captions only for sfx_kill_sine, sfx_kill_noise and sfx.killSmall; sfx.killLight, sfx.killMedium and sfx.killHeavy have none. captionForGameplayRecipe('sfx.killMedium') returns the auto-generated text 'KillMedium.' (authored:false, urgency normal), and likewise 'KillLight.' and 'KillHeavy.'. Every NPC kill and every light or heavy kill caption has read like that since VANQUISH-1. Add authored entries: 'sfx.killLight' {text:'Light kill.',urgency:'high',event:'kill.light'}, 'sfx.killMedium' {text:'Kill.',urgency:'high',event:'kill'}, 'sfx.killHeavy' {text:'Heavy kill.',urgency:'high',event:'kill.heavy'} (same strings as the old rows; leave killSmall in place), and check test/captions tests and recipeCaptions.js:12 for a coverage list.

- [confirmed/STALE_RULE] title attract arms the live picture, clears on teardown, and never leaves a stale marker (test/main-menu-attract.test.mjs)
  files: test/main-menu-attract.test.mjs  movesSim:false
  fix: Line 20 expect '1' with message 'CX-131: the title holds its authored still and arms the 36 s plate drift (data-attract=1) as soon as the menu shows'. Rewrite the header comment (lines 5-6): the marker is '1', reduced motion never arms it, teardown clears it. Teardown assertions (undefined) stay. Hold-the-still is deliberate: e9a6fcd7780 (CX-131, 2026-12-02) changed mainMenu.js:1277 and updated test/title-attract.test.mjs:131/136 to '1'; DIRECTOR-BRIEF.md:59 and :140 call the still the best first picture and its replacement by a dark replay a fault. styles/kit.css:186 styles only data-attract='1'. Note the stale CSS comment and rule in src/ui/orrery/titleDoorsLayouts.js:68-75 still say data-attract='live' (nothing sets it), so the rule `:not([data-attract="live"]) .k-world--plate {opacity:1 !important}` always holds the plate: harmless and matches the ruling, but the comment should say so.

- [confirmed/STALE_RULE] title attract remains still when reduced motion is active (test/main-menu-attract.test.mjs)
  files: test/main-menu-attract.test.mjs  movesSim:false
  fix: Line 33 expect '1', message 'turning reduced motion off lets the title arm its plate drift'. Same edit as the first attract test. The reduced-motion half (undefined) already passes and still protects the accessibility rule.

## adventure-law

- [confirmed/BROKEN_FAKE] PQ-048.06 offers only a durable SCN Helios traffic patrol inside the lawful ring
  files: test/pq048-lawful-cargo-inspection.test.mjs  movesSim:false
  fix: In test/pq048-lawful-cargo-inspection.test.mjs boot(), right after line 46 (state.player.cargo.items = { ...cargoItems }) add `delete state.player.cargo.slots;` so ensureSlots (cargo.js:251) repacks the slot list from the fixture items before recompute() makes the slot list the truth. Hold stays honest: createSimulation's cargo.slots=[] (gameState.js:158) is an empty array, so without the delete ensureSlots never repacks and syncItemsFromSlots wipes items. The game is right.

- [confirmed/BROKEN_FAKE] contraband discovery is correlated but confiscated, fined, struck, and heated only by existing owners
  files: test/pq048-lawful-cargo-inspection.test.mjs  movesSim:false
  fix: Same single boot() fix: `delete state.player.cargo.slots;` after the items assignment on line 46.

- [confirmed/BROKEN_FAKE] escape is actual range separation, not a synthetic flee action
  files: test/pq048-lawful-cargo-inspection.test.mjs  movesSim:false
  fix: Same single boot() fix: `delete state.player.cargo.slots;` after line 46.

- [confirmed/BROKEN_FAKE] collateral and lifecycle interruptions settle the case without a second law report
  files: test/pq048-lawful-cargo-inspection.test.mjs  movesSim:false
  fix: Same single boot() fix: `delete state.player.cargo.slots;` after line 46. The lifecycle boot on line 281 uses the same boot() and is covered by it.

- [confirmed/STALE_RULE] selected moving cover retains expired provenance law
  files: test/swarm-942-bank-corridor.test.mjs  movesSim:false
  fix: In test/swarm-942-bank-corridor.test.mjs:262 change `h.s.tick - 181` to `h.s.tick - (ASSIST_CHAIN_WINDOW_S * 60 + 1)` (241) and import ASSIST_CHAIN_WINDOW_S from '../src/combat/impulseKernel.js'. For margin against the +2 s tumble bonus, `h.s.tick - 601` would also work. Add the message 'Swarm credit follows the 4 s assist-chain window (SWARM-TRUTH-1), not the 3 s impulse-provenance window; a hit older than the assist window credits nothing'. Not a game bug: a collision stamp 181 ticks old is still inside the 4 s window.

## swarm-content

- [confirmed/STALE_RULE] Everything Must Go: ninety seconds at half price on every till, chip on the glass
  files: test/swarm-course-twists.test.mjs  movesSim:false
  fix: In test/swarm-course-twists.test.mjs, import SWARM_FLOOR_PLANS and SWARM_FLOOR_WALL_GUN_PRICE from ../src/data/swarmFloor.js. Replace the line-541 assertion with: const spec = SWARM_FLOOR_PLANS.helios_core.wallGuns.find(g => g.id === rec.padId); assert.equal(rec.price, Math.max(1, Math.floor((spec.price ?? SWARM_FLOOR_WALL_GUN_PRICE) * 0.5)), `wall gun ${rec.padId} at half of its authored price (${rec.price}); foundry-gun-south is authored at 12 (commit 4e1bf5ec68b)`). This matches priceOf at src/systems/swarmFloor.js:262 (floor(base*0.5), minimum 1) and the spawn path at line 436.

- [confirmed/BROKEN_FAKE] ordinary zero-Scrap Equipment lets the pilot compare, fit and find a spare starter gun
  files: test/helpers/fake-dom.mjs  movesSim:false
  fix: In test/helpers/fake-dom.mjs, add configurable: true to the Object.defineProperty(node, 'textContent', ...) descriptor at lines 56-59 (alongside get/set). This lets crucible-draft-armory.test.mjs enableInspector (line 28) redefine textContent on the same node. The test's own redefinition then overrides the fake's aggregation with an equivalent one, so no test content changes.

- [confirmed/STALE_RULE] FB-021: the seed-4242 Crucible offers at least one emergent card by wave 12
  files: test/fb-emergent-weapons-drafted.test.mjs  movesSim:false
  fix: In test/fb-emergent-weapons-drafted.test.mjs at line ~195-199, change openSwarmDraft(h, 12) to openSwarmDraft(h, 10), rename the test to '...offers at least one emergent card by the wave-10 Bench', and change the assertion message to 'at least one authored emergent card is on the wave-10 Bench shelf (the Bench is the only Swarm armory stop, SWARM_DRAFT_EVERY = 10; no shop after non-Bench rounds, commit d4db73990f7)'. Keep the sibling offerDraft test at wave 12 unchanged.

- [confirmed/BROKEN_FAKE] round four prepares the opening Wasps and the first Choir before deepening the Wasp reserve
  files: test/foundry-render-set.test.mjs  movesSim:false
  fix: In test/foundry-render-set.test.mjs, add an inert _noteBodyFamilyWarmed() {} method to the fake owner object (next to _beginFoundryWaveStockHold, around line 262). The real _prepareFlightStockReserve calls this._noteBodyFamilyWarmed(spec, request) at renderer.js:28974 inside the try block. With the method missing, the TypeError is caught at the catch below it and the row is added to stoppedRows, so only one body per row is attempted. The body-family ledger is not under test here.

## missions-hud-l10n

- [confirmed/BROKEN_FAKE] all seven Tollman beats show authored title+counter at least 60 ticks before firing (and the three other boss-read reds: late mount/save:loaded, game:new clears, identities in one frame)
  files: test/helpers/fake-dom.mjs  movesSim:false
  fix: In test/helpers/fake-dom.mjs:56 add configurable:true to the Object.defineProperty(node,'textContent',{...}) descriptor. Verified: the boss-read tests (lines 386, 643, 1138, 1191) redefine textContent on a fake-dom node (liveRegion found via findAll on env.root), and the descriptor is non-configurable since c5c3bcd1c16. Other tests that define their own textContent use their own fakes, so the change is harmless to them.

- [confirmed/BROKEN_FAKE] a lost Tollman fight rewinds its act on recovery instead of leaving a silent braked hulk
  files: test/rc-463-retry-act-4242.test.mjs  movesSim:false
  fix: test/rc-463-retry-act-4242.test.mjs:108: change boot() to boot({ sectorId: 'sector_helios_prime', stationId: 'station_helios', stationPos: { x: 1400, z: 0 } }), the same honest setup the sibling tests at ~166 and ~197 already use. No source change.

- [confirmed/STALE_RULE] selected moving cover retains expired provenance law (swarm-942-bank-corridor)
  files: test/swarm-942-bank-corridor.test.mjs  movesSim:false
  fix: In test/swarm-942-bank-corridor.test.mjs (the 'expired' case, ~line 261) replace h.s.tick - 181 with h.s.tick - (Math.round((ASSIST_CHAIN_WINDOW_S + ASSIST_CHAIN_TUMBLE_BONUS_S) * 60) + 1) and import those two constants from '../src/combat/impulseKernel.js' (existing import on line 20). Give the case the message: 'a record older than both the 180-tick provenance window and the 4 s + 2 s assist chain (SWARM-TRUTH-1) is environmental'. Credit for a deliberate collision within the assist window is the intended unified rule (impulseKernel.js:21-23), not a bug.

- [corrected/STALE_RULE] feature copy and assembled templates reach the existing source-text lookup
  files: test/feature-localization.test.mjs, src/features/counterweightCircuit/prompts.js  movesSim:false
  fix: Diagnosis stands (1a7157543cb replaced the Counterweight result template with composed sentence lines; resultOfferSpec returns no detailTemplate/detailValues; 'WU/s' hint and '3.2 WU/s' are also stale). Apply it with these precisions: (1) replace the line-67 assertion with assert.equal(byMessage.has(result.detail), false, 'the composed Circuit receipt is built from sentences, not a template, so it is not claimed as an exact lookup'); (2) change the leg hint at line 76 to what definition.js:82 now says, 'Seat the load in the cradle at ≤ 4 m/s'; (3) drop the result row from the template list at 105-110 and the line-114 use, keeping the Cinderglass terms pair; (4) in the mounted-reader block (162-173) remove the localizeText(result.detailTemplate/updated.detailTemplate) assertions and the assert.notEqual(resultNode.textContent, result.detail) check; in es-MX assert resultNode.textContent === source.localizeText(result.detail) (unknown text must pass through verbatim, message 'composed receipts are not templated and pass through lookup unchanged'); replace /3\.2 WU\/s/ with /3\.2 u\/s/ (readModel.js prints 'Arrival speed: 3.2 u/s.'); (5) delete the dead detailCopy line at src/features/counterweightCircuit/prompts.js:47 (only reader of offer.detailTemplate in src). Honest limitation to note in the brief: composed Circuit receipts are no longer translatable in es-MX, but no es-MX catalog ships in src (only test catalogs), so no player is affected today. Run the rewritten file through the watchdog before landing, since the passthrough assertion was not executed. Optional follow-up: u/s versus m/s unit wording in readModel.js:292,345,360 and definition.js:114.

## powers-fields

- [confirmed/STALE_RULE] the held key IS the focus: Pull held with a knot previews the throw from the knot
  files: test/collector-pull-knot.test.mjs  movesSim:false
  fix: In test/collector-pull-knot.test.mjs boot(), set state.settings.gameplay.powerFire = 'aim' with a comment that the held-key preview is the Aim-first opt-in (R17). No source change.

- [confirmed/STALE_RULE] dry charge: the throw is refused with its own code, and nothing is consumed
  files: test/collector-pull-knot.test.mjs  movesSim:false
  fix: Same single boot() line (powerFire='aim') fixes this test; the refusal and no-consume assertions already pass.

- [confirmed/STALE_RULE] five powers have a fitting sentence, a drill, and a cone/ring/sheet volume
  files: src/data/scenarios/pq147-cone.scenario.json  movesSim:false
  fix: Edit src/data/scenarios/pq147-cone.scenario.json line 10: sentence must equal FIELD_DEFS.cone.sentence exactly ('Tap Plow to scoop loose rocks into a wall at your bow. Tap again to fire them all forward.'). Optionally reword instruction in plain Plow words. git grep confirms no other copy of the old sentence in src or test.

- [confirmed/STALE_RULE] the power rail surfaces real field/seed/scoop state on PULL, SHOVE, PIN and RIG
  files: test/pq147-00-powers.test.mjs  movesSim:false
  fix: Replace the RIG open-scoop assertions with: slot 5 is 'ready', name 'Plow', why not matching /Scoop/, even with an open planet scoop fixture (R17: slot 5 is the Plow only).

- [confirmed/STALE_RULE] focus loss and modal resume do not synthesize a Rig toggle or replay an uncommitted press
  files: test/power-interaction-outcomes.test.mjs  movesSim:false
  fix: Rewrite per diagnosis: after blur a repeat then key-up leaves the cone unchanged (discrete verbs in SAMPLED_EDGE_ACTIONS are not re-armed by repeat, input.js:444/578); fresh press still toggles; modal across a resting key does not fire; uncommitted press cancelled on blur; coneEvents [true,false].

- [confirmed/STALE_RULE] Gravity Marker is a real small-slot field setup weapon, not free target selection
  files: test/gravity-mark.test.mjs  movesSim:false
  fix: Replace the requiresTech assertion with assert.equal(weapon.requiresTech, undefined, 'retired into Pull: owned copies keep working, no research gate').

- [confirmed/STALE_RULE] winding fields start quiet; dissipating fields sag before expiry — strength is the envelope
  files: test/sf-230-field-loop-direction.test.mjs  movesSim:false
  fix: Split the test: Pull well is at envelope 1 from the first tick and holds (yank 3x then hold at authored strength, oneFeelPhaseTable); a Shove repulsor berm (fadeTo 0) sags, so assert tail envelope < 0.6 and lower pitch than early, using deployRepulsor and expireAt - FIELD_DISSIPATE_S/2. Rename accordingly.

- [confirmed/BROKEN_FAKE] Wave F3: opening trio spawns 3 raiders inside one well diameter and separated by > hull length
  files: test/wave-f3-opening-trio-well.test.mjs  movesSim:false
  fix: Push the pending item as { ...raidPlan, dueAt: 0, defers: 0, fireReadyExpired: true } so the director's own hold-expired path (encounterDirector.js:1459) fires the authored plan; comment that opening-raid-waits-for-laden-carrier.test.mjs owns the carrier-wait behaviour.

- [confirmed/STALE_RULE] Well Golf negatives: an untouched pass through the field, or a path that already entered it, earns nothing even with a terrain kill
  files: test/pq146-field-routes.test.mjs  movesSim:false
  fix: Both blocks assert alive===true with hull >= 85 (R11 uncaused-contact cap of 15% of hull, never a kill; ownerless arena fields do not energise ships), keep tricks.length===0 and fieldExit()===null; retitle to say the world bump is an uncaused scratch, not a kill. The positive Well Golf test (real shove, caused) still kills and stays green.
