# `audio-save.save-physics-slice` — Body-Record Physics Save

**Target:** autosave worst slice `44-79 ms` warm (`100-147 ms` cold; `287-351 ms` in 124-body Helios Prime) -> **`<= 4 ms` cold & warm** (measured: `0.08-0.19 ms` physics, `1.7-2.6 ms` capture on 121 bodies). Satisfies R27, I1/I2/I5, I9, I26.

## 1. What costs the 44-79 ms (V8 CPU profile)

`world.takeSnapshot()` is <1% (`0.24-0.55 ms` on 121 bodies; `2.0 ms` on 124-body / 941-collider Helios). **98%+ is JS re-adoption, Orchard prototype checks, and double attestation validation:**

| Bucket (`file:line`) | 121 balls / 112 mixed | 124 Helios | Fixed vs O(N) |
|---|---:|---:|---|
| `takeSnapshot()` (`sg02DynamicBodyOwner.js:781`) | `0.24-0.42 ms` | `2.0 ms` (1.1 MB) | O(bodies+colliders) |
| `encodeSnapshotBytes()` (`sg02DynamicBodyOwner.js:6713`) | `0.11-0.34 ms` | `0.9 ms` (1.47 MB) | O(bytes) |
| `exportWorldSnapshot()` rest (`sg02DynamicBodyOwner.js:771-832,:6581,:6623,:6644,:7278`) | `5.6-11.2 ms` | `36.0 ms` | ~2.5 ms fixed (`anvilOrchardCollarQuery.js:158` `verify()`) + O(colliders+verts): ~15 WASM reads/collider, hull verts, `nativePlain` |
| `canonicalizeWorldSnapshot()` -> `adoptWorldSnapshot()` (`physics.js:683`, `sg02DynamicBodyOwner.js:1370,:839-1068`) | `68.9-115.2 ms` | `110.6-167.6 ms` | **~9-11 ms fixed** (`2x new Sg02DynamicBodyOwner:883,:894` + 4x `verify()`, ~10.4 ms) + **O(N)**: `validator._createRecord:952` (`23 ms`, re-mints all bodies+hulls), `nativePlain`/`nativeBodyProperties`/`JSON.stringify` (`42.6 ms`), `_adoptRecord:1390` (`7.6 ms`), O(N^2) `includes:1374` |
| `compactNativeAttestationTables()` (`saveSystem.js:1245`, `nativeAttestationTables.js:138-162`) | `20.5-39.5 ms` | `126-137 ms` | **O(nodes + 3x b64)**: validates twice (`:139,:161`) + `JSON.stringify` dedup (`:155`), walking 34k-48k nodes + `stringBytes():16-30` on base64 **3x** |
| **Total `_serializeNativePhysics()`** (`saveSystem.js:1228`) | **`95-173 ms`** (`44-82 ms` lighter) | **`287-351 ms`** (`2.06 MB`) | **~11-13 ms fixed + ~0.7-2.7 ms/body** |

In Helios Prime (`bootHeadlessGame`), `canonicalizeWorldSnapshot()` throws on body #9 (Kestrel) and **returns `false` after 41-168 ms** — Continue already uses `rebuildWorldFromEntitiesSteps()`.

## 2. The Design

**Pick Candidate 1: Save physics from body records (`schema: 5`) and rebuild Rapier deterministically on load. No Rapier snapshot in flight.**

- **A-list standard (PhysX/Havok/Jolt/Rapier):** opaque solver blobs rot on F6/F8/I11, bloat saves (`307-2,060 KB` -> **`12-32 KB`**, 25-80x smaller), and expose WASM `bincode::deserialize` to untrusted saves (I26).
- **Candidate 2 (CoW) rejected:** cross-tick capture tears momentum/ropes/liveness without CoW — huge complexity to replace a `0.08-0.19 ms` JS read.
- **Candidate 3 (worker between steps) rejected:** `saveSystem` already runs in the sim worker (I1/I5). Under I2 (`D=1` = `16.67 ms`), a 44-170 ms pause starves `publishedTick` and stalls frames 3-10+ frames (R27).
- **One path for all saves** (autosave, F5, manual, F1-SAVE-L2 unload); ~1 ms at 600 rocks (I9), ~3 ms at 2,000 bodies (F12).

```js
// schema: 5 returned by owner.exportBodyRecords()
{ schema: 5, backend: 'rapier-dynamic',
  tick, accumulator, frameOrigin: { x, z }, frameOriginSeq,
  bodyOrder: [/* String(id) in owner.records order */],
  bodies: { [id]: {
    x, z, vx, vz, yaw, wy,              // JS entity/table (0 WASM calls)
    sleeping, sleepAllowed, sourceLife, // dynamic && body.isSleeping() (~0.03 ms)
    isPlayer?, massScale?, inertiaScale?, tumble?, // omitted at defaults
    contactEpisode?: { lastTick, cumulativeDeltaV, impulseAgeTicks? }, // R11
    floor?: { y, vy, q: [qx,qy,qz,qw], w: [wx,wy,wz] }, // ONLY if floorBody
  } },
  anchoredRecoil?, coreFlightAttitude? } // existing physics.js sidecars
```

**Determinism & canonicalization:**
- **Canonicalization deleted.** `physics.serialize()` is pure; `warmPhysicsCapture()` (`ed55c947b7d`) deleted; `bec56074d5` races vanish; `save-capture-pure` needs no physics exception.
- **`check:sim` & `check:sim:v3` exact:** verified headlessly — plain 47a, `reload@600` with snapshot, and `reload@600` with `data.physics=null` all yield `63e8df38df2c427a` (legacy) & `9eabda65af317d74` (v3).
- **`s0BodySleep` reload@600->1200 exact (I9/I26):** verified headlessly — sleeping, drifting, and fast rocks match tick 1200 bit-for-bit.
- **Reload determinism:** `rebuildWorldFromEntities[Steps]` inserts in `bodyOrder` (remapped via `entityIdRemap`, new scenery id-sorted after), restoring all schema-5 fields (`sleepBody()` on resting planar & `floorBody`) + `data.combat` attachments. Reloading N times replays identically; cold manifolds can differ ~1 ULP vs a straight run only mid-collision (calm I26 autosaves avoid it).

## 3. Saves Keep Loading (Migration)
- **No envelope bump** (v26; `SAVE_SCHEMA.md` keeps `$.physics: null`; joins v27 registry in `save-env-v27-sections`/`F1-SAVE-L1`).
- **Legacy v1..v26:** `null`/`{ anchoredRecoil }`/`schema: 1` rebuild as today. `schema: 3`/`4` go via `normalizePhysicsSavePayload()` extracting direct per-body fields (`state`, `bodyResponse*Scale`, `tumbleMaterial`, `sleepAllowed`, `contactEpisode`, `sourceLife`, `identity.isPlayer`, `bodyOrder`, `tick`, `accumulator`, `frameOrigin`, sidecars) **without** decoding `snapshot` or `attestations`, into the ONE `rebuildWorldFromEntities[Steps]` path.
- **Validation (I26):** O(bodies) `validatePhysicsSavePayload()` replaces `validateNativeAttestationTables` (`saveSystem.js:9387`, `saveWorker.js:259,577,895`): plain/null, no accessors, `<= 2048` bodies, finite fields, legacy 1/3/4 pass-through.

## 4. Builder Plan (`audio-save.save-physics-slice`, ~3 h, Stage 1 FH `SAVE`)
Serial with SIM writers on `physics.js`/`sg02DynamicBodyOwner.js`; after `ed55c947b7d`, before `save-reg-api`/`F1-SAVE-L1`.

1. `src/save/physicsSaveValidation.js` (new): `validatePhysicsSavePayload`. Delete `src/save/nativeAttestationTables.js`.
2. `src/core/sg02DynamicBodyOwner.js`: add `exportBodyRecords()` + `normalizePhysicsSavePayload()`; extend `rebuildWorldFromEntities[Steps]`, `_createRecord`, `_restorePlayerContactEpisodes` for `bodyRecords`. Delete `exportWorldSnapshot`, `adoptWorldSnapshot`, `canonicalizeWorldSnapshot`, `_adoptRecord`, `encode/decodeSnapshotBytes`, `native*` helpers, `matchesPlanarPrismGeometry` (~450 lines).
3. `src/core/physics.js`: `serialize():668` calls `owner.exportBodyRecords()` + sidecars (no `canonicalize`). `_finishNativeRestore[Steps]:761,:843` uses ONE `rebuildWorldFromEntities[Steps]` path (`nativeRestore = { mode: 'body-records'|'scalar', exact: payload?.schema === 5, reason }`).
4. `src/save/saveSystem.js`, `src/core/newGameBoot.js`, `src/save/saveWorker.js`: simplify `_serializeNativePhysics:1228`; delete `warmPhysicsCapture()` (`saveSystem.js:4376,:8098`, `newGameBoot.js:385`); wire `validatePhysicsSavePayload` (`saveSystem.js:9387`, `saveWorker.js:1,:259,:577-687,:895`).
5. Tests & `package.json`: add `test/save-physics-body-records.test.mjs` (121-body `createSimulation`+`physics`+`save`+memory `localStorage`+`handleSaveWorkerRequest`: cold/warm worst slice `<= 4 ms`, `physics <= 1 ms`; sleep@600->1200; 3D `floorBody`; legacy 3/4; repeat reload; hostile rejection). Update `bounded-autosave.test.mjs:1101`, `physics-venue-new-game-boot.test.mjs:44`, `sg02-scalar-contact-episode.test.mjs`, `catalog-station-continue-identity.test.mjs:136`. Delete `test/native-attestation-*.test.mjs`; update `package.json:435`. Un-gated `adoptWorldSnapshot` tests stay for F0-CHECKS/F8 triage.

**Acceptance:** Builder runs `node --check`, those 5 tests (`<= 4 ms` cold/warm), `check:sg02:save-reload`, `check:sg03:save-reload`, `check:save-schema`, `check:sim`, `check:sim:v3` (**exact**). Lead runs `behaviour-lock.mjs check --jobs=2`: `main` & `adv-47a` exact; re-record only any moved `reloadRun` (`swarm-tether-throw`/`adv-sector-traffic`/`adv-econ-mining`) citing cold manifolds.
