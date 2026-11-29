# SWARM-TUNE-1 — every hull flies like its weight, every gun has an honest heat economy

Seat: Devin SWE-2.1 (implementation). Commit each step when its tests are green (stage exact paths
only, never `git add -A`; other agents have uncommitted edits in this tree, so stage only your own
hunks; merge never rebase). Write RECEIPT.md with RAW output of every check you claim. Do not boot
the game.

## Read first
`.devshots/fleet/runs/AUDIT-SWARM-CHAOS-1.neon2.2026-11-29T02-17-20/RECEIPT.md`, section D and E4: a
measured table of all 15 player hulls, 26 Swarm enemies and 50 player guns with outliers and
suggested values. design/overhaul/01_THE_GAME.md sections 1-4: mass decides who moves; a light ship
whips around heavy things like a hummingbird, a heavy ship drags things like a wrecking ball; guns
trade damage for kick. The owner: "some ships might turn too fast or something, be tuned wrong, maybe
guns are tuned wacky sometimes." Flight and guns are identical code and numbers in both game modes.

## Build
1. The systemic bug first: src/systems/ships.js (~1245-1288) ignores each hull's `handling` and
   sub-design mass and clones a shared drive's feel, so pelican/drifter fly like kestrel, atlas like
   mule, warden like bastion, leviathan like colossus. Make derived turn / speed / accel follow the
   hull's own mass and handling. Add a test that no two hulls with different mass/handling derive
   identical turn+accel.
2. Player hull outliers (audit D): hornet (the default starter) snap-spins in 0.1 s; bastion and
   warden out-turn kestrel; ironback, hawser, colossus, leviathan cruise faster than fighters; ranger
   is slower than the enemies it must chase; saucer has 18x kestrel accel and instant spin. Use the
   audit's suggested values as the starting point and keep a readable ladder: light = fast turn and
   accel, heavy = slow turn, high momentum. Write the final table into the receipt.
3. Swarm enemy outliers (audit D): wasp_swarmer, choir_zealot and detonator_dart turn/speed (their HP
   is being changed by another agent — do not touch HP or src/data/swarmFeelProfile.js);
   bruiser_brawler, patrol_lawman, brood_tendril, casket_worm turn/accel vs their mass. Edit the enemy
   catalog data where these numbers are defined (not src/data/swarmBrood.js or src/systems/swarmBrood.js,
   which another agent owns).
4. Gun heat economy, DATA ONLY in src/data/weapons.js (another agent is editing src/systems/weapons.js —
   do not touch it): give the zero-heat / missing-heatMax guns a real heat budget (plasma_cannon_m,
   railgun_m, siege_lance_l, emp_disruptor_m, flak_turret_s, missile_rack_m, nestbreaker_rack,
   torpedo_l, rcs_disruptor_m, thermal_cooker, arc_caster); rebalance incinerator_m (an M beam above the
   L beam), saucer_death_ray / saucer_annihilator, mass_driver / sticky_detonator impulse spam,
   tumbler_m projectile speed, pulse_laser_m overheat. Keep each gun's identity (hose shreds without
   push, cannon pushes without shred).

## Verify
- Tests for the derived-stat fix and a data test that every player gun has a finite heatMax > 0 and a
  heat-per-second consistent with its DPS band.
- Run every test that imports the files you change and `npm run check:sim`. If the recorded flight
  moves because a hull's numbers changed on purpose, re-record the golden in the same commit and say so.
