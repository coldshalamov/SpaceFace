# Powers

The five number-key powers (Pull, Shove, Pin, Bomb, Plow), the two support verbs beside them
(Gyre Snare, Cloak), the held-key preview, and the Conjurer bends that change them. Read this
before changing how a power fires, recharges, moves bodies or shows on the rail.

## 1. What the player meets

Keys 1 to 5 are the five powers: Pull (1), Shove (2), Pin (3), Bomb (4) and Plow (5). The Rope is
slot 6 on the rail and is not a power. Telekinesis is on right mouse once the pilot owns it (Swarm from
round 1, Adventure from the Powers node; `src/systems/telekinesis.js`). Every power acts on press, at the cursor. Settings, Gameplay,
"Aim first" turns Pull, Pin and Bomb into hold-to-preview, release-to-fire. Shove and Plow always
answer the press.

Pull drops a gravity well at the cursor that yanks loose rocks, wrecks and ships into a pile for
about a second, then holds them. Shove is a punch of force out of the ship that throws light hulls
away and turns them into tumbling bowling balls. Pin fires a bolt that either stakes a ship in
place for a few seconds (a usable Rope anchor) or plants a post in empty space. Bomb throws a sticky
charge; press 4 again to detonate it. Plow toggles a wedge at the bow that scoops rocks into a
pack; press again to fire the pack forward.

Each tile on the rail shows ready, armed or cooling, and a toast says "recharging" when a press is
denied. The Gyre Snare (hold to gather a clump, release to throw) and a fitted Cloak sit after the
Rope as support verbs. Swarm and Adventure use the same powers with the same feel.

## 2. How it works

**Key to action.** `src/systems/input.js` turns each power press into the old internal action
flags (`deployWell`, `deployRepulsor`, `deployMassSeed`, `chargeThrow`, `dropBomb`,
`chargeDetonate`, `toggleClearingCone`). It also publishes `acts.pull/shove/pin/bomb/rig` as
`{ held, pressed }` for the preview. A Bomb press detonates when armed ordnance exists
(`armedOrdnanceCounts`), otherwise throws a charge if `bombUsesCharge`, otherwise drops a drift bomb.

**Binding shape.** `src/data/powerVerbBindings.js` owns `POWER_VERBS`, `POWER_VERB_ALIASES`,
`POWER_LEGACY_ACTIONS`, `powerVerbFor` and `savedCodesForPower` (a saved custom key under an old
action name still drives its power). `src/systems/powerVerbs.js` re-exports them and adds
`POWER_INTERACTIONS` (pull, pin, bomb are `aimed`; shove `pulse`; rig `toggle`), `powersFireOnPress`,
`powerUsesReleasePreview`, `setHeldPower`/`heldPower` (a WeakMap, never on `state`, so it is not
saved or hashed), `bombUsesCharge`, `swarmBombSelection` (presentation only), `resolveRigTarget` (always `'cone'`), and
the Conjurer reads `pilotPowerCooldownScale`, `pilotPowerReachScale`, `pilotPowerDepthScale`.

**State owners (one writer each).**
- Pull and Shove: `src/systems/fields.js` (`_deployRadial`) writes `state.fields` (deployed
  records, cooldowns). Math lives in `src/core/fields/fieldKernel.js`; read helpers in
  `src/core/fields/fieldReadModel.js`; tuning in `src/data/fields.js` (`FIELD_DEFS`,
  `POWERS_PHYSICS`) and the phase table in `src/data/swarmFeelProfile.js` (`oneFeelPhaseTable`,
  `oneFeelCooldownS`, `oneFeelPhaseAt`). Forces enter as additive impulses through
  `queuePhysicsImpulse`; the system never writes velocity or touches Rapier.
- Pin: `src/systems/massSeed.js` writes `state.massSeed` and `state.player.massSeed.cooldownUntil`;
  data in `src/data/massSeed.js` (`MASS_SEED_DEF`, `MASS_SEED_PHASES`, `MASS_SEED_CUT_REASONS`).
- Bomb: `src/systems/impulseCharges.js` (sticky charge, chain reactions; data
  `src/data/impulseCharges.js`) and `src/systems/bombs.js` (drift bombs; data `src/data/bombs.js`).
- Plow: mode is owned by `src/systems/fields.js`; capture, hold and launch by
  `src/systems/plow.js` (`ensurePlow`, `tickPlow`, `launchPlow`); tuning in `FIELD_DEFS.cone.plow`.
- Gyre Snare: `src/systems/gyreSnare.js`, tuning `GYRE_SNARE` in `src/data/gyreSnare.js`. Cloak:
  `src/systems/cloak.js`.

**Events emitted.** Fields: `fields:deployed`, `fields:deployDenied`, `fields:ended`; Plow
(`plow.js`, `fields.js`): `fields:plowCaptured`, `fields:plowDropped`, `fields:plowLaunched`. Pin:
`massSeed:deployed`, `stakeCast`, `staked`, `stakeReleased`, `locking`, `locked`, `warning`,
`collapsing`, `collapsed`, `deployDenied`, `destroyed`, `cleared`. Bomb: `charge:thrown`, `charge:stuck`, `charge:armed`, `charge:detonated`,
`charge:combo`. Cloak: `cloak:engaged`, `cloak:dropped`. **Listened to** by fields: `sector:exit`,
`sector:enter`, `game:new` (clear all fields), `save:loaded` (clears unless just restored), `cloak:engaged` (queues a free well
when the pilot has `evolution_black_hole`), `charge:detonated`, `bombs:commanded`.

**Presentation.** Pictures: `src/render/vfx/kit/powerFx.js`, `powerPull.js`, `powerShove.js`,
`powerPinBomb.js`, `powerPlow.js`, `powerVisuals.js`, `powerVisualShared.js`. Rail:
`src/ui/powerRail.js` (`RAIL_SLOTS`, `FLIGHT_POWER_COPY`, `POWER_SLOT`, `readRailModel`). Held-key
preview: `src/data/powerPreview.js` resolves it (`powerHeld`, `POWER_PREVIEW_TINT`), and
`src/render/powerPreview.js` draws it. The preview calls the owners' own placement and force
functions and writes nothing.

**Saving.** `fields.js` serializes deployed fields, anchors, hitches and `cooldowns`
(`serialize`/`deserialize`). Pin's cooldown persists on the player blob; seed entities and
stakes are cleared on load. Held-key grips are never saved.

## 3. Rules and numbers in force

**Pull** (`FIELD_DEFS.well`, `ONE_FEEL.pull`): radius 190, placement reach (`deployRange`) 520,
strength 240, falloff 1.6, damping 5.3333 (converges at 45 WU/s). Phases: `yankS` 1.2 at
`yankStrengthMult` 3, then `holdS` 2. During the yank `POWERS_PHYSICS.pull` flattens the falloff to
0.35 (`yankFalloff`) at the authored damping. Cooldown `cooldownS` 6.

**Shove** (`FIELD_DEFS.repulsor`, `ONE_FEEL.shove`): radius 170, strength 300, falloff 1.3, no
damping. `punchS` 0.35 at `punchStrengthMult` 3, then `bermS` 1.5 fading to zero. Once per body, the
front also delivers `POWERS_PHYSICS.shove.pressureStrength` 320 x punchS x (r/R) as one speed change,
so light hulls at the rim leave fast enough to tumble. Cooldown 5. Shove detonates nothing.

**Shared field rules** (`src/data/fields.js`): `FIELD_MAX_ACCEL` 820 (cap on summed acceleration),
`FIELD_MAX_ACTIVE` 6, `FIELD_COUPLING` (`refMass` 12, `minShipCouple` 0.05, `projectileCouple` 1.35,
`pickupCouple` 1.25, `markedMult` 3). Heavier bodies shrug fields by `refMass / mass`. The cooldown
is stamped at press (`rt.cooldowns[kind] = now + deployCooldownS`); nothing overwrites it when the
field retires. It is scaled by `swarmFieldCooldownScale` and `pilotPowerCooldownScale`.

**Pin** (`MASS_SEED_DEF`): bolt speed `boltSpeed` 900, reach 416 (`travelSpeed` 260 x `travelTimeS`
1.6), `minReach` 40. A cast on a body stakes it: pick pad 16, hold `PIN_V2_HOLD_S` 4 s (scaled by the
Deep Cast depth), ballast to `effectiveMass` 2000, spring `PIN_V2_OMEGA` 18, accel cap
`PIN_V2_MAX_ACCEL` 12000, stake cooldown `stake.cooldownS` 5. A cast in empty space plants a post:
`lockingS` 0.3, `anchorTtlS` 30, `warningS` 6, `collapseS` 0.45, `cooldownS` 8 (starts when the last
post leaves), `maxActive` 1. The old `stake.holdS` and spring numbers in the data file are not the
live hold.

**Bomb** (`IMPULSE_CHARGES.charge_standard`): `throwSpeed` 120, `stickRadius` 6, throw cooldown
(`armTimeS`) 6, `impulse` 1600, `damage` 12, `radius` 84, linear falloff, `maxActive` 4. It sticks to
ships, drones and asteroids and never to its thrower for the first 0.35 s. Drift bombs use
`BOMB_DEFS` (per-bomb `cooldownS`, 1.2 to 3.5) with `BOMB_DRIFT`. Order when 4 is pressed with
nothing armed: cargo charge (when `bombUsesCharge`), otherwise drift bomb. Swarm call-ins no longer ride
key 4 (`input.js` sets `swarmBombThrow` false; `swarmBombSelection` is read only by presentation).

**Plow** (`FIELD_DEFS.cone`): wedge radius 260, half-angle 0.56 rad, `originGap` 10, strength 260,
falloff 1.2, no cooldown. Pack: `capacity` 25, `maxMass` 2500, `omega` 6, `maxAccel` 1600,
`pocketGap` 14, `pocketDepth` 0.7, `dropDistance` 170, `scanEveryTicks` 3, `pushAccel` 420,
`launchSpeed` 340, `energisedS` 3. Landslide multiplies capacity 2, mass 3 and launch 2
(`LANDSLIDE_*` in `plow.js`).

**Conjurer bends** (`src/data/pilotTree.js`, read through `powerVerbs.js`): Quick Cast cooldown x0.75
(`pilotPowerCooldownScale(state, 'shove')` adds Shockwave's further x0.75, but no owner passes the
power name, so only Quick Cast takes effect today; Shockwave widens the Shove radius and strength
through `fieldReadModel.js`); Wide Bore reach x1.4; Echo repeats Pull, Shove and Bomb at
strength `PILOT_ECHO_STRENGTH` 0.5 after `PILOT_ECHO_DELAY_S` 0.5; Deep Cast scales strength from x1
at `POWER_DEPTH_HOLD_MIN_S` 0.4 to `POWER_DEPTH_MAX_MULT` 1.5 at `POWER_DEPTH_HOLD_MAX_S` 1.2, using the
hold ticks carried in the recorded input command.

**Gyre Snare** (`GYRE_SNARE`): `mawDist` 200, `basinRadius` 86, `basinAccel` 620, `maxClumpRadius` 60.
Absorbs only `GYRE_ABSORBABLE_TYPES` (asteroid, wreck). Its own hull never takes damage from the clump.
**Cloak** (`cloak.js`): energy bar, engage floor `CLOAK_MIN_ENGAGE` 0.12, firing drops it.

## 4. Decided, not yet built

- Bomb arms as a lamp blinking on its host with a 1.5 s fuse, a deck scorch and a blast of radius
  180 that takes about 40 percent of a Bruiser's hull; two charges with a 10 s recharge each (CX-154).
  The code has an instant sticky charge, radius 84, damage 12, 6 s throw cooldown.
- Pin reach 600 and Pin cooldown 8 s for stakes; Shove radius 260 (CX-154). The code has 416, 5 s
  and 170.
- Bends: Chain (CX-154 called Pin's bend "Leash": Pin chains to a second target within 300 WU; that
  text is now part of Chain, the staked ship swinging on a 110 WU chain), Sinker (the Bomb blast pulls
  before it pushes), Avalanche (Shove launches all Plow-held rocks at 1.5x) (CX-154). Leash belongs to
  Pull: its catch trails the ship on a spring like a flail (plans/first-hour/briefs/dir.power-bends.md).
  Landslide, Implode and Vortex exist; these do not. In code `conjurer_avalanche` is the id of Landslide, a different
  bend.
- Fire, Cryo and Shock statuses with their spread rules (CX-154); not part of the powers code.

Dropped as contradicting the rulings (R17): Plow as hold-to-capture with a 9 s cooldown and a 70
degree cone. Plow is a toggle with no cooldown. The `powersPhysicsV2` switch in CX-052, CX-154 and
POWERS-PHYSICS-1 no longer exists: its Pull, Shove and Pin tuning is the only law.

## 5. Traps

- The header comment of `powerVerbs.js` still says Shove detonates charges. It does not: Bomb's
  second press sets `chargeDetonate` in `input.js`, and R17 says Shove detonates nothing.
- The `FIELD_DEFS` cooldowns (7 and 8) and durations are overridden by the phase table when
  `oneFeelPhaseTable` returns one; the live numbers are 6 and 5 and the phase lengths above. Edit
  `swarmFeelProfile.js`, not just `fields.js`.
- `MASS_SEED_DEF.stake.holdS` and its spring numbers are not the live stake hold; `massSeed.js` uses
  `PIN_V2_*`. Changing the data row alone changes nothing.
- The held-key grip lives in a WeakMap in the input realm only. Do not read it from sim code; the sim
  reads hold ticks from the recorded input command, or replays and the worker disagree.
- Preview must stay read-only: it uses `promote:false` queries and private field copies. Never call a
  write path from `powerPreview.js`.
- The fields system strictly no-ops unless `FIELD_FLAGS.enabled` (on in production profiles). A test
  that deploys a field must set it.
- The old action names stay valid aliases because saved bindings and every owner still use them.
  Rename nothing in `POWER_VERB_ALIASES` without a save migration.
- Look law, already shipped: Pull is an inward refraction lens with motes and no ring; each power
  uses one light and at most 6 draws; the first cast of each power compiles nothing. Powers lease
  Nocturne's critical light tier (`_setPowerLight` in `vfx.js`, shaped by `applyPowerLight` in
  `powerVisualShared.js`). A new power material must join `createPowerFxPrecompileGroup` or it
  compiles mid-fight.
- `pilotPowerCooldownScale` is called without a power name by every owner, so Shockwave's faster
  Shove recharge is not applied; pass `'shove'` at the Shove deploy to honour it.
- A moved `npm run check:sim` after a force change means the golden needs re-recording: say so and name
  the moved replay; the lead re-records.

## 6. Where to change X

- Pull or Shove strength, radius or timing: `FIELD_DEFS` in `src/data/fields.js`, phase lengths and
  cooldown in `src/data/swarmFeelProfile.js`, yank and rim law in `POWERS_PHYSICS`.
- Cooldown behaviour or denial toast: `_deployRadial` in `src/systems/fields.js` (Pull, Shove),
  `massSeed.js` (Pin), `impulseCharges.js` (`throwCdT`, Bomb).
- Pin hold time, spring or reach: `PIN_V2_*` in `src/systems/massSeed.js` and `MASS_SEED_DEF`.
- Bomb blast or stick rules: `src/data/impulseCharges.js`, `src/systems/impulseCharges.js`.
- Plow capacity, launch speed, mass limit: `FIELD_DEFS.cone.plow`, `src/systems/plow.js`.
- Which key does what, or the press-versus-aim rule: `src/systems/input.js` (power block),
  `src/data/powerVerbBindings.js`, `POWER_INTERACTIONS` in `powerVerbs.js`.
- Rail tile words and states: `FLIGHT_POWER_COPY`, `RAIL_SLOTS` in `src/ui/powerRail.js`.
- Preview shapes and tint: `src/data/powerPreview.js`, `src/render/powerPreview.js`.
- Conjurer bends: `src/data/pilotTree.js` plus the `pilotPower*` helpers in `powerVerbs.js`.
