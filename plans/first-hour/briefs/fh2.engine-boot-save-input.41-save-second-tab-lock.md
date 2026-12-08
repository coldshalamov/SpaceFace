# fh2-engine-boot-save-input-41-save-second-tab-lock: A second tab or second window can never overwrite your save

- **Player gets:** If SpaceFace is already open in another browser tab, the new tab says so in one plain sentence and does not run; in the desktop app a second launch just brings the first window forward.
- **Feel / skill / environment:** Feel: your save is safe. Skill: none. Environment: none.
- **Design call:**
- Electron already refuses a second instance (`app.requestSingleInstanceLock`, `electron/main.cjs` near 1974); that is verified and stays. The browser build has no guard, so two tabs both autosave to the same key and the later write wins.
- Design call: `src/runtime/tabLock.js` (new, render-free) takes `navigator.locks.request('spaceface-save-owner', { ifAvailable: true }, hold)` once at boot and holds it for the page life (the callback returns a never-resolving promise; the browser releases it on unload or crash). A tab that does not get the lock shows the failure panel with kind `second-tab`: SpaceFace is already open in another tab. Close that one first. with one Quit button. No lock API means no guard (older browsers), never a block.
- The panel kind is added to the table that job 03 builds in `src/ui/runtimeFailurePresenter.js`.
- **Build:**
1. Write `tabLock.js` and call it from `main.js` before the worker starts.
2. Add the `second-tab` row to the presenter table.
3. Test with a stubbed `navigator.locks`: first caller proceeds, second gets the panel, absent API proceeds.
- **Files:** src/runtime/tabLock.js (new), src/main.js, src/ui/runtimeFailurePresenter.js, test/tab-lock.test.mjs (new). **Lane:** sim
- **Deletes:** Nothing.
- **Done means on:** Every browser launch.
- **Check:** `node --test test/tab-lock.test.mjs test/boot-capability.test.mjs`.
- **Budget:** 45 minutes. **Seat:** lane
- **Depends on:** fh2-engine-boot-save-input-03-boot-capability-cannot-start
- **Wave:** 2
