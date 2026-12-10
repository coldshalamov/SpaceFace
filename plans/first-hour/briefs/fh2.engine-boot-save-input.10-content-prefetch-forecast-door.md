# fh2-engine-boot-save-input-10-content-prefetch-forecast-door: The title quietly fetches the door you are most likely to press, so the bytes are already local

- **Player gets:** Pressing Swarm or Adventure finds its models and textures already downloaded, so the loading card only decodes and compiles.
- **Feel / skill / environment:** Feel: a start that was already underway. Skill: none. Environment: none.
- **Design call:**
- Call 4 and rebuild.D-boot "assets by need": a released game keeps the first screen light and streams the next level's bytes behind it, never decoding or compiling in play (I18, R27).
- Forecast door: `localStorage['sf.lastDoor']` (a title preference, written when a door is pressed; not save data); a new profile forecasts Swarm. From the first title frame, after paint, `src/runtime/bootContentLeg.js` fetches the forecast door's opening manifest (the file list of `levelStackFor` in `src/render/contentManifest.js`, the opening level only, never the library: the whole Swarm cast plus arenas is 49.6 MB) with `priority: 'low'`, four at a time, into the HTTP cache (1 GB, `electron/main.cjs` near 545). Only after it completes does the other door's opening manifest follow.
- Pressing the other door aborts the low-priority fetches (AbortController) and re-issues that door at normal priority first. Bytes only: no decode and no GPU work on the title.
- No streaming into play: this ends before the veil lifts.
- **Build:**
1. `bootContentLeg.js`: `startContentLeg({forecast, manifestFor})`, `promote(door)`, `done` promise, `sf:boot:content-fetched` mark.
2. `titleEntry.js` starts it and calls `promote` on a press and records `sf.lastDoor`.
3. Test with a fetch stub: forecast first, other door after, abort and re-issue on a press, each URL fetched once.
- **Files:** src/runtime/bootContentLeg.js (new), src/ui/titleEntry.js, src/render/contentManifest.js, test/boot-content-leg.test.mjs (new). **Lane:** render
- **Deletes:** Nothing; the existing idle game-graph stream stays.
- **Done means on:** Every launch from the title.
- **Check:** `node --test test/boot-content-leg.test.mjs`.
- **Budget:** 75 minutes. **Seat:** lane
- **Depends on:** fh2-engine-render-boot-stage-ledger, fh2-engine-render-title-plate, fh2-engine-render-adventure-opening-load, fh2-engine-render-archetype-load-step, fh2-engine-render-residency-fold, fh2-engine-boot-save-input-06-sim-channel-frame0, fh2-engine-boot-save-input-07-sim-init-at-title
- **Wave:** 2

## Bench slot (2026-12-09)

Performance slot 6e in PERFORMANCE-PLAN.md. Bench: `node scripts/engine/read-proof.mjs boot-stage ledger on the default launch; the number is the stage this job names (load stage ms, late compile count).` Run once before and once after; the job lands when that number moves past noise (counters exact) or it is reverted with two lines on why.
