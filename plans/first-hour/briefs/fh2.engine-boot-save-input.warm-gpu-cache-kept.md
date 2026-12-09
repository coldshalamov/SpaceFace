# fh2-engine-boot-save-input-warm-gpu-cache-kept: A second launch reuses the shaders the first one compiled

- **Player gets:** After the first launch on a machine, Play starts faster because the graphics driver's compiled shaders are kept between launches instead of being rebuilt behind the loading card.
- **Feel / skill / environment:** Feel: the second launch is clearly quicker than the first. Skill: none. Environment: none.
- **Design call:**
  - The persistent cooked cache for boot already exists in the right place: Chromium's own GPU program cache and HTTP cache. `programBinaryCache.js` never worked (`fh2-engine-boot-save-input-08-program-binary-cache-delete` removes it), the 1 GB HTTP cache is set (`electron/main.cjs:545`), `fh2-engine-boot-save-input-10-content-prefetch-forecast-door` and `-11-texture-decode-off-main` cover bytes and decode. What no job covers is the compiled-shader side: `electron/main.cjs` sets no `gpu-program-cache-size-kb` and nothing tells the lead whether a launch was warm. The T4 cold launch spends 12.2 s in `cook.touchCompile` plus 44 s in the `render-pipelines` gate (`design/program/vm-results/t4-foundry-cold-current-a.md`); a warm shader cache is the only thing that shortens it without making the game dumber.
  - Decision (rebuild.D question 5, answered now rather than after a meter): the shell sets `gpu-program-cache-size-kb` to 262144 (256 MB, the game's Swarm and Adventure program sets are well under that) beside `disk-cache-size`, and never passes any `disable-gpu-shader-disk-cache` switch. The cache lives in the profile (`userData/GPUCache`); isolated-evidence launches use a throwaway profile and keep their own.
  - The switches become data: `electron/cacheSwitches.cjs` exports `cacheSwitches({ isolatedEvidence })` returning the `[name, value]` pairs; `main.cjs` applies them in a loop instead of the lone `appendSwitch('disk-cache-size', ...)` at :545. That makes the decision testable without launching Electron.
  - Warm or cold is recorded where the lead already reads it: at startup `main.cjs` stats `userData/GPUCache` and adds `{ gpuCache: 'warm' | 'cold', bytes }` to the existing `receipt('server-ready', ...)` call (receipt, not a new channel), and the page-side boot ledger (`fh2-engine-render-boot-stage-ledger`) is not edited here.
  - Never a runtime quality switch (owner rule: no runtime adaptive quality); this is a launch-time cache size only.
- **Build:**
1. `electron/cacheSwitches.cjs` and the loop in `electron/main.cjs`; remove the lone switch line.
2. Warm/cold stat in the `server-ready` receipt.
3. `test/electron-cache-switches.test.mjs`: the helper returns the program-cache and disk-cache sizes for a normal launch, never returns a `disable-*shader*` switch, and for `isolatedEvidence: true` returns the same sizes (the profile differs, not the switch).
- **Files:** electron/cacheSwitches.cjs (new), electron/main.cjs, test/electron-cache-switches.test.mjs (new). **Lane:** assets
- **Deletes:** The lone `appendSwitch('disk-cache-size', ...)` line.
- **Done means on:** Every desktop launch.
- **Budget:** 40 minutes. **Seat:** lane
- **Depends on:** none
- **Wave:** 2

## Risk tier and checks
Tier 2 (launch behaviour, one file plus a helper). `node --test test/electron-cache-switches.test.mjs test/electron-launcher-reliability.test.mjs test/electron-security-contract.test.mjs`; `node --check electron/main.cjs electron/cacheSwitches.cjs`. `check:sim` does not run. No still (no visible change). One fresh reviewer, one fix round. The lead reads the warm/cold receipt on the next batch boot; the builder boots nothing.

## Done when
- A desktop launch applies a 256 MB shader cache and the game starts and plays as before.
- The launch receipt says warm or cold, so the lead can time a second launch against the first.
- Number: warm-launch boot seconds (the lead's boot meter, T4 Foundry), before: unmeasured -> measured on the next boot; target at least 10 s under cold.

## Stop rules
- Budget 40 minutes is hard: at the budget commit what is green and wired in, or revert, and write two lines.
- A moved sim golden you did not intend: note the hash and replay, stop; the lead re-records.
- Edge cases off the ordinary route (debug flags, windows under 1280x720, saves from builds nobody has) get a note, not a fix, unless they crash, lose input or corrupt a save.
- A test red before you started is not yours: name it and move on. One review fix round, then land or revert.
- Test through the live producer (the real `cacheSwitches` that `main.cjs` calls), never by setting the field by hand.
