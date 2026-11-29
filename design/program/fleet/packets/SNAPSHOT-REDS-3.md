# SNAPSHOT-REDS-3 — source-text pins that broke when code changed shape (check the property, not the text)

Seat: DeepSeek V4.1 Flash (cursor). Commit each file alone (stage only your own hunks). RECEIPT.md with
RAW output. Do not boot the game. AGENTS.md: a test that pins wording may be rewritten; a test that
protects a real property must keep protecting it.

1. test/pq-204-advanced-perf.test.mjs — two cases regex-match src/core/sg02DynamicBodyOwner.js text
   ("hitch compile waits for leftover sim and sleeping islands skip extra WASM"; "sleeping still dynamics
   skip spatial-hash cell-span; noInterp still rehashes"). PHYS-FAILSAFE-1/-2 (09df970737, 3786e76416,
   444ac75bc0) restructured that file. FIRST confirm the performance property still holds in the current
   code (sleeping still bodies skip the per-step CPU/WASM work and the spatial-hash cell-span; noInterp
   still rehashes) — if a restructure LOST the skip, restore it in source (that is a real perf regression).
   Then replace the regex with a behavioural check (drive the owner with a sleeping record and count the
   calls) or a regex matching the new shape.
2. test/loop-orchestration-perf.test.mjs ("registry skips per-system perfNow calls unless the bounded
   sampler selects the tick") and test/station-yard-frozen-dock.test.mjs ("registry.keepalive must tick the
   yard through the shared keepalive contract") regex-match src/core/registry.js. Confirm both properties
   in the current registry (sampled per-system timing; yard ticked by keepalive), restore them if lost,
   then re-pin to the current shape or behaviour.
3. test/w2d-manifest-update-coverage.test.mjs — "understoryGardens declares the per-step table clock",
   actual 'near'. Decide whether understoryGardens should run per step or on the near clock (read its
   system and the manifest's rules) and fix the side that is wrong.
4. test/time-effects.test.mjs "time-effects service must be the sole scalar writer" flags
   src/render/ordinaryFlightPicture.js ~824 `job.timeScale = scale` — a local job field, not
   state.timeScale. Narrow the scanner to writes of the game's scalar (state.timeScale / the published
   time scale) so it still catches a real second writer; list the other entries it reports and check each.
