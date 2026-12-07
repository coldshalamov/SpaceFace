# BUILD BRIEF: engine.three-resolve-hook — tests load the same patched three r184 the game ships

Lane SIM. Stage 2. First hour true. Priority: none on the record (treat as normal). About 2.5 hours. movesSim false. dependsOn nothing. Serves INVARIANTS I15 ("the Node ESM resolve hook that points bare `three` at `vendor/three.module.js` is mandatory", F0-CHECKS). Builder boots nothing. No builder currently running owns any of these four files; `git status` on them is clean at writing.

## QUESTIONS FOR THE LEAD (build proceeds on the stated default; none block)

Q1. The intent says the bare-`three` test files "fail or load a different version". On HEAD most do not fail to load: `node_modules/three` is 0.186.1 (`package.json:896` pins `"three": "0.186.1"`, not 0.184.0 as I15 says), so a bare `import 'three'` in a test quietly loads UNPATCHED r186 from `node_modules/three/build/three.module.js`, while the 35 test files that import `../vendor/three.module.js` by relative path get the patched r184. A test that mixes both holds two copies of THREE (instanceof across them is false) and a test that needs a patch (`spacefaceShadowCastersIn`, the castShadow registry, `spacefaceSelectedProgramDeferred`) cannot see it through the bare name. So "red to green" will be a smaller number than 749; the done-line below makes the builder measure it rather than assume it. Default: build the hook exactly as the intent says. The package.json pin stays the render domain's (F3-SHADERS).

Q2. A hand-typed `node --test test/x.test.mjs` does not get the hook (only NODE_OPTIONS can force it). Default: the job registers the hook in safe-test.ps1, in `scripts/lib/testTier.mjs` (every `npm run test:*` tier) and in `scripts/test-sweep.mjs` (Step F, last). A bare hand-run of the new test fails its in-process check with a message naming the flag.

## What the player gets

Nothing on screen. Every test that touches three now runs the engine build the game runs, so a green test means the real renderer code is green, and a patch-dependent test stops depending on which copy it happened to import. The game itself and `check:sim` do not change.

## What exists today (verified on HEAD)

- The shipped build: `vendor/three.module.js` (21,232 lines; header :6-9 "three.js r184 with local patches") plus `vendor/three.core.js` (`const REVISION = '184'`, :6), addons in `vendor/addons/{libs,loaders,math,objects,postprocessing,shaders,utils}`. The browser maps it in `index.html:107-108`: `"three": "./vendor/three.module.js"`, `"three/addons/": "./vendor/addons/"`. Retail: `scripts/lib/retailBundleAliases.mjs:11-27` aliases bare `three` and `three/addons/loaders/GLTFLoader.js` to vendor and leaves other addons to node_modules.
- Vendor addons present: DRACOLoader, GLTFLoader, HDRLoader, KTX2Loader, ColorSpaces, SimplexNoise, Lensflare, EffectComposer/LUTPass/MaskPass/OutputPass/Pass/RenderPass/SSAOPass/ShaderPass/UnrealBloomPass, five shaders, BufferGeometryUtils/SkeletonUtils/WorkerPool, libs (basis, draco, ktx-parse, meshopt_decoder, zstddec). NOT in vendor: `OBB`, `mikktspace`, `RoomEnvironment`, `GLTFExporter`, `Addons.js`.
- `node_modules/three` exports (`package.json`): `.`, `./addons/*` -> `./examples/jsm/*`, `./examples/jsm/*`, `./src/*`, `./webgpu`, `./tsl`. No hook exists: `git grep` for `resolveThree`, `test-kit`, `three-resolve` finds only plans/design text.
- Test imports of three (counted with Grep on HEAD; `test/*.mjs` is 6,490 files): bare `from 'three'` / `import('three')` in 760 files at the top level (764 including subfolders); `three/addons/...` in 29 files (GLTFLoader 32 uses, meshopt_decoder 20, KTX2Loader 18, post-processing 5+5+5, BufferGeometryUtils, RoomEnvironment, OutputPass, HDRLoader, SkeletonUtils, mikktspace, OBB in scripts); relative `../vendor/three.module.js` in 35 files, 16 of which also import bare `three` (e.g. `test/authored-build-yield-lifetime.test.mjs:5`, `authored-prepared-registry-release.test.mjs:6`, `bloom-unready-draw-guard.test.mjs:5`, `illustrated-surface-shadow.test.mjs`). `three/examples/jsm/...` appears in two tests on purpose as STOCK three: `test/gltf-glb-body-range.test.mjs:8` (`StockGLTFLoader`, compared against the vendored loader; its header says output must be "byte-identical to stock three r184") and `test/inf-station-nightside.test.mjs:5-6`, plus `scripts/inspect-bolus-rib.mjs:7`. The hook therefore must NOT map this form (review fix). Deep forms `three/src/renderers/webgl/{WebGLPrograms,WebGLUniforms,WebGLProperties}.js` appear in 4 tests (`bloom-instancing-readiness`, `bloom-unready-draw-guard`, `ceres-ninth-mouth-shade-regions`, `mobile-camera-witness`); `three/webgpu` only in a bench HTML. Others bare-specifier users inside the graph: `three-mesh-bvh` (4 imports) imports bare `three` itself.
- Existing hook shapes to copy: `scripts/lib/headModeHook.mjs:15` (`register('./headModeHookImpl.mjs', import.meta.url)`) and `tests/fixtures/register.mjs`. Hooks chain, so this one composes with headModeHook.
- `.devshots/codex/deep-review/safe-test.ps1:17`: `$argList = @('--test', '--test-concurrency=2', '--test-timeout=60000') + $Files`. That is the only registration point for the safe runner.
- Workarounds that exist because there is no hook: `.github/workflows/draw-flight.yml:64-67`, `deep-field-background.yml:42-44`, `ravel-character.yml:37` copy `vendor/three*.js` into `node_modules/three` by hand with a rewritten package.json.

## The design call (made by the lead and Neon; do not reopen)

One Node ESM resolve hook, registered with `node --import`, maps the three specifier forms to the vendored build. Rules, in order:

1. `three` -> `file:///.../vendor/three.module.js`.
2. `three/addons/<p>` -> `vendor/addons/<p>` when that file exists; otherwise fall through to normal resolution (node_modules r186 addon: OBB, mikktspace, RoomEnvironment, GLTFExporter). Such a fallback addon's own `import 'three'` passes through this same hook, so there is still exactly one THREE instance.
3. `three/examples/jsm/*` (explicit stock path, two tests rely on it being stock), `three/src/*`, `three/webgpu`, `three/tsl`, `three/build/*`, `three/package.json`: untouched (vendor has no src tree; those 4 tests pull pristine internals on purpose).
4. Everything else is `nextResolve`. The hook never reads or edits `package.json`, never changes the vendor files, and applies to every importing file, including `node_modules/three-mesh-bvh`.

The URL returned for rule 1 must be byte-identical to what a relative `../vendor/three.module.js` import resolves to (use `pathToFileURL(path.join(root,'vendor','three.module.js')).href`), so the two routes share one module record. Use `module.register` (as the intent says) from `register.mjs`; the hook module is `resolveThree.mjs` exporting `resolve`.

## Files owned

- `scripts/test-kit/resolveThree.mjs` (new): the `resolve` hook.
- `scripts/test-kit/register.mjs` (new): `register('./resolveThree.mjs', import.meta.url)` and nothing else.
- `.devshots/codex/deep-review/safe-test.ps1`: only the `--import` registration (one added argument pair on :17). The file is git-ignored (`.devshots/`) and LF: edit on disk, it cannot be committed, say so in the report.
- `scripts/lib/testTier.mjs` (Step F): the `options` object at :196 gets `env` with `NODE_OPTIONS` extended by `--import=<register URL>`.
- `scripts/test-sweep.mjs` (Step F): :87 already appends `--import=<headModeHook>` to `childEnv.NODE_OPTIONS`; append the register URL the same way.
- `test/three-resolve-hook.test.mjs` (new).

NOT to touch: `package.json` (see lead hunks), `scripts/test-tier.mjs`, `index.html`, `vendor/*`, `scripts/lib/retailBundleAliases.mjs`, `.github/*`, `scripts/lib/headModeHook*.mjs`, `tests/fixtures/*`, anything under `src/`, and every file in the active builders' lists (render-frame.load-session, engine.boot-chunk-split, gameplay.boss-record, content.*, uiflight.cut-fortify-legacy-swarm, cloud lanes 1 and 2).

## Steps (each lands on its own; the game and every test that passes today still passes)

Step A. Measure the "before". Pick the 8-file sample below, run `pwsh -NoProfile -File .devshots/codex/deep-review/safe-test.ps1 <the 8>` once, and record pass/fail per file (read the output; do not rerun). Sample (mix of forms): `test/authored-build-yield-lifetime.test.mjs`, `test/authored-prepared-registry-release.test.mjs`, `test/bloom-unready-draw-guard.test.mjs`, `test/illustrated-surface-shadow.test.mjs` (relative-vendor plus bare), `test/asset-package-priority.test.mjs`, `test/gltf-glb-body-range.test.mjs`, `test/embedded-ktx2-textures.test.mjs` (addons plus `instanceof THREE.*`), `test/fb-096-contact-scratch-pool.test.mjs` (bare only). No file edits; no commit.

Step B. Add `scripts/test-kit/resolveThree.mjs` and `register.mjs` with the rules above. `node --check` both. Commit by exact path.

Step C. Add `test/three-resolve-hook.test.mjs`. Because the file itself may be launched without the flag, it does two jobs: (1) it spawns `process.execPath --import <register> --input-type=module -e ...` as a child and asserts, from the child's output: `import.meta.resolve('three')` ends in `/vendor/three.module.js`; `THREE.REVISION === '184'`; `(await import('three')) === (await import('../vendor/three.module.js'))` in module identity (`Object3D` strictly equal); `import.meta.resolve('three/addons/loaders/GLTFLoader.js')` ends in `/vendor/addons/loaders/GLTFLoader.js`; `three/examples/jsm/loaders/GLTFLoader.js` stays under `node_modules/three/examples/jsm` (not vendor); an addon absent from vendor (`three/addons/math/OBB.js`) resolves under `node_modules/three/examples/jsm` and its `Vector3` basis is the vendor instance (construct `new OBB()` and assert `obb.center instanceof THREE.Vector3`); `three/src/renderers/webgl/WebGLPrograms.js` still resolves under `node_modules/three/src`; `three-mesh-bvh` loads and its `Box3` use sees the vendor instance. (2) The "hook is active in this run" check INVARIANTS asks for: in the test's own process, `import.meta.resolve('three')` ends in `/vendor/three.module.js`; its failure message says "run with --import ./scripts/test-kit/register.mjs; safe-test.ps1 does this". This second check fails in a hand-run until the lead hunk lands; say so in the report, do not hide it with a skip. Commit by exact path. This check (2) is red on a hand-run until Step F, which is why Step F lands in the same job.

Step D. Edit `safe-test.ps1:17` only (the three-levels-up path is `.devshots\codex\deep-review` -> repo root): build the registration URL from `$PSScriptRoot` (`..\..\..\scripts\test-kit\register.mjs`, three levels up) with `[System.Uri]::new(...).AbsoluteUri` and make the list `@('--import', $registerUrl, '--test', '--test-concurrency=2', '--test-timeout=60000') + $Files`. Update the header comment line "Runs:" to match. Confirm `node --test` forwards `--import` to its child processes (Node 24.15 here does; if the sample run in Step E shows tests still resolving node_modules, switch to `NODE_OPTIONS` set on the `ProcessStartInfo` instead). No commit: the file is ignored by git. Keep it LF as on disk (it is ASCII, not CRLF).

Step E. Measure the "after": run the same 8 files through safe-test.ps1, plus `test/three-resolve-hook.test.mjs` and `test/retail-gltfloader-vendored-alias.test.mjs` in a second call (at most 8 per call). Then Step F, then `node --test test/test-tiers.test.mjs` (via safe-test.ps1; it pins testTier) and `node --check` on both new `.mjs` files, `npm run -s check:src-imports`, `npm run -s check:sim` (must print `63e8df38df2c427abe3060a79ff06a75c46b4fd2f5d85ce8b89b88a2ced4b31e`; the sim never imports three, so a moved hash is a bug in this change).

Step F (last; run `git status --short scripts/lib/testTier.mjs scripts/test-sweep.mjs` first and stop that step if either shows another writer's hunk, naming it in the report). Add the `--import=<pathToFileURL(scripts/test-kit/register.mjs).href>` to `NODE_OPTIONS` in the child env of `runChild` in `scripts/lib/testTier.mjs` (`options` at :196; extend any existing value, never overwrite) and in `scripts/test-sweep.mjs:87`. Commit by exact paths.

## Traps

- Two copies of THREE is the actual hazard. If any path resolves to `node_modules/three/build/three.module.js` or to `vendor/three.module.js` through a different URL spelling (backslashes, lower-case drive letter on Windows), a test passes alone and fails mixed. Build every URL with `pathToFileURL`.
- Do not map `three/src/*` to vendor; vendor has no `src` and the four deep-import tests depend on pristine internals. `bloom-unready-draw-guard.test.mjs` mixes the vendor patch export with a `three/src` class on purpose.
- Fallback addons must be checked by existence on disk (`fs.existsSync` on the mapped vendor path), not by a hard-coded list, so an addon added to vendor later is picked up with no edit here.
- Registering with `--import` affects only that node process tree. Tests that spawn their own `node` (many probes do) get the hook only if `NODE_OPTIONS` carries it; the hook module must be importable standalone for that.
- A patch-dependent test that was secretly passing on stock r186 may now fail for a real reason (a vendor patch regressing). Do not hide it: list it in the report with the assert text. Do not edit it unless the assert pins an r186 detail; rewrite that one with the reason in the message.
- Read, do not edit: `scripts/lib/headModeHook.mjs` is another hook in the same chain; do not touch its registration.
- Windows: spawning `pwsh` with a `-File` path from a shell. The .ps1 is LF on disk; keep it LF. The new `.mjs` files and the test follow the repo default (check a neighbour with `file`).
- `import.meta.resolve` and `await import('three')` in the spawned child resolve against the child's cwd: spawn with `cwd` = repo root.
- `test/gltf-glb-body-range.test.mjs` and `test/inf-station-nightside.test.mjs` import stock `three/examples/jsm/...` on purpose; the stock GLTFLoader's own `import 'three'` now lands on vendor r184 (it used to be r186). If either goes red because of that, report the assert; do not remap the examples path.
- Step F makes the whole `npm run test:*` and sweep fleet run on the vendored three at once. Do it last and report the 8-file sample result beside it; a real red it exposes is reported, not hidden.

## Lead hunks (named, not done by this job)

1. `package.json:896`: `"three"` pin to the vendored revision plus a `REVISION` equality test (render domain, F3-SHADERS).
2. Delete the hand-copy steps in `.github/workflows/draw-flight.yml:64-67` (and the symlinks at :85-86 that depend on them), `deep-field-background.yml:42-44`, `ravel-character.yml:37-41`. These workflows run scripts, not only `node --test`, so each job must first export `NODE_OPTIONS=--import=<register URL>`; only then delete the copy.

## Tests

Add: `test/three-resolve-hook.test.mjs` (above). Rewrite or delete: none. No existing test names a deleted symbol because nothing is deleted. `test/retail-gltfloader-vendored-alias.test.mjs:43-47` pins the retail alias and the importmap, not the Node hook; it stays unchanged and must stay green.

## Checks

`pwsh -NoProfile -File .devshots/codex/deep-review/safe-test.ps1` with at most 8 files per call (the sample, then the new test plus `retail-gltfloader-vendored-alias.test.mjs`); `node --check scripts/test-kit/resolveThree.mjs scripts/test-kit/register.mjs test/three-resolve-hook.test.mjs`; `npm run -s check:src-imports`; `npm run -s check:sim` prints `63e8df38df2c427abe3060a79ff06a75c46b4fd2f5d85ce8b89b88a2ced4b31e`. No game boot, capture or probe. Lead afterwards (the one boot-free check for Step F's blast radius): `node scripts/engine/behaviour-lock.mjs check --jobs=2`.

## Done means

The two new files exist and are the only registration code; safe-test.ps1 registers them; the new test passes under safe-test.ps1; the report states, from the same 8-file sample run before (Step A) and after (Step E), exactly how many of the 8 went red to green (and how many went green to red, with the assert text), and says the extrapolation to the ~760 bare-importing files is a projection, not a measurement; `check:sim` hash exact; `test/test-tiers.test.mjs` green after Step F; the two lead hunks are named in the report.

## Review folded

- Rule 2 narrowed: `three/examples/jsm/*` is NOT mapped. `test/gltf-glb-body-range.test.mjs:8` compares the vendored loader against a stock one imported by that path (and `inf-station-nightside.test.mjs:5-6` uses it); mapping it would make that comparison compare vendor with itself. The brief's claim that no test uses this form was wrong. Test assertion in Step C changed to match.
- `safe-test.ps1` is git-ignored and LF: removed "commit by exact path" and the CRLF note.
- A new test red on every hand-run and every tier would land with nothing registering the hook: moved the testTier hunk (`testTier.mjs:196`) and the `test-sweep.mjs:87` NODE_OPTIONS line (missed in the first draft; sweep runs `--test` directly) into the job as Step F, last, behind a git-status check. Neither file is in a running builder's list. Added `test-tiers.test.mjs` to the checks.
- Lead hunk list: workflows are `ravel-character.yml:37-41` and need NODE_OPTIONS in the workflow before the copy is deleted (they run non-test scripts).
- Retail alias test line range fixed (43-47). Spawned child must use repo-root cwd.
- Checked and refused: Q1 (version pin facts hold: 0.186.1; vendor REVISION 184), the 749/760 counts (not re-counted, labelled as counts), the check:sim hash (matches `authoritativeHash` in the 47a expected file), hook-chain with headModeHook (both use `register`), file existence of all 8 sample tests and `OBB.js`/`three-mesh-bvh`.

## LEAD ANSWERS (19:30 2026-12-06)

1. Q1 default accepted: the hook maps every bare three specifier the tests use to the vendored patched r184, so tests load the bytes the game ships. The measured red-to-green number is the done line, not 749. Report the package.json pin (three 0.186.1 vs the vendored r184) as a finding for F3-SHADERS; do not edit package.json.
2. Q2 default accepted: register in safe-test.ps1, scripts/lib/testTier.mjs and scripts/test-sweep.mjs (last step); a bare hand run of the new test fails with a message naming the flag.
3. No dependencies: this can start in the next free builder slot.
