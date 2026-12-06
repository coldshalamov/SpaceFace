# audio-save.build-update-gate — Update offered at the title, applied on quit

Lane ASSETS (electron shell). Stage 2. First hour: yes. About 2 hours. movesSim: false (no replay may move; `npm run -s check:sim` must stay exact). dependsOn: none. F-BUILD depends on this id.

## What the player gets
A downloaded update never interrupts a run. Today the "Update ready / Restart / Later" box pops up the instant the background download finishes, which can be mid-dogfight, over a fullscreen game (electron/autoUpdate.cjs:61-65 calls promptRestartToInstall straight from the `update-downloaded` event; the check runs once right after boot, main.cjs:2016-2025, so the download usually lands during the first minutes of play). After this job: the download stays silent; the Restart/Later offer appears only while the player is on the title screen, at most once per session; choosing Later (or never returning to the title) leaves the update to install silently the next time the game is closed. No restart ever happens during a run.

## Design call (made; do not revisit)
Keep (autoUpdate.cjs:43-44): `autoDownload = true`, `autoInstallOnAppQuit = true`. Keep the Restart path exactly as is: `requestRestart(win, install)` -> `windowQuitPreparation.get(win)(install)` -> renderer save drain -> `before-quit-for-update` handshake (main.cjs:1551-1625, 2021-2024). F1-SAVE-L2 owns that save flush; do not touch it.

Change only WHEN the prompt shows.

1. `configureAutoUpdate` gets a new option `isAtTitle: () => Promise<boolean> | boolean` (default `() => false`, fail closed) and optional `schedule = { setInterval, clearInterval }` (default the globals; injected in tests).
2. On `update-downloaded`: log `update-downloaded` (unchanged), record `pendingVersion`, then call new `offerAtTitle()`. No dialog from the event itself.
3. `offerAtTitle()`: a poll every 2000 ms (only while an offer is pending and none has been shown). Each tick: skip if a previous probe is still in flight; `await isAtTitle()` inside try/catch (a throw or non-true = not at title, log nothing). Require TWO consecutive true probes (about 4 s of dwell, so a screen flicker or the title mounting during a transition never triggers it). On the second: stop the poll, set `offered = true`, call the existing `promptRestartToInstall(...)` unchanged. Receipt `update-offer-waiting` once, when the download landed while not at title; `update-offered` when the box opens. Cap the poll's life: stop after the first offer; never restart a poll for a later `update-downloaded` of the same version (guard `offered`/`lastOfferedVersion`); a newer version replaces `pendingVersion` and may offer once more.
4. `promptRestartToInstall` stays (exported; the log/parent-window/Restart/Later logic is correct, autoUpdate.cjs:79-112). Add one guard: after the dialog resolves with Restart, call `isAtTitle()` once more; if the player has meanwhile left the title (they pressed Play while the box was open) treat Restart as Later and log `update-install-deferred` with `reason: 'left-title'`. Prevents a Restart landing in a run.
5. The return object gains `pending()` (version or null) for tests; `Object.freeze` stays.

main.cjs (verified against live code): `canonicalLoadCommitted` (main.cjs:1510), `gameUrl` (1506) and `canPrepareQuit` (1559) are locals of the window-creation function, NOT reachable from the `app.whenReady` block at 2016, so the probe cannot be written "beside the configureAutoUpdate call". Follow the existing `windowQuitPreparation` pattern (WeakMap, main.cjs:143, set at 1651):
1. Add a module-level `const windowTitleProbe = new WeakMap();` next to line 143, and a module-level constant `TITLE_PROBE_SOURCE`.
2. In the window-creation function, right after `windowQuitPreparation.set(win, ...)` (~1651), add `windowTitleProbe.set(win, async () => { if (appQuitting || win.isDestroyed() || !canPrepareQuit()) return false; try { return (await win.webContents.executeJavaScript(TITLE_PROBE_SOURCE, true)) === true; } catch (_) { return false; } });` and delete it in the existing `win.once('closed')` cleanup (~1561 area, beside `windowQuitPreparation.delete(win)`). `canPrepareQuit()` already means canonical load committed and contents alive and not crashed.
3. In the `configureAutoUpdate({...})` call (2016) add `isAtTitle: async () => { const win = BrowserWindow.getAllWindows()[0]; const probe = win && windowTitleProbe.get(win); return probe ? probe() : false; }`.
No renderer or preload change.

`TITLE_PROBE_SOURCE` (corrected): the brief's earlier `offsetParent` and `[data-run-active]` ideas are wrong. `[data-run-active]` exists nowhere in src/ui (git grep, 0 hits). `offsetParent` is null for position:fixed elements even when visible, and the title is a cached screen: src/ui/screenManager.js:233-239 builds screens once and keeps them mounted with `display:none` when not on top (327-349), so "element exists" is not a title signal. The real single signal is the screen manager's top-of-stack word: `document.body.dataset.kScreen = topEl.dataset.screen` (screenManager.js:376). Use: `(() => document.body && document.body.dataset.kScreen === 'mainMenu' && !document.hidden)()`. kScreen is 'mainMenu' only while the title is the top screen (a settings or new-game screen stacked above it reads differently, a run with no screen reads ''). The builder must confirm in screenManager.js that kScreen is cleared to '' when the stack empties on run start (line 376: topEl null gives ''), and that `mainMenu.js:561` stamps `dataset.screen = 'mainMenu'` on the same element the manager uses (the manager sets it at 239; the mount at 561 is on rootEl, same value). Record the selector in the test. Probe returns false on any error.

Deleted: nothing needs to go besides the immediate `promptRestartToInstall(...)` call inside the `update-downloaded` handler (autoUpdate.cjs:64), replaced by `offerAtTitle()`. No flag, no second path: there is no way to get the old mid-run prompt.

## Invariants and checklist
- No sim code touched (sim/DOM boundary respected; this is shell code). Saves: Restart still waits for the save receipt; quit-time install still passes through the existing before-quit flush. Isolated-evidence and unpackaged launches still never touch the feed (autoUpdate.cjs:31-34, main.cjs:2011). Steam builds still skip the updater (main.cjs:2012-2015).
- Checklist: none by id; closes the update half of I38 ("no mid-run restarts") for F-BUILD.

## Files owned
- electron/autoUpdate.cjs
- electron/main.cjs (only: the `windowTitleProbe` WeakMap + `TITLE_PROBE_SOURCE` near line 143, its `set`/`delete` in the window-creation function beside `windowQuitPreparation`, and the `isAtTitle` option in the `configureAutoUpdate` call; the 'electron/AGENTS.md' file in that folder should be read first)
- test/electron-update-gate.test.mjs (new)
- test/electron-shell-lifecycle.test.mjs: the four update tests at lines 622-681 and the harness at 301-310 pin the old "dialog on download" rule. Rewrite them to the new rule (message: "update offer waits for the title"); the harness must stub `executeJavaScript` on the fake window to return a settable title flag, and drive timers via the existing `timers` handle in `loadMain` (or injected `schedule`). If the injected-schedule route is awkward, tests may call the poll through the fake timers; do not weaken the save-handshake assertions (Restart waits for a matching save; refused close can retry; renderer death cancels; non-confirming updater keeps normal close save-protected; Later leaves autoInstallOnAppQuit true).
Anything else needed: say so in the report.

## Build steps
1. Read electron/AGENTS.md, autoUpdate.cjs, main.cjs:1526-1660 and 2005-2030, and the update tests at electron-shell-lifecycle.test.mjs:57-125 and 622-690.
2. Implement `offerAtTitle`, the two-probe dwell, the post-dialog title re-check, `pending()` in autoUpdate.cjs.
3. Add the probe and wire it in main.cjs.
4. Write test/electron-update-gate.test.mjs against `configureAutoUpdate` with a fake updater (EventEmitter with `checkForUpdates`, `quitAndInstall`), fake dialog, injected `isAtTitle` and fake interval. Cases: (a) download while not at title -> no dialog, one `update-offer-waiting` receipt; (b) title becomes true for one tick then false -> no dialog; (c) two consecutive true ticks -> exactly one dialog, poll stopped; (d) Later -> no `quitAndInstall`, `autoInstallOnAppQuit` still true, no second dialog; (e) Restart while still at title -> `requestRestart` called once; (f) Restart but `isAtTitle` false at answer time -> no restart, `reason: 'left-title'`; (g) `isAtTitle` throws -> never prompts, no unhandled rejection; (h) unpackaged -> `{enabled:false}` and no poll; (i) a second `update-downloaded` of the same version after an offer -> no second dialog; newer version -> one more.
5. Update electron-shell-lifecycle tests as above.

## Checks (builder)
`pwsh -NoProfile -File .devshots/codex/deep-review/safe-test.ps1 test/electron-update-gate.test.mjs test/electron-shell-lifecycle.test.mjs test/electron-security-contract.test.mjs test/pq-033-01-crash-version.test.mjs test/pq-033-03-steam-adapter.test.mjs`, `node --check electron/autoUpdate.cjs electron/main.cjs`, `npm run -s check:sim` (exact). No game boot. Replays that may move: none. Lead after landing: `node scripts/engine/behaviour-lock.mjs check --jobs=2`; no stills (nothing visible changes except when the existing box appears).

## Done means
The update box can only be created from the poll after two title probes; no code path calls `promptRestartToInstall` from the event; tests above pass; the existing save-handshake tests still pass unchanged in substance.

## Traps
- executeJavaScript on a crashed or loading window rejects or hangs: guard first, wrap in try/catch, and never `await` it without the in-flight skip, or probes pile up.
- The box is parented to `getAllWindows()[0]`; the game is fullscreen so keep the parent (autoUpdate.cjs:87-91).
- Do not call `quitAndInstall` directly; only through `requestRestart`, or the save is skipped (COMMON_BUGS: exit-save owner).
- The harness's `./autoUpdate.cjs` stub (electron-shell-lifecycle.test.mjs:299-309) spreads `...options` into the real `configureAutoUpdate`, so `isAtTitle` flows through; the fake window needs `executeJavaScript` returning a settable flag AND `webContents.isCrashed`/`isDestroyed` already used by `canPrepareQuit`; drive the 2 s poll via the injected `schedule`, not real time.
- Do not touch the `before-quit-for-update` handshake or `appQuitting` resets (main.cjs:1556-1610); tests depend on them.
- The poll must not keep the process alive: `unref()` the interval if the returned handle has it, and clear it on app quit.
- Follow-up (not this job, name it in the report): a renderer-pushed title signal (preload `setTitleState` + mainMenu mount/unmount) is the cleaner long-term owner than a DOM probe; it needs preload.cjs and src files outside this scope.
