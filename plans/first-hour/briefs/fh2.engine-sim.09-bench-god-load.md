# fh2-engine-sim-09: One bench command answers "does the god build hold 12 ms"

- **Player gets:** Nothing visible; the number the advisor set (400 bolts, 30 hulls, 40 chunks, 12 ms a tick) becomes one command that fails when the build outgrows it.
- **Feel / skill / environment:** Feel: a god build stays smooth because the limit is enforced. Skill: players can stack without the game punishing them. Environment: Foundry hall load.
- **Design call:**
  - Advisor call 1 (density target): "At most 400 live player projectiles, 30 hulls, 40 chunks and 6,000 GPU particles, with the sim at 12 ms a tick or less at that load (verify with bench-sim-fight)". Today no scene produces that load: `SWARM_CONCURRENT_MAX` is 30 and the cap fold (curve-13) cites a number nobody can measure.
  - Add `--load=god` to scripts/bench-sim-fight.mjs: after warm-up the bot fires the ranked guns at +1 Shot rank 2, Bounce 3, Pierce 3, Flame 3, Knockback 3 (apply through the production rank compiler, not a bench-only path) at a held 30-hull room, tops the room up through `materializeWaveBatch` to 30 hulls, and keeps live bolts at 400 by firing faster, not by spawning rows directly.
  - Output adds: live bolts mean and max, hits per second, chunk count, and the physics sub-rows (physics.post.sweepProjectiles, physics.sweep.search, physics.sweep.hitEmit, physics.impacts.fanout) so the next job can see which row carried the 11.8 to 21.8 ms rise the advisor measured. `--load=god --gate=12` exits non-zero when the mean tick exceeds 12 ms.
  - This is a tool, not an investigation: it ships with a test of its argument parsing and its load-holding loop on a short synthetic run.
  - Serial on scripts/bench-sim-fight.mjs: this job runs after the previous bench-editing job in the chain 05, 09, 15, 39, 40 so the file has one writer.
- **Build:**
1. Implement --load=god and --gate=<ms> in the bench using the production rank compiler and weapons.
2. Print the sub-rows and the live-bolt statistics; write them into the JSON output.
3. Test the parse and the gate exit code with a 120-tick run.
- **Files:** scripts/bench-sim-fight.mjs, scripts/lib/simBenchGodLoad.mjs (new), test/bench-god-load.test.mjs (new). **Lane:** sim
- **Deletes:** Nothing; adds the gate the projectile chain and rank cap 5 depend on.
- **Done means on:** Available to every builder and run once per landed batch by the lead. No flag, no default-off switch.
- **Check:** node --test test/bench-god-load.test.mjs; node scripts/engine/behaviour-lock.mjs check (untouched). Replay-exact: every replay and the check:sim golden stay unchanged; a moved hash is a bug in this job.
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** fh2-engine-sim-05
- **Wave:** 1
