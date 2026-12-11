# fh2-perf-composite-clean-bench: clean 1080 reading and the flip decision

- **Why:** composite-pass-merge (2877689332d) landed PARTIAL: grade pass folded in, inactive atmosphere/mask compiled out, but the GPU bench returned an incomplete capture (backpressure) twice under machine load.
- **Do:** with no builders running, run once: WS_VIEWPORT=1920x1080 WS_RESOLUTION=1080 node scripts/fleet/game-lock.mjs run -- node scripts/engine/world-stills.mjs gpu foundry-r12-t300. Append composite and total p50 to PERFORMANCE-PLAN.md section 2. If total is 11 ms or less, flip fh2-perf-native-default-flip; otherwise name the next pass to cut in that brief. Tier 1, manager runs it.
