# BUILD BRIEF: render-frame.asset-index-build — Build-time asset index JSON

Lane ASSETS | stage 2 | first hour | P1 | ~5–6 h (plan: 4 h) | movesSim: no | dependsOn: `F3-MANIFEST` (`c7e926eb423`) | Invariants: I1, I18, R27

## 1. What the player gets

Faster, lighter boots with identical visuals. Launch stops parsing 4,265 L of generated JS, spawning a SHA-256 worker, hashing ~125 MB of first-party GLBs/KTX2s, and re-hashing `render-package.json` on main (~0.35 s/45 s). First-party assets verify at build only; runtime reads one JSON index (~313 KB raw / 64 KB gzip) in O(1) (~0.4 µs), with 1 fewer worker and 0 runtime SHA-256.

## 2. Today on HEAD (`25cdec898fd`, `git grep -n`)

- **F3-MANIFEST landed** (`1339233aa72`..`c7e926eb423`): `src/core/manifestRegistry.js` + `src/render/contentManifest.js` (`levelStackFor`, `files`) live; `sectorCastManifest.js` deleted; `sectorArchetypeBank.js` reads `levelStackFor`. `pilots.json`: 423 pilots (`iron-maw:10609`); `flight-static-v3.json`: 9 keys.
- **Delete:** `src/render/renderPackageManifest.js` (4,265 L / 224.9 KB; `RENDER_PACKAGE_PILOTS`, `renderPackagePilotForSourceUrl`, `renderPackagePilotForAssetId`), `src/render/renderPackageDigest.js` (197 L / 8.1 KB; `WorkerImpl:69`, `runtimeWorkerUrl('digest'):25`), `src/render/renderPackageDigestWorker.js` (26 L / 1.3 KB; classic).
- **Worker/preload/hashing:** `src/render/runtimeWorkers.js:6-7` (`id:'digest'`, sole classic of 4); `index.html:173,1296,1298`; `test/src-reachability.baseline.json:24`; `test/fixtures/source-slice-eval-allowlist.json:28`. `renderPackageLoader.js`: `:19`, `:88-89,210-275` (`verifiedMetadataCache`/`verifyMetadataTrustAnchors`), `:1451-1485` (`fetchVerifiedRenderBytes`), `:1540-1555` (`fetchVerifiedRenderResource`, `rememberVerifiedImageSourceKey:1553`), `:1858-1869` (`sha256Hex*`).
- **Every `src/` ref (9 + worker):** `src/data/wholeShipVisualIdentity.js:3,138` (sim: `aftermathWrecks.js:42`, `alienEcology.js:91`), `src/data/wreckHulkCollision.js:7,30` (`sourceSha256`; sim: `aftermathWrecks.js:39`), `src/render/{assetLoader.js:24-27,727,748,1402,1542,1576; partsLibrary.js:134,2615; renderer.js:6,10401; sectorArchetypeBank.js:19,23-83; renderPackageLoader.js:19,1859; runtimeWorkers.js:6-7; glbPrepass.js:10}`.
- **Every `scripts/` ref (19: 16 grep + 3 coupled):** `build-render-package-pilots.mjs:120,298-314,882-896`, `check-release-manifest-pins.mjs:27,56`, `lib/releasePackaging.mjs:10,670,760`, `check-bundle.mjs:29,121-126`, `check-render-package-instance-plan.mjs:28,78`, `check-asset-reachability.mjs:27,177`, `check-kestrel-wholeship-runtime.mjs:185`, `lib/mobileWorkerContract.mjs:10,257,336,379,398`, `asset-stocktake.mjs:30,231,492-599,990,1042`, `audit-asset-cost.mjs:600-608`, `audit-degenerate-textures.mjs:10,38`, `combat-feel/bench.js:10`, `fleet/asset-review.mjs:4,248,365`, `fleet/identity-resolve.mjs:16,506,676`, `lib/assetPhysicsInventory.mjs:14-15,25,294,519`, `probe-authored-assets-live.mjs:99`, `report-asset-physics.mjs:29`, `report-web-bundle-reachability.mjs:185`, `vfx-gameplay-demo.html:41`. (`refresh-render-package-pilots.mjs` edits only `pilots.json`.)
- **Every `test/` ref:** 50 grep hits + 5 loader/input tests (§7).

## 3. Design call (settled — do not reopen)

1. **Build-time JSON (`src/render/assetIndex.json`) + `scripts/build-asset-index.mjs`:**
   1-line/asset deterministic JSON, sorted keys/fields, LF (428 L, 312.6 KB raw / 64.3 KB gzip). `--check` verifies byte-for-byte freshness (<0.5 s) from `pilots.json`, `flight-static-v3.json`, and 423 `render-package.json`s (no GLB recompile); `build-render-package-pilots.mjs:298-314` delegates to it.
   Schema `{"schema":"spaceface.assetIndex.v1","assets":{"<key>":{assetId,bounds,bytes,flightStaticV3?,hash,metadataUrl,releaseGlb,runtimeAssetId,runtimeHash?,slot,sockets,sourceSha256,sourceUrl,tris}}}`: `releaseGlb`=`${outputDir}/${render.uri}`, `bytes`=`render.bytes`, `hash`=`contentHash`, `sourceSha256`=`releaseSha256`, `tris`=sum `Math.floor((g.indexed?g.indexCount:g.vertexCount)/3)` over `geometry` (`materialPipelineKey!=='non-render'`), `bounds`=`[minX..maxZ]` from `runtime.bounds` (4 dp, 0 missing), `sockets`=sorted `anchors` `nodeName`s (`kind==='socket'`), `flightStaticV3:true`+`runtimeHash` on the 9 `flight-static-v3.json` keys only.
2. **Three-free leaf `src/render/assetIndex.js`, re-exported by `renderPackageLoader.js`:**
   Sim-reachable `src/data/{wholeShipVisualIdentity,wreckHulkCollision}.js` cannot import Three-bearing `renderPackageLoader.js:15`. Put the ~55-line pure reader in `src/render/assetIndex.js` (`import ASSET_INDEX from './assetIndex.json' with { type: 'json' }`, like `anvilOrchardBody.js:2`; 0 Three/DOM/Node) exporting `ASSET_INDEX`, `assetIndexEntries()`, `lookupAsset(ref)`. Re-export all three from `renderPackageLoader.js` (render imports `renderPackageLoader.js`; `src/data/*` & scripts import `assetIndex.js`).
3. **Manifest row `files` → index resolution (one file table, not a third catalogue):**
   All 114 unique `files` refs from `contentManifest.js` (`levelStackFor`, Swarm + `SECTORS`) resolve with 0 misses: 67 rel-paths (`wholeships/kestrel.glb`), 2 exact `runtimeAssetId`s (`place_dead_hulk`), 38 unprefixed `SF_*` (`place_gate_jump_ring`), 7 basenames (`place_asteroid_rock_a`). Runtime also passes `sourceUrl` (`?`/`#`), `assetId`, or `key`.
   `lookupAsset(ref)` uses O(1) prebuilt Maps (frozen rows carry `.key`): `(1)` `byAssetId` → `(2)` `clean=ref.trim().replaceAll('\\','/').split(/[?#]/,1)[0].replace(/^\.\//,'').toLowerCase()` → `(3)` `bySourceUrl` → `byRelPath` (strip `assets/ships/release/parts/`) → `(4)` **if `clean.endsWith('.glb')` return `null`** → `(5)` `byKey` → `byRuntimeId` (prefer non-`-lod\d+` over 35 duplicate LOD ids) → `byRuntimeId('sf_'+clean)` → `byBaseName` → `byKey(clean.replaceAll('_','-'))` → `null`.
   `sectorArchetypeBank.js` deletes `getPilotLookup()` (`:23-52`): `row.files[i]` → `resolveSectorCastItemLoadSpec` → `lookupAsset` → `{url:entry.sourceUrl, slot:entry.slot}` → `assetLoader.loadAuthoredPart` → `lookupAsset` → `renderPackageLoader.load(entry.metadataUrl,{expectedContentHash:entry.hash})` → fetches `entry.releaseGlb`.
4. **No runtime hashing of first-party files:**
   Delete `renderPackageDigest{,Worker}.js` & `runtimeWorkers.js:6-7` (I1). In `renderPackageLoader.js`, drop digester, `sha256Hex*`, `verifiedMetadataCache`, `verifyMetadataTrustAnchors`, `computeRenderPackage*Hash`/`stableJsonValue`. `loadResolved` checks `assertValidRenderPackage(metadata)` + `contentHash===expectedHash`/`runtimeHash===expectedRuntime` (keep `'reload'` retry `:141-145`). `fetchVerifiedRenderBytes`/`fetchVerifiedRenderResource` keep D188 streaming + 90 s stall + `force-cache` → one `'reload'` on `bytes.byteLength!==expectedBytes` (0 SHA-256), plus `rememberVerifiedImageSourceKey(bytes, resource.sha256, resource.mimeType)`. `check-release-manifest-pins.mjs` reads `assetIndex.json`, calls `buildAssetIndex({check:true})`, and checks all fields, `contentHash`, `sourceGlb`+`render.glb` SHA-256, and undeclared release GLBs.

## 4. Files owned / NOT to touch

- **Create:** `src/render/assetIndex.{json,js}`, `scripts/build-asset-index.mjs`, `test/asset-index.test.mjs`.
- **Delete:** `src/render/renderPackageManifest.js`, `src/render/renderPackageDigest{,Worker}.js`, `test/render-package-digest.test.mjs`.
- **Edit:** §2 `src/` (9), `index.html`, §2 `scripts/` (19), `scripts/check-worker-allowlist.mjs` (if present), `test/src-reachability.baseline.json:24`, `test/fixtures/source-slice-eval-allowlist.json:28`, §7 tests.
- **NOT to touch:** `assets/ships/render-packages/{pilots.json,inputs/*.json}`, `assets/ships/release/render-packages/**`, `src/contracts/renderPackage.js`, `src/render/{contentManifest,imageSourceDedupe}.js`, `src/core/manifestRegistry.js`, `electron/*`, `package.json`, `src/{core,systems,sim,ai,combat}/`.

## 5. Steps (each lands working)

1. Add `scripts/build-asset-index.mjs`; wire `build-render-package-pilots.mjs` to emit/check `assetIndex.json` (`pilots.json` untouched). Emit `assetIndex.json`, add `assetIndex.js`, re-export from `renderPackageLoader.js`, add/run `test/asset-index.test.mjs`.
2. Move §2 `src/` (drop `getPilotLookup`) & §2 `scripts/` onto `assetIndex`; delete `renderPackageManifest.js`; verify `check:sim` exact.
3. Strip runtime SHA-256/digester from `renderPackageLoader.js`; drop `digest` from `runtimeWorkers.js:6-7`, `mobileWorkerContract.mjs`, `index.html:173`, `src-reachability.baseline.json:24`, `source-slice-eval-allowlist.json:28`, `check-worker-allowlist.mjs` (if present); delete `renderPackageDigest{,Worker}.js` & `render-package-digest.test.mjs`; update `check-kestrel-wholeship-runtime.mjs:185`; run `sync-modulepreload.mjs`.
4. Update §7 tests; run §8 checks.

## 6. Traps

- **Never edit `pilots.json:4` (`runtimeManifest`):** `renderPackageInputs.mjs:19-24` hashes top-level `pilots.json` into 422 `inputs/*.json`, and `iron-maw` hashes raw `pilots.json` — editing invalidates `contentHash` on all 423 packages. Resolve output to `src/render/assetIndex.json` in `build-render-package-pilots.mjs` (honor `.json` fixtures).
- **Sim purity & `sourceSha256`:** `src/data/*` MUST import `assetIndex.js`, not `renderPackageLoader.js`. Dropping `sourceSha256` disables 15 wreck colliders (`wreckHulkCollision.js:47`) and moves `check:sim`.
- **Electron/web packaging:** esbuild inlines `with { type: 'json' }` into `build/web/` (ASAR packs `"build/web/**"`, no `RELEASE_COPY_MAPPINGS` copy/fetch). Dev server serves `.json` as `application/json` (`gameServer.cjs:40`), non-immutable (`staticCachePolicy.cjs:39`).
- **Preloads, allowlists, workers (I1):** `sync-modulepreload.mjs:35` skips `.json`, adds `assetIndex.js`; delete `index.html:173` manually. Drop stale rows at `src-reachability.baseline.json:24` & `source-slice-eval-allowlist.json:28`. Set `mobileWorkerContract.mjs` `CONTRACT_IDS=['prepass']`; drop `renderPackageDigest.js` from `check-worker-allowlist.mjs` if present.
- **Line endings:** CRLF: `renderer.js` (41,174), `check-release-manifest-pins.mjs` (141). Mixed: `wholeShipVisualIdentity.js` (4/593), `wreckHulkCollision.js` (6/120). Others LF. Edit in place; check `git diff --stat`.

## 7. Tests: add, delete, rewrite

- **Add `test/asset-index.test.mjs`:** schema/423 sorted keys/fields, `buildAssetIndex({check:true})`, 114 `contentManifest` `files` resolve, 35 dup `runtimeAssetId`s → LOD0, unpackaged `.glb` → `null`, `assetIndex.js` has 0 `three`/`node:`, deleted files absent, `RUNTIME_WORKERS` lacks `digest`.
- **Delete:** `test/render-package-digest.test.mjs` (`source-slice-eval-allowlist.json:28`).
- **Rewrite (10):** `render-package-loader` (`:44,108,199,643,820,1020,1046,1155` claim/bytes+`'reload'`, 0 SHA-256; `:1551,1966,2008,2127` `.hash`), `render-package-consumer-retention:144`, `render-package-slow-network`, `render-package-pilots:52-56,932-1071`, `render-package-inputs`, `render-package-staged-input`, `mobile-runtime-workers:6,123-132`, `mobile-worker-contract`, `mobile-worker-contract-host-timeout:9,14-15`, `intro-signal-remix-bundle:41`.
- **Swaps (43; `renderPackageManifest.js`→`assetIndex.js`; `*` `.expectedContentHash`→`.hash`):** `anvil-orchard-release-assets`, `anvil-work-rematerialization`, `ashline-authored-lod-family`, `asset-loader-source-route-refusal`, `authored-admission-no-visible-fallback`, `cargo-packaged-family-markings`, `crusher-module-flight-instance`, `fleet-player-wholeship-routing`, `lantern-ward-rescue-occlusion`*(`:201`), `last-shift-recorder-visual`*(`:42,147,174`), `live-ship-visual-package-coverage`, `m6-packaging-parity`, `massline-express-liner-runtime`, `occupational-wreck-hulk-fit`, `ore-sorter-flight-instance`, `packaged-scenario-root-scale`*(`:218`), `pq-193-{01-opening-npcs,06-corsair-body,07-arclight-hauler,09-faction-kits}`, `seed-sc-{01-io-cathedral,02-nyx-fence,03-caved-shaft,06-orcus-plinth,08-rhea-slag-hauler,09-haumea-fissure,12-phoebe-shard-sphere,15-proteus-funnel,17-triton-watcher}-4242`, `seed-sc-postcard-landmarks`, `stormshift-receiver-asset`*(`:21`), `variance-adjustment-berth`, `works-{cargo-port,derrick,extractor,fabricator,gas-tap,inclusion,refinery}-wire`; refs (4): `agent-code-packet-selection:62`, `authored-assets-probe-evidence:44`, `faction-hulls:4,128`, `pq019-receiver-facility-material-truth-pipeline:138`.

## 8. Checks (no boots; <=8 files per `safe-test.ps1`)

- `node --check` on new/edited `.js`/`.mjs`; `node scripts/{build-asset-index.mjs --check, check-release-manifest-pins.mjs, sync-modulepreload.mjs --check, check-src-imports.mjs, check-src-reachability.mjs, check-asset-reachability.mjs, check-worker-allowlist.mjs (if present)}`; `npm run check:src-syntax`.
- Watchdog (`pwsh -NoProfile -File .devshots/codex/deep-review/safe-test.ps1 <files>`, <=8/call): 11 new/rewritten + `sector-cast-manifest`, `content-manifest-closed`, `m6-packaging-parity`, `asset-loader-source-route-refusal`, `wreck-full-hulk-collision`, `occupational-wreck-hulk-fit`, remaining §7 swaps.
- `git grep -n "renderPackageManifest\|renderPackageDigest\|renderPackageDigestWorker" -- src scripts test index.html` empty; `npm run -s check:sim` exact `63e8df38df2c427abe3060a79ff06a75c46b4fd2f5d85ce8b89b88a2ced4b31e`. (Lead: `check:bundle` + 1 boot.)

## 9. Done means

- **Lines deleted:** ~4,606 JS (`Manifest` 4,265 + `Digest` 197 + `Worker` 26 + ~90 `Loader` + ~28 `sectorArchetypeBank`) − ~55 `assetIndex.js` (**net ~4,550 JS removed**).
- **Workers:** 1 fewer (`RUNTIME_WORKERS` 4→3; 0 classic; `digest` off I1 allowlist & `mobileWorkerContract.mjs`).
- **Index & lookup:** `src/render/assetIndex.json` ~313 KB raw / ~64 KB gzip (428 L, 423 sorted keys, `--check` green); O(1) lookup (**~0.4 µs/call**); 0 runtime SHA-256; all 114 F3-MANIFEST `files` resolve (0 misses); 0 grep hits; exact `check:sim`.

## LEAD NOTE (2026-12-06 16:40)
- Published from Neon1 (NEON-BRIEF-ASSET-INDEX). Its four decisions (leaf `src/render/assetIndex.js` re-exported by renderPackageLoader.js, `pilots.json:4` untouched, LOD0 preference with a fail-closed .glb guard, worker allowlist left to engine.boot-chunk-split) stand.
- Start: after render-frame.startup-ceilings-delete lands (renderer.js is held). One ASSETS writer at a time: after content.pack-enemy-accessor, or swap order if the RENDER chain needs it first (P1 beats P2: asset-index goes first).
