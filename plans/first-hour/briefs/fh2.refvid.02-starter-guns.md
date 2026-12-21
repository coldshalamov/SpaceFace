# Preserve starter roles, fitted upgrades and actual firing intervals

`fh2-refvid-02-starter-guns` · PLAY-AIM · guns · [Build map](../../../build_map.md#flight-and-combat-decisions)

**Candidate balance, separate from R5.** Preserve the working draft's 240 range for Concussion S. The earlier addendum suggested 320. Raising its reach as well as its speed would extend the distance at which it can throw a victim into a machine. The other two candidates use 320. Do not offset any increase by raising enemy health. Use [01](fh2.refvid.01-gun-reliability.md) for actual shot timing.

**Concrete differences to resolve if adopting these perks.** Ember's draft can repeat a complete volley on every fifth shot, gives no corresponding continuous-beam benefit, applies speed too broadly and uses a 35% Overclock speed bonus. Use the table below for the proposed replacement, including the separate 35% cadence bonus. Derive the intercept and the emitted bolt from the same effective speed. Compare an unmodified missile, an even fan, a beam and an old fitted accelerator. Preserve purchase IDs. The no-heat ruling alone authorizes none of these balance changes.

**Files:** `src/systems/weapons.js`, `src/data/weapons.js`, `src/data/swarmMods.js`, `src/data/modules.js`, `src/data/pilotTree.js`, `src/systems/ships.js`, `src/combat/aimPoint.js` **Lane:** sim

**Check in play.** Compare real discharges, a fifth fan shot, a beam, an old purchase and an NPC copy.

## Starter tuning and upgrades

### The starter tuning card

| Player weapon | Old → new shots/s | Damage per shot | Old → new bolt speed | Old → new range | Spread | Result on a clean hit |
| --- | --- | --- | --- | --- | --- | --- |
| Pulse Laser S | 5.5 → 7.5 | 10 | 320 → 480 | 240 → 320 | 0.6° | 84 impulse. Walks a light ship back. |
| Autocannon S | 3 → 4 | 16 | 320 → 440 | 240 → 320 | 2.2° → 1.2° | 56 impulse. Retain armour penetration and off-centre twist. |
| Concussion Cannon S | 1.2 → 1.5 | 5 | 320 → 400 | 240 → 240 | 1° | 1,100 impulse, 180 recoil. The thing you hit becomes a projectile. |

The corresponding direct damage rates before defences are 75, 64 and 7.5. Preserve the different jobs. Do not raise enemy health to neutralize the stronger guns. The first two weapons kill by shooting. The third lets you move a hostile sideways into the path of a train. Its selection copy must make that clear.

**Why change speed.** With a stationary shooter, a target initially 160 m ahead crossing at 80 m/s requires about 41 m of lead at 320 m/s and 27 m at 480 m/s. Improvements to speed belong in travel, predicted intercept, turret lead, tether lead and weapon readouts. The round still has to cross the space. End its powered flight at the advertised range using the weapon's existing travel model. Doubling speed must never quietly double range.

## 03  What a stronger gun looks and feels like

### Preserve purchases and make each one legible

| Current identifier | New player-facing effect | Exact behaviour |
| --- | --- | --- |
| `hair_trigger` | Hair Trigger · “Double fire rate. Each hit shoves 30% less.” | Keep ×2 cadence and ×0.70 knockback per impact. Delete ×1.50 heat and the hotter-guns description. Apply once wherever currently granted. |
| Existing Rapid Fire rank | Rapid Fire · “Fire 12% faster per rank.” | Keep the existing rank cap and additive rank calculation. Hair Trigger and this rank multiply. A rank and Hair Trigger on 7.5 per second give 16.8 per second. Do not merge the two rewards just because they shared a short label. |
| `gunner_drum` | Drum · “Every fifth shot sends a second round.” | Count successful eligible discharges per mount. Use the fifth-shot rules below. Preserve the purchased node and prerequisites. |
| `mod_thermal_sink_s` | Accelerator S · “Bolts travel 25% faster.” | +25% speed. A sustained beam gains 12.5% reach instead. |
| `mod_thermal_sink_m` | Accelerator M · “Bolts travel 40% faster.” | +40% speed or +20% sustained beam reach. |
| `unique_cryo_shroud_sink` | Cryo Accelerator · “65% faster bolts. 5% more damage.” | +65% speed or +32.5% sustained beam reach. Preserve the single +5% damage bonus. The variant and its base must not apply it twice. |
| Existing Overclock | “35% faster fire. 25% faster bolts.” | Keep current duration and refresh rules, ×1.35 cadence, ×1.25 bolt speed or ×1.125 beam reach. Do not change projectiles already in flight. |

Add accelerator bonuses together before applying temporary multipliers. Two fitted 25% units give ×1.50, then Overclock gives ×1.875. Use established fitting restrictions. Speed affects ordinary launched rounds including the physical impact of a bank shot. Damage and ordered impulse remain the authored values. Guided missiles, mines, fields, mining, rope launch speed and charge timing retain their own values. A beam comparison shows reach. A fitting with no eligible weapons says “No compatible gun fitted” before purchase. Keep the existing slot, mass, energy draw for mounting, price, rarity, art and inventory IDs.

**The fifth shot.** One extra real round leaves the other available barrel on the same simulation step. Both travel to the same intended aim point from their own muzzles. On a single barrel, the bonus leaves one simulation step later on the original world bearing from the current muzzle. It is already earned if the player releases. Cancel it if that gun or owner ceases to exist. In a fan or shotgun pattern duplicate the central projectile only, choosing the lower-index of two equally central rounds. A bonus round can hit, ricochet and earn kills like a regular one. It cannot advance Drum, recursively replicate or charge resources again. Preserve the gun's normal per-round impulse and the original trigger's single recoil.

For a maintained beam or a continuous flame cone, Drum instead adds 20% direct damage while firing. Keep the same damage tick rate and status caps. Exclude deployed objects, guided shots and stateful utility weapons from Drum. Give the selection screen one concise second line where needed, “Beams and flame deal 20% more. Direct guns only.” Ineligible loadouts retain their unlock and show the compatible families. Never force a weapon swap to make an upgrade appear successful.

A fifth-shot counter follows the same fitted instance through saves and view changes. Changing mount occupants starts a fresh count. An old record starts at zero. A restore between a fifth discharge and its delayed round preserves the pending shot exactly once.

**Cryogenic tether exception.** Existing cold rocks can draw heat from a gun. Retire that player heat transfer. While physically coupled to a qualifying cold rock and the existing cold reserve is positive, grant +20% direct projectile speed or +10% beam reach as a temporary multiplier. Draw one second of reserve per second of actual ordinary firing across the whole ship, regardless of mount count. Price one second of reserve as the existing quench amount for one active mount for one second. Debit through the existing rock-material owner. Empty, broken or released rock ends the bonus. Never consume cold reserve for an idle trigger, blocked input or a gun outside this rule. Preserve existing rock warming and fracture effects.

**Where to change it.** `src/data/swarmMods.js`, `src/data/pilotTree.js`, `src/data/modules.js`, `src/systems/playerModifiers.js`, `src/systems/ships.js` and `src/systems/weapons.js` own the benefits. Carry them into `src/data/rigShelves.js`, `src/onboarding/fitFeel.js`, `src/ui/ship/fitReadout.js`, `src/ui/ship/partFacts.js` and `src/ui/station/outfittingGuidance.js`. Use the fitted result for comparison numbers. A renamed shop item that still modifies cooling is a failed conversion.

### Three builds a player can discover

**The seam ripper.** Hitch, Pulse, Drum, Hair Trigger. The gun makes a quick pair every fifth discharge. Firing down a lane leaves a line of blue marks that visibly doubles up. Crossing the lane with the sight sweeps an incoming rank. An armoured target takes sustained aim. No new meter.

**The switchman.** Concussion, Heavy Knock and the Line. Catch a Wasp near the edge of a freight lane. Let it swing across the rails, cut the Line, then fire into its outer flank to correct the crossing. The freight impact owns the final collision. Give the pilot credit through the existing player-caused chain and use the existing room-kill reward once. The gun remains effective for moving ships even when its direct damage is small.

**The corner shot.** Bank Stream or Mirrorjaw, an Accelerator and a rock held off the bow. Aim at the actual near face of the rock. The bright incoming streak ends at contact and the outgoing one begins there. Moving the rock changes where the shot goes. Preserve the weapon's existing bounce budget. No special target snap through another obstacle.

These are example combinations of real mechanics and proposed conversions. Do not create named loadout modes, synthetic kills or hard-coded combinations. A player can arrive at each result through equipment and positioning.
