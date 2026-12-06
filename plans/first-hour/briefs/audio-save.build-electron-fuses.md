# audio-save.build-electron-fuses: Electron fuses on

Lane ASSETS. Stage 2. First hour: yes. About 2 hours. movesSim: false (no replay may move). dependsOn: none.
Systems: build.deliver. Checklist items: none directly (hardening of the shipped desktop build; the owner's "professional release" bar).

## 1. What the player gets

The Windows, Mac and Linux builds of SpaceFace can no longer be turned into a general-purpose scripting engine, or be made to load tampered game code, by someone who gets a copy of the installed game. Nothing changes in play, loading, saves or look. This is a build-time hardening only.

## 2. Today (read before editing)

- The renderer boundary is already right: `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `webSecurity: true` at `electron/main.cjs:1480-1483` (game window) and `electron/main.cjs:1932-1935` (second window). `test/electron-security-contract.test.mjs:12-24` pins one occurrence of each by regex. Do not touch it.
- The `build` block is `package.json:834-882` (electron-builder 26.17.0, `package.json:820`; electron 43.8.0, `package.json:819`). It has no `asar` key (default true; `dist/win-unpacked/resources/app.asar` exists), no `afterPack`, and no `electronFuses`. So every fuse sits at the Electron default: RunAsNode on, NODE_OPTIONS env on, `--inspect` on, cookies unencrypted, no asar integrity check, app may load from loose folders, `file://` has extra privileges.
- electron-builder 26.17 has a **built-in** `electronFuses` option (`node_modules/app-builder-lib/out/configuration.d.ts:260`, type `FuseOptionsV1`), implemented with `@electron/fuses` 1.8.0 (already in `node_modules/@electron`). It flips the fuses in the unpacked executable during packaging and, for asar integrity, writes the header hash electron-builder already computes.
- Nothing in the shell needs any fuse we turn off: the shell never loads `file://` (grep of `electron/main.cjs` for `file://`, `loadFile`, `protocol.handle` finds nothing; it serves the game over `scripts/lib/gameServer.cjs` on http); it never spawns itself as Node (no `fork(`, no `spawn(process.execPath` in `electron/*.cjs` or `scripts/lib/gameServer.cjs`); `ELECTRON_RUN_AS_NODE` is only ever deleted, never used, in `scripts/lib/electronLaunchProtocol.cjs:19`, `scripts/lib/electronTestIsolation.mjs:44` and `scripts/check-electron-packaged-startup.mjs:90`.
- The one consumer that constrains us: `scripts/check-electron-packaged-startup.mjs:95-101` launches the packaged `dist/win-unpacked/SpaceFace.exe` through Playwright `_electron.launch`. Playwright attaches by starting the app with `--inspect=0` / `--remote-debugging-port=0` and waiting for "Debugger listening" (see the waiters in `scripts/patch-playwright-electron.mjs:11-13`). With the `EnableNodeCliInspectArguments` fuse off, that launch hangs and `npm run check:electron:packaged-startup` fails.

## 3. The design call (already made)

1. **Use electron-builder's own `build.electronFuses`. Do NOT write `scripts/electron-after-pack.cjs`.** The packet text proposed an afterPack hook; the builder already ships exactly that, and a second copy would be two systems for one job. The planned new file is dropped from the scope. The edit is the `build` block of `package.json` only.
2. Set exactly this (all eight fuses named). `FuseOptionsV1` (`configuration.d.ts:507-545`) has NO `version` or `strictlyRequireAllFuses` key and electron-builder validates its config, so adding them would fail the build; `generateFuseConfig` (`platformPackager.js:268-300`) only sets fuses that are named, so completeness is enforced by Test A, not by the builder:

```json
"electronFuses": {
  "runAsNode": false,
  "enableCookieEncryption": true,
  "enableNodeOptionsEnvironmentVariable": false,
  "enableNodeCliInspectArguments": true,
  "enableEmbeddedAsarIntegrityValidation": true,
  "onlyLoadAppFromAsar": true,
  "loadBrowserProcessSpecificV8Snapshot": false,
  "grantFileProtocolExtraPrivileges": false
}
```
   (Key spellings verified against `FuseOptionsV1`. An Electron bump that adds a fuse is caught by Test E comparing the packed wire length/states, not by the builder.)
3. **`enableNodeCliInspectArguments` stays true, deliberately.** Turning it off is the textbook hardening, but the packaged-startup gate (above) cannot attach without it, and a build variant that differs only in this fuse would be a switch, which the repo forbids. The residual risk is local-only (someone who can launch the exe with flags already runs code as the player). Record this as a named exception in the test (below) so a later job that replaces the Playwright attach with a pipe/IPC probe can flip it with one line and one assertion.
4. **Signing and notarisation stay a named blocker**: they need certificates the owner holds (no `certificateFile`, `CSC_*` or `notarize` config exists in `package.json`). Do not invent config for them. The brief's report says so in one sentence.
5. Mac note: with `enableEmbeddedAsarIntegrityValidation` on, an unsigned/ad-hoc-signed Mac build is still valid because electron-builder re-signs ad hoc after fuses; do not add `resetAdHocDarwinSignature`. Windows: the integrity hash lives in the exe resources; fine unsigned.

Data/interface: none beyond the JSON above. No runtime code, no IPC, no save change.

## 4. Files this job owns

- `package.json`, `build` block only (add `electronFuses`). No dependency edits: `@electron/fuses` arrives with electron-builder and is only used by it.
- `test/electron-startup-selfcheck.test.mjs` (new).
- `electron/main.cjs`: **no edit needed** (checked: no `fork(`, `loadFile`, `file://`, or `execPath` spawn in `electron/*.cjs` or `scripts/lib/gameServer.cjs`; the only child_process uses are `git rev-parse` via `execFileSync` and `npuRecord.cjs:49` spawns `ffmpeg`, not the exe, so Test D only forbids `process.execPath`); it is listed in the packet only to be read. If you find you must edit it, stop and say so in the report.
- Not created: `scripts/electron-after-pack.cjs`.

Deleted/moved: nothing exists to delete (no fuse code today). No callers to move.

## 5. Steps

1. Read `package.json:834-882`, `node_modules/app-builder-lib/out/configuration.d.ts` (search `FuseOptionsV1`), `node_modules/@electron/fuses/dist/config.d.ts`.
2. Add the `electronFuses` object (section 3.2) to `build`, after `publish`. Keep JSON valid; run `node -e "JSON.parse(require('fs').readFileSync('package.json','utf8'))"`.
3. Write `test/electron-startup-selfcheck.test.mjs` (plain `node:test`, no game boot, no Electron launch):
   - Test A "fuse plan is complete and exact": read `build.electronFuses`; assert it equals the object in 3.2 (all eight fuses present with those booleans). Message when `runAsNode`, `enableNodeOptionsEnvironmentVariable`, `grantFileProtocolExtraPrivileges`, `loadBrowserProcessSpecificV8Snapshot` is not false, or `enableCookieEncryption`, `enableEmbeddedAsarIntegrityValidation`, `onlyLoadAppFromAsar` is not true: "this fuse is part of the shipped hardening". For `enableNodeCliInspectArguments` assert true with the message: "kept on because scripts/check-electron-packaged-startup.mjs attaches through Playwright --inspect; flip together with that probe".
   - Test B "no asar opt-out": `build.asar` is undefined or true (OnlyLoadAppFromAsar would otherwise break the packaged app).
   - Test C "renderer boundary at both windows": read `electron/main.cjs`; count matches of `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `webSecurity: true`; each count must be at least 2 (lines 1480-1483 and 1932-1935 today), and no `nodeIntegration: true` or `sandbox: false` anywhere.
   - Test D "shell does not need what the fuses remove": assert `electron/*.cjs` (read each `.cjs` in `electron/`) contains no `ELECTRON_RUN_AS_NODE` use other than a `delete`, no `file://` load (`loadFile(`, `loadURL('file:`), and no `process.execPath` passed to `spawn`/`fork`.
   - Test E "packaged binary matches" (skips with `t.skip` when `dist/win-unpacked/SpaceFace.exe` or `node_modules/@electron/fuses` is absent): dynamic `import('@electron/fuses')`, call `getCurrentFuseWire(exePath)` and assert the eight states equal the plan (RunAsNode off, etc.) and that no other fuse key exists in the returned wire (so a new Electron fuse fails loudly). This is how the lead confirms a real build; the builder does not run `npm run dist`.
4. Run the checks (section 7). Do not run `npm run dist`, do not boot the game.

## 6. How it respects the invariants

Simulation untouched (I-sim rules: no change under `src/`); no save shape change; no new clock, list or second path; one owner for fuses (the build block). It deletes nothing because nothing duplicates it, and it rejects the planned afterPack script as a competing second implementation of electron-builder's feature.

## 7. Checks

Builder runs only (from the repo root):
- `pwsh -NoProfile -File .devshots/codex/deep-review/safe-test.ps1 test/electron-startup-selfcheck.test.mjs test/electron-security-contract.test.mjs test/electron-packaged-startup-contract.test.mjs`
- `node --check test/electron-startup-selfcheck.test.mjs`
- `npm run -s check:sim` (must stay exact; nothing under `src/` changes, so a moved hash means a stray edit).

Replays that may move: none. Stills: none (nothing visible).

Lead after landing: `node scripts/engine/behaviour-lock.mjs check --jobs=2`; once per release candidate, `npm run dist` then `npm run check:electron:packaged-startup`, and Test E above must run (not skip) against the fresh `dist/win-unpacked`.

## 8. Done means

`build.electronFuses` is in `package.json` with all eight fuses set as in 3.2; the new test passes and Test E passes against a freshly packed build; the existing security and packaged-startup contract tests still pass; check:sim exact; no file other than the two owned files changed. Report in this order: what a player gets (nothing visible; the installed game is harder to tamper with), what was checked, and what is still open: signing and notarisation need the owner's certificates; `--inspect` fuse intentionally left on until the packaged-startup probe stops using it.

## 9. Traps

- The packaged-startup gate needs the inspect fuse; turning it off hangs `electron.launch` until `STARTUP_TIMEOUT_MS`. Do not "fix" that by adding a second build variant.
- `onlyLoadAppFromAsar` breaks any build with `asar: false` or code unpacked via `asarUnpack` that main requires by path. Today there is neither; the optional `steamworks.js` native addon is not a dependency (`electron/steamworks.cjs:3-4`), so a future Steam build must add `asarUnpack` for the `.node` file and re-check this fuse.
- electron-builder does not fail when Electron adds a fuse; the new one ships at its default. Test E (run by the lead on each packed build) lists every fuse state `getCurrentFuseWire` returns and fails on any not named in the plan.
- Fuses are applied to the unpacked executable at pack time only. Dev launches (`npm run electron`, `scripts/launch.mjs`, Playwright against the repo's Electron) are unaffected, so a green dev run proves nothing about fuses; only Test E on a packed build does.
- Enabling cookie encryption makes existing cookies unreadable by other Electron versions of the app; the game keeps saves in its own store (`scripts/lib/playerSaveStore.cjs`), not cookies, so saves are unaffected. Do not touch the save path.
- Never `grep -r` from the repo root; use the Grep tool or `git grep`.
