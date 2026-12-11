# fh2-look-world-particle-shield-break-pool: Shield breaks use the existing GPU particle pool

- **Player gets:** Shield collapses scatter a cyan shard ring and flash from the shared GPU pool, keeping their clear hit feedback during crowded fights.
- **Build:** Replace the shield-break Quarks call on the live combat damage path with 28 radial cyan pool shards, speed 140–260, life 0.5 seconds, and one puff flash. Keep existing reduced-flash behavior and the other shield cues. No new pool or shader. Parent retains debris, spall, smoke and the remaining call sites.
- **Files:** src/render/vfx.js, test/shield-break-pool.test.mjs.
- **Done means on:** A shield break in either game mode uses the shared pool, without the old break call.
- **Check:** Focused test through the combat damage producer; node --check; two quick simulation replays; one opened world still. Tier 3. Budget 60 minutes.
- **Depends on:** fh2-look-world-particle-pool-callers-move.
