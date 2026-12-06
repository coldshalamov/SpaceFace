# W2-RED-FIXES-2 — the older reds in the ship-body, traffic and cargo-continue tests are each fixed or named

Seat: Claude builder (data and roster files, the cargo-continue systems, and the listed tests). Commit by exact paths, one commit per cause. Do not push.

Changes: these tests are red on master d5f4a9d56d4. The lead proved that nine of them stay red with every Iron Maw file swapped back to before the Maw, so they predate today's batch. Several pin things a player sees: a ship wearing the wrong body, a faction variant that pops in because it is not prewarmed, a tug that cannot tow what its fit screen promises.

After this job, each one is one of:
- **green, because the game was wrong** (GAME_BUG): fixed in source;
- **green, because the test was stale** (STALE_RULE or BROKEN_FAKE): fixed in the test, with today's rule in its message;
- **named**: still red, with the cause at file:line and the fix written up, only when the fix belongs to a file another builder owns (listed below).

Number: unexplained reds in these files: 13+ → 0.

Budget: 2 hours.

## The reds (HEAD d5f4a9d56d4)
- `test/faction-hulls.test.mjs`:
  - "every new body is in the sector / roster prewarm list": `ashline_lode_vael is prewarmed with the other faction variants`;
  - "the covered enemy ids belong to their faction…": `customs_cutter (fielded as unflagged) wears hornet_scn_interdictor`;
  - "rig hostiles wear the Quiet paint only under faction_quiet…": `mine_layer_jackal fielded by the Quiet`;
  - "pre-S6 enemy and traffic cohorts outside the covered set keep their bodies": `mine_layer_jackal (unflagged) keeps its body`.
- `test/pq-193-06-corsair-body.test.mjs`: "corsair raiders publish a distinct packaged body, not the pirate Rig".
- `test/inference-hawser-tug.test.mjs`: "the fit screen names a tow class nothing at its tier reaches": `expected the tug to put at least a Warden-class hull under way, got ship_ironback (127.5 t)`.
- `test/unused-model-live-wire.test.mjs`:
  - "live ambient spawn assigns fielded occupational craft to existing job machines": `rescue_lifter must receive an npcJobs assignment`;
  - "Helios lane furniture admits the repaired corridor family": `Helios must keep one POI per leftover lane-furniture body`.
- `test/pq022-corridor-asset-leaves-h1-manifest.test.mjs`: "move and explicit focus precede the ordinary authored-admission wait": `missing admission runway contract: sf.registry.get('render')`.
- `test/anvil-receiver-delivery.test.mjs` (three: production Continue receiver delivery, continued tender clears the collector, native buyer detour) and `test/stormshift-receiver-live.test.mjs` (production Continue keeps the original cradle and cargo).
- Not yet run; run them and treat any red the same way: `test/anvil-work-rematerialization.test.mjs`, `test/anvil-worker-world-promotion.test.mjs`, `test/pq-193-live-picture-arrival.test.mjs`.

## How
1. Run the files through the watchdog, at most 8 per call:
   `pwsh -NoProfile -File .devshots/codex/deep-review/safe-test.ps1 <files>`
   Redirect the output to a file, then grep `^ℹ (tests|pass|fail)|^✖`.
2. For each red, find the commit that changed what the test pins: `git log --oneline -8 -- <source file>`, then read the diffs.
   - Asset batches on 12-04 and 12-05 re-exported many hulls (`4f2cb68547f`, `709a0fdbea7`, `8638667486e`, `0c7228c29d0`, `3cb987de46f`), and faction kits moved around the same time.
   - Do not use `git log -S`, `-G` or `--all`.
3. Classify each red and act:
   - **GAME_BUG** (a ship wears the wrong body, a variant is missing from the prewarm list, a job machine never gets its craft, a Continue loses cargo): fix the source, in the smallest place that owns the fact (the roster, faction kit, prewarm list or job table).
   - **STALE_RULE**: the code changed on purpose (find the commit that says so). Rewrite the assertion with the new rule in its message.
   - **BROKEN_FAKE**: the harness lacks something the real path has. Fix the fake. Prefer `test/helpers/fake-dom.mjs`, `fake-dom-markup.mjs` and `mini-dom.mjs` over new stubs.
   - Never weaken an assertion just to make it pass.

## Rules
- Do not edit these files; other builders own them right now:
  - `src/ui/hud.js`, `src/systems/heat.js`, `src/ui/wantedReason.js`;
  - flight-HUD style sources, `src/ui/hudSize.js`, `src/ui/markerCanvas.js`, the station People layout;
  - `src/main.js`, `src/render/canvasTextureStore.js`, `src/ui/screens/clips.js`, `src/ui/screens/flightFootageCapture.js`.

  If a fix lands in one of them, leave the test red and write the fix up.
- To prove a red predates a commit, swap the file in, run, swap back, and verify the restore with `git diff --stat`. Never swap a file another builder owns.
- `node --check` on every touched file.
- `npm run -s check:sim` must still print sha `63e8df38df2c427abe3060a79ff06a75c46b4fd2f5d85ce8b89b88a2ced4b31e`. If a GAME_BUG fix moves it, the fix changes simulation. Say exactly which fix moved it and why that is intended; the lead re-records.
- No game boots, no captures, no `ui-bench`, no `behaviour-lock`.

## Report
Lead with done or not done. Give the commit shas, then one line per red: the test name, its kind, the cause commit or file:line, and what you changed (or the write-up). End with the `check:sim` sha.
