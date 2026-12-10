# fh2-look-world-place-stills: Stills of every place at play zoom, so each look job can be opened and judged

- **Player gets:** No player change: this is the camera the look jobs use. Each place gets named stills at the real play zoom.
- **Feel / skill / environment:** Feel: n/a. Skill: n/a. Environment: judged by looking; the stills are the look.
- **Design call:**
  - AGENTS.md: look work is judged by opening the frame. Today the stills cover Foundry round 1 and 12, Iron Maw and two Helios fixtures only. Add the missing stages as replay ticks, not new replays where one already shows the place.
  - Decision on the missing replays: no Swarm replay exists for Lagrange or Cryo, so the stages come from the scenario builder the stills host already uses for stage scenes: `lagrange-start` and `cryo-start`, with spawn and camera taken from the level descriptors (`LAGRANGE_SPACE_LEVEL`, `CRYO_SPACE_LEVEL` and `CRYO_START` in `src/data`), built by a new `buildArenaStartScene(arenaId)` in `scripts/engine/world-stills/host.mjs`.
  - Adventure stages named on existing Adventure replays: `helios-apron-t300` is `adv-sector-traffic` at tick 300 and `helios-berth` is `adv-helios-station-t500`'s scene with a camera override to the berth window; if either replay id is absent in `design/program/engine/replays`, the builder adds a scenario row of the same name in the host instead (named in the report). Also: `yard-station` (yard or outlaw station, used by `fh2-look-world-yard-station-worn-look`), `foundry-wall-t100` (camera on a wall tag), `foundry-r1-t000` (the round-1 reveal frame at 1280x720, judged for enemy readability and Hitch mark legibility at the tight base zoom), `foundry-between-rounds` (tally board and wager card) and `boss-arena-iron-maw-entry` (boss entry frame).
  - Each stage writes at 1280x720 and 1920x1080 so sharpness is judged at both sizes.
- **Build:**
  1. Add the stage rows to the table in `scripts/engine/world-stills.mjs` (rows near line 37) and the host support in `scripts/engine/world-stills/host.mjs` if a camera override is needed.
  2. Extend `test/world-stills-stages.test.mjs` (created by `fh2-feel-verbs-verb-stills`, hence the dependency) with the new ids and their `covers` text.
  3. Run each new stage once, open the PNGs and confirm they show what `covers` says.
- **Files:** `scripts/engine/world-stills.mjs`, `scripts/engine/world-stills/host.mjs`, `test/world-stills-stages.test.mjs`. **Lane:** render
- **Deletes:** Nothing.
- **Done means on:** The stills tool; every look job below shoots them.
- **Check:** `node --test test/world-stills-stages.test.mjs`; each new stage opened by eye.
- **Lead correction (12-09, verified at HEAD — overrides dependency/test/plumbing lines above):**
  1. **Dependency void:** fh2-feel-verbs-verb-stills was REVERTED (eb7988da3d) — `test/world-stills-stages.test.mjs` and `scripts/engine/world-stills/stages.mjs` do NOT exist at HEAD despite status-tool "landed". Create test fresh; do not assume stages.mjs precedents.
  2. **Non-replay plumbing is the real work (brief understated):** host `start(spec)` (host.mjs:100) accepts only behaviour-lock manifest entries and world-stills.mjs:53 looks replay up in manifest — new non-replay stages (lagrange-start, cryo-start) throw today. Add the spec path: extend host/world-stills to accept arena-start specs (buildArenaStartScene-style sandbox config hand-built via sandboxSetup arenaId read at sandboxSetup.js:458; swarmLaunchConfig has no arena param, harness.js:24/35 hardcodes helios_core — do not edit harness, hand-build config in host path).
  3. **Dual size:** tool takes one viewport per run via WS_VIEWPORT (world-stills.mjs:59) — run each new stage TWICE (1280x720 and 1920x1080), no code change needed for sizes.
  4. adv-helios-station-t500 is a still id whose replay is adv-sector-traffic (900 ticks; t300/t500 valid) — brief fallback covers it.
- **Budget:** 75 minutes. **Seat:** lane
- **Depends on:** fh2-feel-verbs-verb-stills
- **Wave:** 1
