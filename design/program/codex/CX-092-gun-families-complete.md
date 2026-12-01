# CX-092: The gun families complete. Every family distinct in damage, kick, rhythm, sound and look

Chunk: B · Wave 3 · Owners: `design/overhaul/31_WEAPONS_AND_STATUS.md` (WEAPONS-DESIGN-1, 2026-12-01: read it fully),
the weapon data, CX-011's law test, and memory `owner-combat-verbs-tumble-vanquish` ("weapon variety")

## The rule
Law 2 and the owner's examples: the minigun (Hose) shreds without moving; the cannon (Thump) wallops; the pistol (Pew)
sits between. 01 §4 names Hose, Pew, Thump, Needle, Concussion, the Singularity Mortar and the Tumbler. #1136 added the
flamethrower and thermite.

## Build
1. **The family table** in `31_WEAPONS_AND_STATUS.md` is the source of truth. For each family:
   - DPS;
   - impulse;
   - fire rhythm (sustained, burst or charged);
   - heat behaviour (no overheat lock: "starter tools stay on");
   - status (if any);
   - its sound signature (CX-066);
   - its look (CX-051 cone, trail and impact);
   - its best build (CX-022).
2. **Fill the missing families** in data and code (Needle, Concussion, the Singularity Mortar, the Tumbler from
   CX-013), each passing CX-011's law test.
3. **Distinctness test:** in a blind test, the CX-007 bot's metrics per family (impulse per second, DPS, rhythm) must
   cluster separately (pairwise distance over a threshold), so no two families feel the same.
4. **Offer them:** each family appears in Swarm's Crate (CX-023) by round 10 in at least one seed, and in the Adventure
   catalogue (CX-036).

## Targets
| Target | Measure |
|---|---|
| Every family passes the damage-vs-kick law | CX-011's test |
| Pairwise distinctness above the threshold for all family pairs | the metric test |
| A 6-frame filmstrip per family: fire, hit, the result | the frames |

## Don'ts
- No overheat lockouts, no ammo starvation (the craft floors). No rarity tiers.
