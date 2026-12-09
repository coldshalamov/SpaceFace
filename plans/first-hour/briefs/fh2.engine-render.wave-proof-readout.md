# fh2-engine-render-wave-proof-readout: The player build writes one proof line per session for the lead boot

- **Player gets:** No visible change; after the lead plays once per batch, one line shows hitch classes, late-drawn bodies, boot stage times and pace-assist share.
- **Feel / skill / environment:** Feel: none. Skill: none. Environment: none.
- **Design call:**
- Construction, not measurement: one `proof` record in the session log (written with the hitch ring) and `scripts/engine/read-proof.mjs` that prints it. The lead boot checklist after wave 1 is one New Game, one Continue, one jump, one 40-ship fight; the readout is the evidence the batch lands with.
- **Build:**
1. Assemble the `proof` record from hitch ring class counts, `drawMisses`, boot spans and `paceAssist` share.
2. Write it on `visibilitychange` and `beforeunload`.
3. Add `scripts/engine/read-proof.mjs`.
4. Test: a synthetic session produces the record.
- **Files:** src/core/hitchRecorder.js, src/core/frameTruth.js, scripts/engine/read-proof.mjs (new), test/wave-proof.test.mjs (new). **Lane:** sim
- **Deletes:** None.
- **Done means on:** Every session in the player build.
- **Check:** `node --test test/wave-proof.test.mjs`.
- **Lead correction (12-09, verified at HEAD; audit op reties this job 3 -> 1 — tooling, no player route, no check:sim):**
  1. **Drop `paceAssist` share** — zero hits at HEAD; its job is not a dependency. Do not invent the field.
  2. **`drawMisses`:** it lives at `src/render/renderer.js` (`state.render.drawMisses`) — do NOT edit renderer.js. Read it from the state hitchRecorder already receives if that shape honestly carries it; if not, drop `drawMisses` from the record and say so in your report. Never add a second path into the renderer for a proof line.
  3. **`frameTruth.js` carries no player data** (inert stub in player builds, :345ff). Proof data comes from hitch-ring counters (`hitchRecorder.js:318,320`) and boot ledger spans only. Remove frameTruth.js from Files unless a read-only sane use proves itself.
  4. Write path already exists (`hitchRecorder.js:354,385-389` visibilitychange/beforeunload/pagehide -> localStorage + shell json). Add the `proof` field there; add no new listeners. Both source files carry another agent's `wallNowMs` import hoist (identical body, in-flight) — own-commit begin first, commit only your hunks, preserve theirs.
- **Budget:** 45 minutes. **Seat:** lane
- **Depends on:** fh2-engine-render-hitch-ring-player-build, fh2-engine-render-load-step-hooks, fh2-engine-render-boot-stage-ledger
- **Wave:** 2
