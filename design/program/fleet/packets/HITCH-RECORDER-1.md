# HITCH-RECORDER-1 — catch the owner's 1-4 second battle hitches as data

Seat: Devin SWE-2.1 Max. Read AGENTS.md. Do NOT edit src/render/renderer.js or src/render/vfx.js (another
builder owns them) or src/systems/** (a sim builder). Stage only your files by exact path (`git add -- <paths>`;
never add -A, reset, restore, stash, checkout -- . or clean; never `git log -S/-G --all`). Push to origin
master (merge, never rebase). Write RECEIPT.md with raw output. Never end your turn before the receipt.

## Why
The owner sees battle frames that take 1-4 SECONDS each. Our scripted captures (bot pilot, round 6) see at
most ~1.1 s. Something in his real sessions is not in ours (route from the door, Adventure, session length,
host memory pressure — a Cursor process spiked host commit to 36 GB today and paging stalls every thread).
We need his hitches recorded where they happen. A 1 Hz agent recorder exists (src/core/runtimeWitness.js,
window.__SF_WITNESS__, 32 s ring) but the owner cannot save it and it has no per-frame detail.

## Build
1. **Always-on, cheap ring** of the last ~30 s: per rendered frame {wall ms, callback ms, render ms, ui ms,
   world presented time, sim tick, ships/entities count, draw calls}, plus timestamped events: shader program
   links, package decodes/uploads, long tasks (PerformanceObserver longtask/long-animation-frame where available),
   worker reply gaps, GC if observable, spawns/kills count per second, host memory if available (performance.memory /
   Electron process metrics), page visibility/focus changes. Preallocated typed arrays — no per-frame allocation;
   must cost < 0.1 ms/frame (measure it).
2. **Auto-save** when any frame exceeds 750 ms (once per 20 s max), and **a hotkey** (Ctrl+Shift+H) the owner presses
   right after a hitch. Save as JSON to `<player save dir>/hitch-reports/hitch-<iso>.json` in Electron (find the save
   dir via scripts/lib/playerSaveStore.cjs resolvePlayerSaveDir and the Electron main/preload IPC used for saves); in
   the browser, keep the last 3 in IndexedDB/localStorage and expose window.SF.hitchReports(). Show a small toast
   "Hitch recorded" (reuse the existing toast) so he knows it worked.
3. **Reader:** `node scripts/read-hitch-report.mjs <file>` prints a plain timeline around the worst frame: what
   events happened in the 2 s before it, which phase grew, memory, counts. Also lists all reports in the save dir.
4. Tests for the ring (wraparound, no allocation per push), the trigger threshold and rate limit, the reader.

## Check
Unit tests; then one live run through the lock:
`node scripts/fleet/game-lock.mjs run -- node scripts/probe-owner-baseline.mjs --capture=swarm --start-round=6 --max-min=3 --out=.devshots/director/polish/hitch-recorder-1`
and in that run trigger the hotkey once (or call the save function from the probe) and show the reader's output in
the receipt. Report the recorder's own per-frame cost.
