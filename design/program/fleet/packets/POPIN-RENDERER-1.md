# POPIN-RENDERER-1 — the renderer half of zero pop-in

Seat: the next single writer of src/render/renderer.js (after ONE-WORLD-CLOCK lands). Live check required.

The plan/residency half landed (578d9b47c2 instanced pools no longer blink, 2d821a6b21 + 8639f628ae
reserve plan stocks a full reinforcement group per unlocked kind and has `oneFamilyRootBudget` (off),
60d9013158 probe names every late ship / held pool / detach wait). Round 6 still shows late ships
(evidence run: late 28, standIns 11) because the BUILDER and its budgets in renderer.js stop short.
Line numbers drift; find by symbol.

1. **Again rebuilds the reserve.** The launch cook's `if (!recook)` (~17628) skips the reserve build
   while `foundryReserveIsCurrent` (partsLibrary.js) has already cleared it for the new run identity,
   so after Again every ship streams in late. Build it on recook too.
2. **Every arena, not just Foundry.** The launch reserve gate `run?.arenaId === FOUNDRY_ARENA_ID`
   (~17634) builds only in helios_core. Drop the arena test.
3. **Fill order.** `_prepareFlightStockReserve`: fill each row to `scheduled` depth first, then to
   `warmCount`. Only then pass `oneFamilyRootBudget: 64` at both `planFoundryVisualReserve` calls.
4. **Between-wave refill.** `_warmFoundryNextWave`: the 10 s deadline and phase list stop when the
   wave goes active (wave_intro lasted 0.85 s). Keep building through `active` in small slices, and
   refill a kind to `row.batchDepth` after a batch claims it. The worker already advertises the next
   kind (`readNextSwarmReinforcementStock`); the main renderer ignores it.
5. **Census identity.** `updateStreamingCensus`: key `shipTrack` by id + `occupantGeneration`
   (ids are recycled), or "zero late" is not trustworthy.
6. **Instanced pools pre-sized** to run maximum behind the veil (capacity growth still holds:
   `instanced` 1,233 in the evidence run).

Also open: the def:null late bucket (5 bodies every 40 s from 20 s — matches the freight string;
census records only `ship`), detach triggers (instrumented, not fixed), champions have no stock
recipe (`representativeCombatRecipeForEntity` excludes swarmChampion; needs recipes in
representativeCombatActors.js), duplicates to delete (`src/render/worker/pictureFoundryStock.js`
— worker picture is off, five tests already red; fold `_warmSwarmDeferredRoster` into the reserve;
keep `_admitSurvivalRosterPrewarm` for onboarding only).

Check: `node scripts/fleet/game-lock.mjs run -- node scripts/probe-owner-baseline.mjs --capture=swarm --start-round=6 --max-min=4 --out=.devshots/director/polish/popin-after-N`;
bodies line late 0, standIns 0; open frames and look; also one Again cycle.
