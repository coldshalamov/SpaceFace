# fh2-gap-hitch-readout: One hitch readout in the dev overlay reads straight from the frame ledger

- **Player gets:** A toggled overlay (F3) shows frame time, the worst 10 hitches with cause, and sim ms, so the lead never needs a boot script.
- **Feel / skill / environment:** Feel: hitches become visible and nameable. Skill: none. Environment: none.
- **Design call:** Reads only the frame ledger and the wave-proof readout; draws one DOM block, hidden until F3 (a key, not a flag). No new sampler.
- **Build:** 1. Overlay reading the ledger. 2. F3 toggle. 3. Test the formatter.
- **Files:** `src/ui/diagnosticsReport.js`, `test/gap-hitch-readout.test.mjs`. **Lane:** screens
- **Deletes:** Older ad-hoc fps counters.
- **Done means on:** F3 on the default build.
- **Check:** `node --test test/gap-hitch-readout.test.mjs`
- **Budget:** 25 minutes. **Seat:** zcode
- **Depends on:** fh2-engine-render-frame-budget-one-ledger, fh2-engine-render-wave-proof-readout
- **Wave:** 3
