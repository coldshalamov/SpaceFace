# fh2-feel-swarm-curve-10c: make Chain Reactor and Overclock do what the 10b brief says

**Tier 3, 60 min. Lead call (12-11): the 10b brief's design wins over the built behaviour.**

10b (d6f4a559c58) shipped the two wild cards but only moved the OLD perk rules onto them: Chain Reactor "at chain 25
your kills blast nearby hulls" and Overclock "kills restore 14 boost energy". The 10b brief (`fh2.feel-swarm-curve.10b-*.md`)
says: Chain Reactor = kills chain into the next nearest hull; Overclock = a burst of rate and heat tolerance.

## Design call (do not reopen)
- **Chain Reactor:** every player kill sends its death into the NEAREST living hostile hull within 520 WU of the victim
  (one target, not an area blast): 40 explosive damage through the same `routeCombatDamage` path `_blast` uses
  (`swarmElites.js` `_blast`/`_onKilled`), credited to the player, with the same `charge:detonated`-style cue at the
  target. If that hit kills the hull, it chains again. A single original kill chains at most 4 hulls deep. No chain-25
  gate (delete `SWARM_CHAIN_REACTOR_MIN`). A packed room is where it sings.
- **Overclock:** every player kill starts or refreshes a 3 s burst (store the end time on the live run using
  `state.simTime`, never wall time): player guns fire 35% faster (ride the existing player-gun scale chain in
  `weapons.js` `armedCooldown` next to `swarmRapidFireScale`) and gain heat at half rate while it lasts (the
  heat-per-shot read at weapons.js ~2050). Remove the boost-energy restore (`SWARM_OVERCLOCK_ENERGY`).
- Update the two `SWARM_RANK_STEPS` lines in `swarmRanks.js` to say so in one short line each
  (e.g. "Your kills chain into the nearest hull." / "Each kill: 3 s of faster, cooler fire.").
- Rewrite the assertions in `test/swarm-perk-consumers.test.mjs` to drive the live path: a real kill event through
  swarmElites with a second hull nearby (assert it takes damage and a killed neighbour chains on), and a real kill
  starting the burst (assert the player-gun cooldown scale and heat gain change, then return after 3 s sim time).
- Must stay deterministic: no `Math.random`, no wall time. Replays that move: note which in the receipt; the lead re-records.

## Done when
Both cards behave as above in the tests; `node --test test/swarm-perk-consumers.test.mjs` and the weapons tests that
touch `armedCooldown` stay green through own-tree.
