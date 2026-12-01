# WEAPONS-DESIGN-1 — the design for after the show: weapon verbs, fire, a real status layer, hazards and combos

Seat: Ember (muse, Ember Max). Design writing grounded in the code. **Change no game code.** No game run, no lock.

## Why
The owner (2026-11-30) asked for these:
- "debuffs like being on fire", a "flamethrower" or fire-damage AoE, "the regular type of variation in gameplay by
  weapon type ... richer veins for further development";
- towable hazards ("totems": electricity, a neutron-star chunk that pulls things in, fire, radiation, a shield bubble),
  and "some way to combine things together to make a different effect".

The lead's maturity map (`design/overhaul/29_MATURITY_MAP.md`) found:
- weapon identity is thin (`gunFamilies.js` / `arsenalIdentity.js` 6 commits in 30 days, `bombs.js` 1);
- the status layer is nearly bare (`src/combat/statuses.js`, 1 commit).

The Arc Coil (HAZARD-TOW-1) exists now. Tonight's work gave hits a material/force grammar (HIT-FEEL-1), the tumble
(TUMBLE-ANIM-1), the vanquish (VANQUISH-1) and three ship archetypes (SHIP-TRIAD-1). All of this is the base to build on.

## Read first (facts)
- **Weapons and effects:** `src/data/weapons.js`, `gunFamilies.js`, `arsenalIdentity.js`, `bombs.js`, `swarmMods.js`,
  `src/combat/statuses.js`.
- **Hazards and power systems:** `src/systems/hazardTotems.js` + `src/data/hazardTotems.js` (Arc Coil),
  `src/systems/stormLatticeArena.js` (chain rule), `src/systems/fields.js` (well/repulsor kernel),
  `src/systems/shieldPylons.js`.
- **Owner records:** `design/overhaul/01_THE_GAME.md`, ledger 26 rows 19 and 25–28.
- **Prior receipts:** `.devshots/director/marathon/HAZARD-TOW-1.RECEIPT.md` and HIT-FEEL-1 / TUMBLE-ANIM-1.

## Write `design/overhaul/31_WEAPONS_AND_STATUS.md`
1. **One verb per weapon family**: kick, pierce, burn, chain, pull, shatter… Map each existing family to its verb. Say
   what the player feels and does differently with it, and how it plays with mass (throw, ram, tumble).
2. **Fire first.** A flamethrower/fire-AoE family and the burning status: how it spreads, stacks and ends; how it reads
   on a body (seam flames, consistent with VANQUISH-1); and how mass and fire interact (a burning rock you throw).
3. **A real status layer.** One owner for statuses (shock, burn, radiation, slowed, pinned):
   - stacking, ticks, durations, immunities;
   - a readable on-body look;
   - how weapons, hazards and powers all write through it;
   - determinism rules (sim time, no rng).
4. **Towable hazards as a family** built on the Arc Coil's owner:
   - a gravity core (the field kernel's WELL on a towable body);
   - a fire brazier;
   - a radiation source;
   - a shield bell (the pylon shield code).

   For each: what it does dormant vs towed, and its counterplay.
5. **Combos** ("tow two together to make a different effect"):
   - a small, readable combo table (coil + gravity core = a lightning ball that pulls the pack in and chains through
     it; fire + gravity = a fire vortex; …);
   - how a combo is triggered physically (two hazards touching, or one towed into another's field);
   - why it stays legible.
6. **Build order and sizing.** Packets the lead can hand out after the show, smallest playable slice first, each with
   files, checks and the risk. Mark what needs the 3D seat (Neon) vs code seats.

Commit it by exact path (`git add -- design/overhaul/31_WEAPONS_AND_STATUS.md` then
`git commit -m ... -- design/overhaul/31_WEAPONS_AND_STATUS.md`). Never stash, reset or amend. Never write the word "demo".
