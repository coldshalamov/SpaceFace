# Waste audit 03 — systems: flight / weapons / combat / fields / tether

**From:** the systems-lane waste auditor (read-only; no game code changed).
**Read first:** `.devshots/perf-audit-2026-12-07.md` (64 findings) and `.devshots/waste-audit-2026-12-08.md`
(22 findings). Nothing in either report is repeated below. Where a finding extends one of their
families (S1 scans, W4 index sentinel, W6 dead exports, W7 ForBench, W12 context sinks, W13
zero-consumer receipts, W19/W20 helpers), the extension is named explicitly and only the new
instances are listed.
**Scope:** 49 files / 47,137 lines: `src/systems/flightV3.js`, `weapons.js`, `bombs.js`,
`mines.js`, `countermeasures.js`, `fields.js`, `fieldDepletion.js`, `impulseCharges.js`,
`hullBurst.js`, `massSeed.js`, `emergentPrimitives.js`, `environmentMaterials.js`,
`tetherGameplay.js`, `massline*` (8 files), `lineProgression.js`, `combat.js`, `combatOutcome.js`,
`collisionConsequences.js`, `tumbleStates.js`, `stuntGrammar.js`, `latchNine.js`, `scissorwake.js`,
`cloak.js`, `cruise.js`, `heroManeuvers.js`, `actions.js`, `aiPorts.js`, `aiFireIntent.js`,
`aiEncounter.js`, `capitalBoss*` (3), `kilnback.js`, `mothlight.js`, `palletJack.js`,
`secondRinse.js`, `dockingCorridor.js`, `attachmentWorlds.js`, `beamRepairResources.js`,
`radiatorFins.js`, `powerVerbs.js`, `plow.js`.
**Method:** exported-symbol census over the 49 files (466 exports, checked against `src`, `test`,
`scripts`, `tools`); call graphs by `git grep`; every cited line read in this session; event
producers checked against listeners; job overlap checked against `plans/first-hour/jobs-v2.json`.
No boots, no long suites, no tree-wide git commands.

## 1. Coverage ledger

`F` = every line read. `U` = header, exports, `update`/`step` and every hot callee read, rest
scanned. `H` = header/exports and the tick entry only (module is thin, data-shaped, or its job is
already queued). `Findings` = the F-numbers in §2.

| Group (files) | Lines | Read | Findings |
|---|---:|---|---|
| `flightV3.js` | 2,647 | U | — |
| `weapons.js`, `bombs.js`, `mines.js`, `countermeasures.js` | 8,239 | U | F2, F4, F9, F11 |
| `fields.js`, `fieldDepletion.js`, `impulseCharges.js` | 6,645 | U | F4, (W4 copy) |
| `hullBurst.js`, `massSeed.js`, `emergentPrimitives.js`, `environmentMaterials.js` | 3,504 | U/H | F4, (W7 copy) |
| `tetherGameplay.js` | 4,900 | U | F3, F4, F6, F14 |
| `massline*` (InputGrammar·F, ControlLaw·F, ImpactDamage·F, Threats·F, Impacts·U, Snares·U, Telemetry·U, Throw·U) | 4,308 | F/U | F4, F5, F8, F9, F10 |
| `lineProgression.js`·F, `combat.js`·U, `combatOutcome.js`·H | 2,800 | U | F6, F7, (W5 copy) |
| `collisionConsequences.js`, `tumbleStates.js` | 3,123 | U | F1, F4, F5, F13 |
| `stuntGrammar.js`·U, `latchNine.js`·F, `scissorwake.js`·F | 617 | F/U | F9 |
| `cloak.js`, `cruise.js`, `heroManeuvers.js`, `actions.js`·F | 1,634 | U | F9 |
| `aiPorts.js`, `aiFireIntent.js`·H, `aiEncounter.js` | 4,225 | U/H | (built-but-off #30) |
| `capitalBossEncounters.js`·H, `capitalBossRuntime.js`·H, `capitalBossRecord.js`·F | 1,853 | H/F | — |
| `kilnback.js`, `mothlight.js`, `palletJack.js`, `secondRinse.js` | 1,614 | U | (W7 copy) |
| `dockingCorridor.js`·U, `attachmentWorlds.js`·F, `beamRepairResources.js`·F, `radiatorFins.js`·F, `powerVerbs.js`·F, `plow.js`·F | 1,028 | U/F | F12 |

Totals: **47,137 lines, 14 full, 35 scanned (tick/callees), 0 unopened.**

## 2. Ranked findings

Ranked by (player-felt benefit × confidence) ÷ (removal risk + migration size). F1–F3 and F11 are
per-tick waste; F4–F7 are structural contracts; F8–F13 are cleanup; F14 is a context seam.

### F1 — Per-flight-tick `Set` + attachments-array allocation before the consequence gate
**[Class 1]** `src/systems/collisionConsequences.js:161-165` (`update`), `src/systems/hullFracture.js:76-97`
(`protectedPlatingIds`) and `:108-119` (`holdAttachedPlatingLifetimes`), `src/combat/ploughFlight.js:91-111`
(`trackPloughReleases`).

**What:** `collisionConsequences.update` runs `holdAttachedPlatingLifetimes(state, dt)` and
`trackPloughReleases(state)` on **every flight tick, before** the `weaponImpulseConsequences` gate
(`:164`). `protectedPlatingIds` allocates a fresh `new Set()` and a fresh array from
`Object.values(state.combat.attachments.byId)` every call, then the lifetime loop usually does
nothing. `trackPloughReleases` allocates `Object.keys(rec.released)` (`:110`, a fresh `[]` when
empty) and does a `state.entities.get` for the player every tick.

**Proof:** the call order is literal (lines 162–165); `protectedPlatingIds` is a `new Set()` at
`:77` plus `Object.values(...)` at `:92`; `trackPloughReleases`'s `Object.keys(rec.released)` at
`:110` runs before the `isPloughing` early-out. Neither function tests "is there anything to hold"
before allocating.

**Scale:** 2–3 short-lived objects + one `O(attachments)` copy per flight tick for the whole
session, ~120–180 allocations/s even in empty flight. Small in ms, exactly the "computed for an
audience of nobody" shape; the file's own quiet latch at `:172-178` already exists for the queues.

**Convergence:** pass a reused scratch `Set` into `protectedPlatingIds(state, out)` (the repo's
standard out-param); iterate attachments with `for (const key in byId)`; add a cheap "protected
plating count" early-out so an empty flight does no `Set` work at all; replace `Object.keys` with
a reusable key array (or gate on `rec.prevHeld !== held`). Keep the semantics identical.

**Risk:** low. **Guard:** the crowd-cost fixture (it already wraps this file's internals),
`node --test` for collision consequences, `check:sim` exact (no behaviour change).

### F2 — Incoming-lock alert does a second full weapon-ship scan every tick, and a guaranteed-empty one on the quiet path
**[Class 1]** `src/systems/weapons.js:1086` (quiet call), `:1160` (normal call), `:1372-1399`
(`_publishIncomingLock`), `:479-495` (`npcWeaponsSubsystemQuiet`), `:3490-3506` (`npcWeaponsNeedTick`).

**What:** `_publishIncomingLock` walks every weapon ship to answer "does any NPC hold a completed
lock on the player?" On the normal path `_tickWeapons` (`:1105-1161`) has just visited every ship
and `_tickLock` (`:1309-1366`) is the single writer of `combat.lockTarget`/`lockProgress`. On the
quiet path the latch was armed only if `npcWeaponsSubsystemQuiet()` returned true, and that
predicate refuses whenever any non-player ship has
`combat.lockTarget != null && (combat.lockProgress||0) > 0` (`npcWeaponsNeedTick` at `:3498-3499`).

**Proof:** the quiet-path predicate is exact — `npcWeaponsNeedTick` returns true for a live lock,
so a latched tick provably has no completed lock; the loop at `:1379-1389` can only set
`locked=false`, then compare against the already-false `_playerIncomingLock` (`:1390`). On the
normal path the same lane was just walked at `:956-971`.

**Scale:** `O(weaponShips)` × 2 per tick. 30–200 weapon ships is 1.8k–12k property reads/s for
an alert that changes on an event, not a tick.

**Convergence:** let `_tickLock` maintain one scalar (or a holder count) as the lock owner; have
`_publishIncomingLock` read it and emit on change. The quiet path publishes `false` without
scanning (the latch already proves it). This is the "one writer, one read" shape the file uses
elsewhere (`_beamFiring`, `_weaponsQuiet`).

**Risk:** low; the only care is the early return in `_tickLock` when a ship has no `ws`/`combat`
(those ships cannot hold a lock, so they cannot contribute). **Guard:** existing
`weapons-npc-quiet-latch.test.mjs` and the incoming-lock/MISSILE LOCK warning test.

### F3 — Acquisition preview rebuilds the whole candidate/obstacle/ranking snapshot at tick rate while the pointer moves
**[Class 1]** `src/systems/tetherGameplay.js:641-647` (call), `:1252-1300` (`_refreshAcquisitionPreview`),
`:150` (`ACQUISITION_REFRESH_S = 0.08`), `:162` (`ACQUISITION_CURSOR_WAKE_WU = 10`),
`:3472-3481` (`acquisitionCursorMoved`), `:3234-3422` (`buildAcquisitionSnapshot`),
`:3543-3566` (fresh receipt).

**What:** with no line latched, every tick calls `_refreshAcquisitionPreview`. A 12.5 Hz gate
(`0.08 s`) is defeated whenever the cursor moved ≥ 10 world units (`acquisitionCursorMoved`), so
while the player aims — most of flight — the snapshot is rebuilt each tick: spatial-hash query
around the player (radius `maxLength + 128` ≈ 518 WU), asteroid-field query, one obstacle batch
over every candidate, per-candidate admission, two sorts (`:3311-3312`) plus
`rankMasslineIntent`'s own sort, and a fresh receipt object (`id` template, alternatives array of
up to 3 entries).

**Proof:** the gate condition at `:1255` includes `!cursorMoved`; `acquisitionCursorMoved` returns
true on a 10 WU delta (`:3480`), and 10 WU is smaller than a ship radius (player radius ≈ 12,
`plow.js:116`). The branch at `:641-644` runs whenever `wantsLatch` is false, i.e. ordinary
flight.

**Scale:** 10–60 nearby bodies per rebuild in a belt; at 60 rebuilds/s this is the largest
per-tick allocation/compute block in the tether system, and most rebuilds publish a receipt whose
selected id and reason are unchanged.

**Convergence:** split the snapshot into (a) candidate admission + obstacle batch, cached on
`(player cell, entityIndex version, 0.08 s)` and (b) a cheap re-rank of the cached eligible array
on cursor wake. Reuse one receipt record and update its fields in place (HUD reads it
synchronously, same discipline as `runtime.sweepCommit` in `masslineThreats.js:201-211`), and skip
the publish when the selected id/status/alternatives ids are unchanged. Do not raise the cursor
threshold blindly: the preview must still lead a fast flick.

**Risk:** medium only for feel (preview latency / stale label). **Guard:** the existing
tether-latch eligibility/acquisition tests, plus one HUD look at the latch marker while strafing.

### F4 — "Get the combat kernel / attachments" is implemented eight times in this lane, with two fallback orders and inconsistent `ensureKernel`
**[Class 3 / 4]** Authority: `src/combat/kernel.js:67-77` (`getCombatKernel`). Local lookups:
`src/systems/lineProgression.js:72-81`, `masslineImpactDamage.js:158-163`,
`masslineThrow.js:1032-1040`, `masslineSnares.js:749-755`,
`collisionConsequences.js:1085-1090`, `massSeed.js:733-741`, `weapons.js:3073-3076`,
`mines.js:572-584`. Damage-route twins (a second, related family):
`mines.js:572`, `impulseCharges.js:1930`, `bombs.js:1741`, `hullBurst.js:551`, `drill.js:2084`.

**What:** all eight lookups answer "where is the attachment service", but not the same way.
`masslineImpactDamage` and `collisionConsequences` try `registry.get('combat')` first then
`actions`; `masslineThrow`, `masslineSnares`, `massSeed`, `weapons` try `actions` first then
`combat`; only `lineProgression._attachments()` calls `combat.ensureKernel()` when `.kernel` is
absent (`:76-79`), the others return `null` silently. The five `_routeDamage` copies have already
drifted: four call `ensureKernel()` when the helper is absent, while `hullBurst._routeDamage`
(`:551-556`) only tries the helper then emits the bus event, so a hull-burst hit is dropped if
`helpers.routeCombatDamage` was not bound, where the same hit from a bomb or charge would still
route.

**Proof:** the two lookup orders are visible in the cited bodies; `combat.js` creates the kernel
in `init` (`:414`) and can rebuild it (`:906-912`); `hullBurst`'s missing kernel fallback is
visible against `bombs.js:1741-1747`. The drift is not hypothetical — it is already in the tree.

**Scale:** one lookup per event/per tick in each system; the cost is the init-order contract and
the drift, not milliseconds. The failure mode is a Line/damage/attachment that works in one
update order and quietly does nothing in another — exactly the class the manifest-order tests
exist for.

**Convergence:** add one non-creating `peekCombatKernel(ctx)` / `peekAttachments(ctx)` to
`kernel.js` (same lookup order, no `createCombatKernel`), make `getCombatKernel` call it, and move
all eight lookups to it. For damage, one `routeDamage(state, ctx, request)` helper in the kernel
module (helpers → peek → kernel → bus, or fail loud) replaces the five twins. Keep `actions.js`'s
`getCombatKernel(ctx)` as the only creating caller.

**Risk:** low with a non-creating peek; medium if these systems are allowed to create the kernel
earlier than combat's init. **Guard:** one fixture that registers these systems in reverse init
order and asserts each finds the same kernel and that a hull-burst hit routes; 
`authoritative-manifest.test`.

### F5 — The `physics:impact` contract version is a bare `1` repeated in six files, and one consumer deliberately falls back to the legacy path
**[Class 4 / 3]** Producer: `src/core/physics.js:3890` (`consequenceKernelVersion: 1`). Readers:
`src/systems/collisionConsequences.js:191`, `src/systems/masslineImpactDamage.js:97` (inverted),
`src/combat/statuses.js:65`, `src/features/rigWorkshop/cargoImpact.js:14`, `src/render/vfx.js:891`.

**What:** six independent copies of the same version literal. `collisionConsequences` ignores
unmarked impacts; `masslineImpactDamage` keeps its old tumble path **for** unmarked impacts and
ignores marked ones. So an emitter that forgets the stamp silently routes to the legacy damage path
while the new consequence owner ignores the contact, with no error.

**Proof:** the literal census above; the inverted guard is explicit at `masslineImpactDamage.js:94-98`
("Keeping the older Massline-only fallback for unmarked fixtures/compatibility").

**Scale:** per admitted impact; correctness/duplication, not frame cost.

**Convergence:** export one `IMPACT_CONTRACT_VERSION` (or `isConsequenceImpact(payload)`) from the
producer or a no-import leaf, migrate the five readers, then delete the legacy fallback in
`masslineImpactDamage` once the producer provably stamps every contact. The wire already admits
the field (`simEventRing.js:99`), so the transport is not the blocker.

**Risk:** low. **Guard:** a contract test that builds the payload through the producer and asserts
every consumer accepts it; a grep ratchet on `consequenceKernelVersion` (only the leaf and the
producer).

### F6 — Retired line over-class strain is half-deleted: five dead constants, two write-only fields, and a HUD branch that can never fire
**[Class 2 / 7]** `src/systems/tetherGameplay.js:136-140`; `src/systems/lineProgression.js:42,43,94,
98,102,129,139,147,158,159,193-199,207,208,223`; reader `src/render/lineVisualProfile.js:77,89,92`
and `src/ui/lineStrainReadout.js:4-11,79`.

**What:** R12 retired over-class strain, but the mechanical leftovers remain: `LINE_OVERCLASS_HEAT_S`,
`LINE_OVERCLASS_TURN_MIN`, `LINE_OVERCLASS_REEL_MIN`, `LINE_OVERCLASS_SNAP_GRACE_S`,
`LINE_EXACT_MASS_T` are declared and never referenced anywhere else (the 12.4 t value is hardcoded
again at `lineProgression.js:110`); `_heldAttachmentId` and `_snapGraceUntil` are assigned in nine
and eight places respectively and never read; `update()` writes
`overClass=false` and the three neutral factors every tick, then decays `winchHeat` to zero; the
render reader still draws "OVER CLASS · WINCH n%" from fields that are now constant.

**Proof:** `git grep` for the five names returns only the declaration lines; `_heldAttachmentId`
and `_snapGraceUntil` appear only as assignments in `lineProgression.js`; `lineVisualProfile`
reads `winchHeat`/`overClass` at the cited lines. `RADIATOR_FIN`-style data constants are not
involved.

**Scale:** five state writes + one decay per tether tick; five save fields; a permanently-dead HUD
row. Small cost, large "is this feature real?" confusion.

**Convergence:** delete the five constants, both private fields and their assignments, the neutral
bag writes, and the render/UI over-class branch in the same change. Keep `classFullControlMassT`
(it is the live read). `lineProgression` still owns class progression.

**Risk:** low; the render branch must go in the same commit or it starts showing `null`. **Guard:**
a line-progression save/load test and a grep ratchet on `overClass|winchHeat` in `src/systems`.

### F7 — `normalizeLineProgression` is a pass-through, so retired save keys persist forever
**[Class 7]** `src/data/lineProgression.js:242-269` (`out = { ...base, ...raw }` at `:259`);
writer `src/systems/lineProgression.js:214-216`.

**What:** the normalizer copies every unknown key from the loaded bag into the live bag, and
`serialize()` returns that bag. A field retired in code (e.g. the over-class set in F6) is never
dropped from a save; it survives every load and is re-saved, and a renamed key keeps both names.
`normalizeRadiatorFins` (`src/systems/radiatorFins.js:59-71`) is the allowlist shape this should
have.

**Proof:** the spread is the first statement after the defaults, and nothing deletes unknown keys;
`serialize()` returns `{ data: this._ensureBag(this.state) }`.

**Scale:** one small bag, but permanent schema noise and a trap for every future rename in the
line progression.

**Convergence:** build `out` from an explicit allowlist of the fields the game reads; old saves
need no migration because extra keys are simply ignored. Do this before/with F6.

**Risk:** low. **Guard:** a round-trip test that normalizes a bag containing retired keys and
asserts the output shape.

### F8 — The tether-control-contest law has no production caller; only its test exercises it
**[Class 6 / 2]** `src/systems/masslineThreats.js:45-47` (three constants), `:345-397`
(`resolveTetherControlContest`); caller `test/tether-control-raider.test.mjs:13-84`.

**What:** a roughly 50-line, deterministic contest resolver (anchor break / displaced / outmassed /
raider-control, with frozen records) ships in the registered system but nothing in `src` calls it.
`masslineSnares.js` has its own `TETHER_CONTROL_RAIDER_TELEGRAPH` (`:39,:92`) for the raider's
warning, but never the contest resolution.

**Proof:** `git grep -n "resolveTetherControlContest"` returns the definition and the test import
only. No event, HUD, AI or tether path references it.

**Scale:** zero runtime cost; roughly 50 lines + 3 exports + a test that proves a function the player can
never meet. Under "built but unconnected is not done", this is either a missing wire or dead code.

**Convergence:** wire it where the raider line is actually contested (the snare/tether controller
already owns the telegraph), or delete the function, constants and test. Do not leave it as a
test-only production API.

**Risk:** product intent question (is the raider contest meant to ship?); the waste is proven
either way. **Guard:** if wired, one end-to-end test that a raider contest yields a receipt on the
player route; if deleted, the dead-export ratchet.

### F9 — Declaration-only exports and one duplicated tuning value (extends W6, new instances)
**[Class 2 / 3]** `src/systems/bombs.js:1899` (`listBombs`); `src/systems/cloak.js:58`
(`AMBUSH_DAMAGE_MULT = 3`); `src/systems/masslineControlLaw.js:11-12`
(`STRAIN_DANGER_THRESHOLD`, `STRAIN_GLOW_DANGER_BAND`); `src/systems/stuntGrammar.js:14-15`
(`STUNT_SYSTEM_SCHEMA_VERSION`, `MAX_RECENT_TRICKS`). Duplicate value: `src/combat/damage.js:1425`
hardcodes the same `3` that `AMBUSH_DAMAGE_MULT` declares and nobody imports. Dead receipt:
`src/systems/cloak.js:222` emits `cloak:ambush`, and `git grep` finds no listener in `src`.

**Proof:** the identifier census across `src/test/scripts/tools` returns exactly one occurrence
(the declaration) for all seven names; `damage.js:1420-1425` reads `ambushUntil` directly and
returns the literal `3`.

**Scale:** ~10 lines of code, one dead event, one tuning value that can drift between the cloak
owner and the damage writer. `cloak:ambush` belongs to W13's zero-consumer-receipt family.

**Convergence:** delete the dead declarations; move the ambush multiplier to the damage owner (or
import the cloak constant in `damage.js`) so one file owns the number; delete the `cloak:ambush`
emit or give it a real consumer. Keep `STRAIN_GLOW_DANGER_THRESHOLD` (it is used by onboarding and
the cadence table).

**Risk:** low. **Guard:** W6's dead-export script as a ratchet; one damage test pinning the 3×
ambush window.

### F10 — The 0.75 "overload strain" threshold is declared four times, twice with a comment instead of an import
**[Class 4]** `src/systems/masslineControlLaw.js:10-12` and `:25`; `src/systems/masslineThreats.js:36`;
`src/systems/masslineTelemetry.js:34` (used at `:386`).

**What:** `STRAIN_GLOW_DANGER_THRESHOLD` (exported, used by onboarding), two dead exports of the
same value, a private `THREAT_NEAR_BREAK_STRAIN = 0.75` whose comment says "mirrors
REEL_PUMP_RISK_HIGH (telemetry)", and the telemetry's own `REEL_PUMP_RISK_HIGH = 0.75`. Four
declarations of one tuning decision; the comments are the only link.

**Proof:** the four literals and the two "mirrors" comments are at the cited lines; onboarding
imports the exported one (`src/systems/onboarding.js:41,5411`).

**Scale:** two live private copies + two dead exports; a tuning change today moves some reads and
not others (the HUD would say "high risk" while the threat observer stays silent).

**Convergence:** keep `STRAIN_GLOW_DANGER_THRESHOLD` as the one exported value; import it in
`masslineThreats` and `masslineTelemetry`; delete the two dead exports and both private copies.

**Risk:** low. **Guard:** a test that raises the constant and asserts all three consumers move
together; a grep ratchet on `0.75` in named strain constants.

### F11 — Three unconditional per-tick ordnance passes for weapons most fights do not carry
**[Class 1]** `src/systems/weapons.js:888-890` (calls), `:2846-2893` (`_tickMortarShots`, full
projectile-lane scan for `p.data.mortar`), `:3124-3169` (`_tickReturnArc`, full projectile-lane
scan for `p.data.returnArc`), `:2981-3071` (`_tickDebrisOrbit`, full ship-lane scan and a
fittings/weapons scan per ship for `wpn_debris_orbit_s`).

**What:** every normal weapons tick walks the whole projectile lane twice to find rounds only the
Singularity Mortar and the Glaive create, and walks every ship's fittings/mounts to find the
Debris Orbit gun. The entity index already has a `projectiles` lane; none of the three passes has
a "live count" gate.

**Proof:** the calls are unconditional in `update` (lines 888–890); the inner loops skip on
`p.data.mortar` / `p.data.returnArc` (`:2852`, `:3129`) and on the def id (`:2991`); the two
weapons exist only as rare rows (`src/data/weapons.js:499,510`) and one Swarm draft pick each
(`src/data/swarmDraft.js:224-229`).

**Scale:** a busy fight's projectile lane is 50–300 rows, so two extra 3k–18k row checks/s, plus
`O(ships × mounts)` for the orbit gun; all cheap per check, all avoidable. No allocation beyond a
per-bomb `[]` at `:1148`.

**Convergence:** weapons owns spawning these rounds, so maintain a small live count/set at
spawn/retire (the same single-writer pattern as `_beamFiring`); skip each pass at zero. For
debris orbit, latch "any ship in the lane fits it" on the `weaponShips` lane version (the pattern
the file already uses for the NPC idle latch).

**Risk:** low. **Guard:** weapons tests + `check:sim` exact (no behaviour change).

### F12 — `dockingCorridor` reads the entity-index version without the marker/ready contract (extends W4)
**[Class 4]** `src/systems/dockingCorridor.js:126-129`.

**What:** the quiet latch keys on `state.entityIndex.version` when it is finite, with no
`__spacefaceEntityIndexV1` and no `ready` check, then reads
`dockStations`/`stations` (`:150`). W4 counted 233 inline sentinel checks and nine version
helpers; this is an extra reader that skips the contract entirely, so a present-but-not-ready
index can latch on a version that says nothing about the lanes it uses.

**Proof:** lines 127–129 versus `weapons.js:438-443` / `fields.js:178-183` (marker + version) and
`livingWorldViews.js:43`; the fallback `-1` only covers a missing/non-finite version, not a
non-ready index.

**Scale:** one check per tick; the failure mode is a latch that never wakes after a lane
rebuild — a docking assist that silently stops.

**Convergence:** use W4's `entityIndexRead.js` `entityIndexVersion(state)`; if the leaf does not
exist yet, use `entityIndexLaneVersion(state, ['dockStations','stations'])` from
`livingWorldViews` and the marker check inline, then migrate with the rest in W4.

**Risk:** low. **Guard:** W4's unit test plus the docking-corridor far-quiet test.

### F13 — Pass-through instrumentation methods on the impact hot path
**[Class 6 / 4]** `src/systems/collisionConsequences.js:259-268`.

**What:** `_contactProvenance` and `_potentialWhipContact` exist only because the F1 crowd-cost
stress fixture wraps those `this.` methods to sub-attribute `_onImpact` phases (the comment says
so). They are one-line delegations, so every admitted impact pays two extra calls for a test
fixture, and production code carries a test seam by name.

**Proof:** the comment at `:259-261`; both bodies only call the imported module function.

**Convergence:** have the fixture wrap the module exports it already imports
(`contactImpulseProvenance`, `isPotentialMasslineWhipContact`), or use a test-only module hook;
call the imports directly here and delete the methods.

**Risk:** low. **Guard:** the crowd-cost fixture updated; `check:sim` exact.

### F14 — `tetherGameplay` is a 4,900-line context sink; the acquisition block is a clean, movable seam
**[Class 5]** `src/systems/tetherGameplay.js` (4,900 lines); acquisition block
`:1252-1430` + `:3184-3845` (~800 lines): `_refreshAcquisitionPreview`,
`buildAcquisitionSnapshot`, `buildAcquisitionReceipt`, `rankNearestInReach`, `swarmCursorCandidates`,
`collectAcquisitionObstacles`, validation/receipt helpers.

**What:** the file owns the tether FSM, twin bridle, transverse snare hand-off, drill approach,
snag latch, ride read, release grading and acquisition scoring. The acquisition block is a
self-contained scoring/reading subsystem that only needs `(player, def, state, host scratch)` and
already has a sibling owner (`src/combat/masslineTargetScoring.js`). Every change to the latch
tab, the HUD marker or the scoring runs through this one file, serializing jobs.

**Proof:** the block's only inputs are the cited parameters and `host._*Scratch`; the system
methods around it are the latch/execute side. It is the largest file in this lane and well past
the audit's 1,500-line threshold, but W12's named list started at 7k lines, so it was never
measured as a sink.

**Convergence:** move the acquisition block verbatim to `src/combat/masslineAcquisition.js`; keep
`tetherGameplay` as the caller that owns `_active`, the press edge and the attachment create. One
move, no behaviour change; then F3's cache/rerank work has a small file to land in.

**Risk:** medium (large mechanical move); do it as its own job with the existing acquisition
tests. **Guard:** `tether-latch-eligibility`, `tether-acquisition` and the focused massline tests
before/after.

## 3. Convergence shortlist (this lane)

1. **One combat-kernel door** — `peekCombatKernel(ctx)` in `src/combat/kernel.js`; 8 local
   lookups and 5 `_routeDamage` copies deleted (F4). Highest structural payoff; do first.
2. **One impact-contract predicate** — `isConsequenceImpact(payload)` / one version constant;
   five readers migrated; legacy tumble fallback deleted (F5).
3. **One strain-danger constant** — import `STRAIN_GLOW_DANGER_THRESHOLD` in the threat and
   telemetry owners; delete the three dead/private copies (F10, F9).
4. **Delete the retired over-class set** — constants, two private fields, neutral bag writes,
   render/UI branch; then make `normalizeLineProgression` an allowlist (F6, F7). No migration
   needed.
5. **Kill the duplicate tick scans** — incoming lock flag (F2), plating scratch Set (F1), special
   ordnance counts (F11). Three small mechanical changes, one commit each.

Runner-up: split acquisition out of `tetherGameplay` (F14) so F3's cache work lands in a 800-line
module rather than the 4,900-line one.

## 4. Suspicions (unproven; do not spend a job on these without a read)

- `fields.update` runs `syncRookReceivingBrake` and `syncKesslerDeckDamping` before the idle
  latch (`fields.js:1018-1023`). I did not read those callees; if either walks attachments or the
  entity list every tick, it belongs beside F1.
- `weapons._attackSpecFor` (`weapons.js:2244-2281`) builds a template key with
  `collectAttackModifiers` and `stacks.map(...).join()` per firing mount per shot. Per shot, not
  per tick; unmeasured, and the compile is cached.
- `masslineThreats.update` (`masslineThreats.js:140-152`) uses `indexedShipLikeOrEntitiesScan`
  every tick while a swing is genuinely moving (S1 family, bounded by the tangential-speed gate).
  I did not measure it; the spatial-hash branch for collisions is already used.
- `mothlight._eligible()` (`mothlight.js:251-257`) and `scissorwake.update` (`scissorwake.js:102-115`)
  walk `entityList` every tick until their encounter is introduced; after that they early-out.
  Pre-introduction only, probably fine.
- `impulseCharges._tickCharges` (`impulseCharges.js:282`) was not line-read; if it walks the
  charge lane every tick in ordinary flight it is the same shape as F11.
- `combat._updateChargeCells` (`combat.js:779-803`) walks the charge-cell lane every tick while
  the player's capacitor is below max — most of a fight. `chargeCellBodies` may be an index lane;
  unverified.
- `hullBurst.update` calls `fittedHullBurst` twice per tick (`hullBurst.js:276,278`); it reads
  `derived.hullBurstKind` only, so cheap — listed only so a later reader does not re-report it.

## 5. Clean bills (read and found sound)

- **Determinism:** no `Math.random`, `Date.now` or `performance.now` in these files' sim paths;
  cloak uses `drawSeeded`/`simTime`, bombs/mines/fields use `state.rng`/`state.simTime`,
  `masslineControlLaw` is pure. This matches the two earlier determinism sweeps.
- **Quiet latches:** `weapons`, `fields`, `bombs`, `combat`, `countermeasures`, `aiEncounter`,
  `tumbleStates`, `dockingCorridor`, `combatOutcome`, `mothlight` and `kilnback` all have correct
  membership/version/profile predicates with explicit wake events and a 0.5 s rescan. The new
  findings touch the work *inside* those latches, not their correctness.
- **Event contracts:** every emitted event in scope has a listener except `cloak:ambush` (F9);
  `massline:threat`, `well:grind`, the bomb/mine/plow receipts and `line:*` all have real
  consumers (render/audio/UI/presentation).
- **Save shape:** `impulseCharges.serialize` (charges + primed chain) is boundary-only and
  remaps ids; `fieldDepletion.serialize` uses an allowlisted record normalizer; `bombs`
  prep/quote fingerprints are dock-side only. The only save-shape waste found is F7.
- **`latchNine`** uses the tag lane instead of a list walk and keeps the presence read bounded;
  **`masslineInputGrammar`** is a pure fixed-tick grammar with no per-tick allocation (one pooled
  command record); **`plow`** uses the physical query + scratch and only touches captured ids;
  **`radiatorFins`** and **`attachmentWorlds`** are pure data/geometry with one contract each.
- **`capitalBossRecord`** is a clean single boss-record authority (`stampBoss`/`bossOf`/
  `buildCapitalBossRecord`) — the queued boss jobs extend it, no competing record found here.

## 6. Already queued (cite only; do not re-open)

- `gameplay.combat-fire-path`, `gameplay.combat-hit-resolution`, `gameplay.combat-weapon-table`,
  `gameplay.combat-fields`, `gameplay.combat-ordnance`, `gameplay.combat-powers-rows` — the
  file splits/one-fire-path work for `weapons.js`, `fields.js`, `bombs.js`, `powerVerbs.js`.
- `engine.legacy47a-reads` — the legacy-profile flag reads in `weapons.js`, `bombs.js`,
  `hullBurst.js`, `data/fields.js` (built-but-off #22). This is the correct owner for any
  default-off gate left in these files.
- `built-but-off` #30 (momentum-inherited shots) names `weapons.js:2366-2372/3359` and
  `aiFireIntent.js:709`; delete with that job, not here.
- W6/W7/W13 (dead exports, ForBench setters, zero-consumer receipts): the new instances in F9
  (and the `getKilnback…`/`getMothlight…` getters named by W7) ride those jobs; no new process.
- `engine.clock-codemod-sim-b` covers the literal `1/60` fallbacks in `weapons.js`, `fields.js`,
  `bombs.js`, `massSeed.js`, `mines.js`, `plow.js`, `tetherGameplay.js`, `tumbleStates.js`,
  `flightV3.js` (its file list also names `masslineImpactDamage`, `masslineTelemetry`,
  `masslineThrow`).
- `gameplay.rope-tension`, `gameplay.rope-controller-fsm`, `F8-ROPE-TEST` cover the tether
  controller/tension work; F3/F14 are complementary (snapshot cache and file seam), not duplicates.
- `ui-screens.shell-readers-sim` moves the `uiGate` readers in `fields.js`/`bombs.js`; do not
  touch those read sites for waste reasons.
