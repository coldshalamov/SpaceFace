# fh2-converge-off-switch-baseline-closeout: The built-but-off backlog only shrinks, and every row has a verdict

- **Player gets:** Every feature a player was promised is on or gone; no half-built switch hides a missing feature.
- **Feel / skill / environment:** n/a (backend).
- **Design call:** `test/fixtures/off-switch-baseline.json` lists the default-off switches left (at last read: `CULTURE_FACES_SHIPPED`, `PHOTO_FILTERS_DEFAULT`, `BODIES_LEAN_DEFAULT`, `EFFECTS_LEAN_DEFAULT`, `DECAY_POSITIVE`, `SWARM_WEAPON_LEVELS_ON_SALE`, `telemetryDemand`). The single writer of this file is this job: no owner job edits the baseline. Each switch leaves with its owner job (which deletes the symbol), and this job then drops the entry: `EFFECTS_LEAN_DEFAULT` with `fh2-engine-render-lean-gates-delete-render`; `BODIES_LEAN_DEFAULT` with `fh2-engine-render-instance-flip-delete`; `PHOTO_FILTERS_DEFAULT` with `fh2-converge-photo-mode-way-in`; `DECAY_POSITIVE` with `fh2-converge-dead-input-rope-branches-delete`; `SWARM_WEAPON_LEVELS_ON_SALE` with `fh2-feel-swarm-curve-09c`; `telemetryDemand` with `fh2-converge-sim-flags-field-arms-delete`. `CULTURE_FACES_SHIPPED` is an art-lane FIX (the 64 faces under `assets/portraits/cultures/`, then the flag goes): it is not generated or deleted here, and it stays in the baseline until the art lands. This job is the last audit: it checks each owner job landed and the entry is gone, and fixes any stray.
- **Build:** 1. Read the baseline; Grep each symbol. 2. Remove any entry whose symbol is gone; for a symbol still present and not CULTURE_FACES_SHIPPED, delete the switch and its off arm per the owner list. 3. Report what remains and why.
- **Files:** `test/fixtures/off-switch-baseline.json`, plus the file any leftover entry names. **Lane:** sim
- **Deletes:** Stale baseline entries and any leftover switch.
- **Done means on:** The baseline holds at most the culture-face entry; `no-new-off-switches` passes.
- **Check:** node --test test/no-new-off-switches.test.mjs; npm run -s check:sim.
- **Budget:** 30 minutes. **Seat:** lane
- **Depends on:** fh2-converge-photo-mode-way-in, fh2-converge-dead-input-rope-branches-delete, fh2-converge-sim-flags-field-arms-delete, fh2-engine-render-lean-gates-delete-render, fh2-engine-render-instance-flip-delete, fh2-feel-swarm-curve-09c
- **Wave:** 4
