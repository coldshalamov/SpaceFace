# 31 — Weapons and status: one verb per gun, fire first, a real status layer, towable hazards and combos

**Ember by writing, 2026-12-01. After the show.** This page answers the owner's 2026-11-30 asks
(ledger 26 rows 19, 25–28): a flamethrower and fire-damage AoE, debuffs like being on fire,
richer weapon-type variation, towable hazards beyond the Arc Coil (electricity, a neutron-star
chunk that pulls, fire, radiation, a shield bubble), and a way to combine two of them into a
different effect. It is grounded in the live code, and it creates no rules — the code already
invented the grammar this page arranges: the damage-for-kick curve (`design/overhaul/03_COMBAT.md`
§3.1), the status service (`src/combat/statuses.js`) over its catalog (`src/data/combatDefs.js`),
the towable-hazard owner (`src/systems/hazardTotems.js` + `src/data/hazardTotems.js`, the Arc Coil
first), the shared hop rule (`src/combat/attackChain.js` — score, then distance, then id), the field
kernel's WELL (`src/data/fields.js`), and the pylon shield (`src/systems/shieldPylons.js`). The
TUMBLE-ANIM-1 three-phase tumble and VANQUISH-1's seam flames
(`src/render/vfx/explosionPresentationVfx.js`) are the base the fire look is told to match.

## 0. What exists today, so the rest is honest

- **Seven gun families** (`src/data/gunFamilies.js`): hose, pew, burn, needle, thump, boom, trick —
  mapped by authored judgment from each gun's stats and its own sentence, and pinned to the §3.1
  bands by `scripts/bench-gun-curve.mjs` against a reference Wasp (16 t) at mid range.
- **Statuses exist but are a thin catalog**: burning, ionized, goo, tumbling, pinned, scrambled,
  overheated, cryo_lock, gravity_marked, momentum_sink — eleven rows of `STATUS_DEFS`. No shock,
  no radiation, and slowed lives in two half-places (goo's movement multiplier and cryo_lock's helm
  read). The service itself (schedule / advance / clear) is sound.
- **One towable hazard**: the Arc Coil — a 62-tonne `prop` the Line latches, behind the
  `HAZARD_TOTEMS_DEFAULT_ON` flag, off by default. Its owner is deliberately generic: one row per
  kind in `src/data/hazardTotems.js`, read by `src/systems/hazardTotems.js`, which never branches
  on the kind's name. That is the row new kinds are told to slot into.
- **Fire exists as a thermal channel, not as a fire weapon**: the Incinerator applies
  `status_burning` (stacks 3, 240 ticks), the thermite bomb paints it in a 104-WU splash, and the
  Thermal Cooker heats a hull until rock fractures and fuel cooks (`EMERGENT_TUNING.fractureHeat` /
  `reactorHeat`). No flamethrower, no fire-damage weapon that owns a cone, no burning rock.
- **The shared mechanics the design reuses**: bombs already ship eight named verbs (kill, shove,
  pull, slow, disable, burn, destabilize, pin — `src/data/bombs.js`); the
  turret/ring output rules (`TURRET_RING_OUTPUT`) keep aimed skill priced; Swarm's Forge hero forms
  (Wrecking Ball, Pinball, Skewer, Sunlance, Ricochet Saw, Event Horizon — `src/data/swarmMods.js`)
  are already verb bends on existing guns.

The one bet of this page: **a weapon is a verb, and a verb is a change in the fight, not a number
going up.** The player names a build in one sentence (`01_THE_GAME.md` §4); the verb is that
sentence's first word.

## 1. One verb per weapon family

The §3.1 table already reads as verbs. This page names them, maps every shipped gun to one, and
says what is different in the player's hands. "The player feels" is written as a build sentence the
player can say out loud; "mass play" is how the verb talks to throw, ram and tumble.

| Verb | Family | Shipped guns (examples) | The player feels | Mass play |
|---|---|---|---|---|
| **Soak** | hose | `wpn_bank_stream_m`, `wpn_flak_turret_s`, `wpn_saucer_death_ray` | "I just hose them." Trigger held, heat feathered, no steering skill spent on kick. The ribbon, not the round, is the gun. | Kick is presentation-only (impulse 12/5 per light shot). It never moves a hull off its line; the fight stays where it was. A hose on a heavy hull is a wall of fire it stands in — mass is the counterplay, not the weapon's. |
| **Walk** | pew | `wpn_pulse_laser_s` (R5's pistol), `wpn_pulse_laser_m`, autocannons S/M, `unique_ironsong_ac`, `unique_mirrorjaw_pulse` | "I lay into them." Steady, competent damage at ~0.3 screen depths of walk-back per second (Pew band). Every gun in the kit raises the shove with the DPS, so the starter pistol visibly slides a light hull. | The walk is what a Rigger times against a throw: walk a light hull onto a rock line, then throw. Heavy hulls shrug the walk (mass law) — against them Pew is damage only, and the player learns to bring a Thump. |
| **Melt** | burn | `wpn_beam_laser_m`, `wpn_heavy_beam_l`, `wpn_incinerator_m`, plasma cannon/cone, `wpn_thermal_cooker`, `unique_veil_cutter`, `unique_lighthouse_heavy_beam`, `wpn_saucer_annihilator` | "Hold the beam on it and it melts." Continuous, patient, no kick at all (kick ceiling as Hose's ~none). The hull glows and sags; breaking contact is the skill (feathering, capacitor). | Melt ignores mass for damage but never moves anything — a melted Bruiser stays a Bruiser-sized obstacle. The Incinerator and Cooker already lean into heat; §2 makes their melt leave burn behind so it keeps paying after you look away. |
| **Spear** | needle | `wpn_railgun_m`, `wpn_siege_lance_l` | "One shot, and it passes through." High per-shot damage, through-and-pin: the railgun punches up to three hulls (`mod_piercing_core` 2) and staggers whatever survives. The player feels the recoil on the hull (`recoilImpulse`) and leads the target. | A spear that misses is spent force — the pause is the cost. A spear that hits a heavy reads as honest damage on plates (armorPierce 0.5). Against a rock line it is the cue: `rockKickDv` 70 makes the rock the second spear. |
| **Kick** | thump | `wpn_concussion_cannon_s` / `_m`, `wpn_mass_driver`, `tool_seismic_gong` | "One hit and he's across the room, through his friends." The payload is momentum: Concussion M's 1400 impulse moves a Wasp 0.91 screen depths in 2 s (B5 bar: ≥ 1). The direct DPS is deliberately low — the collision is the payoff. | This is the throw verb: `impulsePerHit ÷ target mass` is the whole gun. Light hulls become projectiles (and tumble — torque 60 spins the victim into the room); heavies shrug it (1400 ÷ 150 ≈ 9 wu/s, under tumbleDeltaV). Rocks take the same kick, class-scaled (`rockSizeClass`: small ×1.6, large ×0.2, huge ×0). |
| **Scatter** | boom | missile rack + Nestbreaker, `wpn_torpedo_l`, `wpn_singularity_mortar_m`, `wpn_micro_barrage_m`, `wpn_vector_mine_m`, `wpn_sticky_detonator`, `bomb_frag` | "The blast sorts the room out." Medium area damage, high radial kick. The pack scatters; missiles and submunitions chase it. §3.1 gives Boom no per-Wasp number — it is measured, not banded — because its verb is area, not duel. | Scatter rewrites the room's geometry for everyone, including you: a vector mine shoves the owner too (`dmg 0` is honest: the mine throws, it does not damage). Torpedo and mortar respect shielding and armour through the damage route; boom against a heavy turns into a thrown-body problem — the Bruiser you kick is now the weapon. |
| **Rewrite** | trick | `wpn_tumbler_m`, `wpn_snarl_s`, `wpn_gravity_well_m`, `wpn_rcs_disruptor_m`, `wpn_emp_disruptor_m`, `wpn_disc_launcher_m`, `wpn_glaive_s`, `wpn_debris_orbit_s`, `wpn_arc_caster`, `wpn_conductive_primer`, `tool_grav_anchor`, `tool_quantum_sympathy` | "The outcome isn't on the damage/kick axes." Trick carries none-or-little damage and a special outcome: catch, pull, steal steering, carom, return, ring, chain, link. Sub-verbs the player names out loud: **Catch** (Snarl pins two bodies), **Pull** (Tumbler sends them end-over-end into whatever is behind them; the Wellhead drags the whole fight), **Disable** (EMP routes all damage to subsystems and bypasses shields — the counter to shield-turtling; RCS steals the helm), **Carom** (Disc ricochets between hulls, Glaive hits on each pass), **Chain** (Arc Caster jumps two more hulls; Conductive Primer coats a body so shocks arc onward), **Link** (Grav Anchor spring-links two bodies into a collision; Quantum Sympathy shares the kick). | Rewrite is the mass verb family: every sub-verb changes what the bodies do to each other. The Tumbler's kill is the collision; the Anchor's is the contracted pair; the Primer's is the pack you bunch first (its own identity sentence: "Bunch them together before the payoff"). |
| **Shatter** | (boom/trick edge) | `wpn_sticky_detonator` (shrapnel split), `wpn_disc_launcher_m` hull ricochet, `wpn_thermal_cooker` fracture heat | "Break it into pieces and the pieces keep working." Shatter spends the same authored bounce budget on hull contacts a bank shot spends on stone (`hullRicochet`), then leaves a split payload where the edge is spent. | Shatter is mass transfer: one big body becomes many small ones, and small ones fear every hull. A shattered rock is cue-ball material at the small class (×1.6). |

**The cross-cutting verbs.** Three words the owner named cut across families and get named here so
the shops, the Forge and the hazards all speak one language: **Pierce** (the shared
`mod_piercing_core` rank — Railgun 2, Glaive 2, Skewer 3), **Pull** (the field kernel WELL's
coupling law — `FIELD_COUPLING` refMass 12, marked ×3 — shared by the Wellhead, the Singularity
Mortar's pull shell, the neutron slug `bomb_singularity`, and the PULL power), and **Chain** (the
shared hop rule and lineage proc budget — the Arc Coil, the Storm Lattice's `conductAlongGraph`,
the Arc Caster and the Primer all walk with it and no second rule exists). Two shop labels exist
today (`GUN_FAMILY_LABELS`: Stream, Pulse, Thermal, Piercer, Impact, Ordnance, Special). The design
keeps the seven families as the shop's spine and gives Trick's player-facing sub-verbs (Catch, Pull,
Disable, Carom, Chain, Link) as the identity sentences — `arsenalIdentity.js` already writes one
per gun, and the Forge's hero forms are the same idea at run scale. Nothing here needs a new family;
it needs the sentences and the shop to agree, which is a writing packet (REWRITE-1 below), not a
balance epoch.

**The Saucer** sits outside the shop on purpose: Death Ray is Hose/beam (continuous 220 dps,
turret-tracking all around, no steering) and Annihilator is Boom/burn (heavy splash plasma,
independent of movement). Its built-in equip is why the saucer plays like an alien wall, not a
gunner build — worth naming in its brief, not re-tuning.

**Bombs are the same language.** The eight bay payloads already map one-to-one onto the verbs:
kill (frag), Scatter with zero damage (concussion drum, now the SHOVE power's job), Pull (neutron
slug — the moving, decaying well), Slow (goo tar), Disable (static bomb, the EMP disruptor's
delivered cousin), Burn (thermite), Destabilize (havoc pod — the tumble is the payoff), Pin (ballast
slug — pinned ×6 mass, the counter-mobility verb). The bomb bay is the player's pocket verb list;
the hazards in §4 are the room's.

## 2. Fire first

The owner's sentence (26 row 19) is: "Debuffs like burning; a flamethrower / fire-AoE gun; weapon
variety as a rich vein." Fire is the cheapest richness the game owns: it needs no new physics, only
one new gun and the status layer §3 finishes. What follows is the fire weapon, the fire AoE, the
burning status worked out fully, the look, and what burning does to a thrown rock.

### 2.1 The flamethrower: paint the room with burn

One new gun, verb **Scorch**: `wpn_flamethrower_s`, size S, tier 2. Continuous (tracking hitscan,
like `wpn_thermal_cooker`), range 220, direct damage low (it is not the Burn family — no beam reads
"continuous cut" the way the Flamethrower must read "continuous paint"). Structure: a cone answered
by the existing `volley: { count, spreadDeg }` seam (the Plasma Cone already proves the cone read at
5 roots / 44° / 150 WU) with each live bolt carrying `statuses: [{ id: 'status_burning', stacks: 1 }]`
and `sustainedBurn: true` — the exact path `src/combat/statuses.js` already has a special case for:
a sustained burn refreshes one already-burning status rather than stacking at 60 Hz (it extends
`expiresTick`, keeps the periodic clock, original attribution and modifiers; a newly ignited hull
still takes the normal next-tick scheduler for its first application).

**Why sustained, not stacking:** a flamethrower at 60 ticks/s cannot stack 60 times a second. Burn
is already `stacking: { mode: 'stack', maxStacks: 3 }` with `durationTicks: 120` (2 s): held on a
hull, the cones tick it up to 3 stacks and then hold the clock; released, it decays in ~2 s. Each
stack ticks every 30 ticks (0.5 s) for the periodic packet `thermal: 4` (plus `heat: 1`) scaled by
stacks — so a fully-painted hull takes 24 thermal/s from its own fire, before anything else. That is
the flamethrower's joke and it is honest: it makes hulls pay for standing in it, and the direct bolt
damage stays low enough that a gunner still out-DPS it at range. Heat is the rhythm: a fat
`heatPerSec` with flamethrower dissipation so the trigger discipline is the same feathering the
starter pistol teaches.

**Spread.** Fire spreads through contact, not through the air: a burning body that touches another
(body contact in `collisionConsequences`) transfers 1 stack to the other, subject to the same
immunity and stacking rules. That is what makes a pack that bunched to fight you pay for bunching —
and it is what the Chain verb already does electrically; fire does it by touch. No air-splash: the
Flamethrower's cone and the Brazier's radius are the only ways fire paints at a distance (see §2.2).
**Stacks.** Cap 3 (as shipped). A fourth source refreshes duration, never a fourth stack. The cap
is the legibility: 3 stacks is the whole-body etch (§2.3), and a player can read "fully burning"
at a glance. **Ends.** Three ways, all already in the service: the clock runs out (2 s without
repaint — the burn goes out first at the edges, §2.3), the hull dies, or cold kills it — the
interaction added in §3 (`status_burning` + `status_cryo_lock` consume into steam, so the Cryo gun
and the Flamethrower are a two-gun build, not two random guns). Immunity: `thermal_immune` refuses
the paint (schedule and apply both refuse — `isStatusImmune` is checked twice because immunity can
arrive between queue and apply).

### 2.2 The fire AoE, and the burning rock

There are two fire AoEs worth building, and both reuse what exists:

- **The shell that bursts into fire** (the grown-up of the Mortar): lob a shell that lands and runs
  a brief **thermal field** for ~2 s before it pops. `src/systems/fields.js` already owns
  `applyThermalFields` / `thermalPointCooled` and a burn/coolant mark vocabulary
  (`thermalMarkCue`); the shell's field paints `status_burning` on every hull whose centre the field
  contains, refreshes at the sustained rate, then detonates as Boom. The player sentence: "the
  room slides inward, then it bursts" (the Mortar's own swarmReason) — with fire, the knot stays
  lit while you line up the pop.
- **The brazier that stays lit** (§4): the towable version of the same field, carried.

**A burning rock you throw.** Statuses are per-body, not per-ship: `schedule` takes any entity with
a runtime, so a rock can burn. Two pieces make it playable. First, the Flamer paints rocks in its
cone and the Brazier paints whatever is in its radius — so the player can set a rock alight and then
throw it. Second, the burn on a rock reads correctly (§2.3) and the thrown rock is *still burning
when it lands* — the impulse kernel moves it, the status never wrote its velocity (statuses never
write velocity; goo's slow is mass-scale, and §3 keeps that law). The kill pays as a room kill (a
kill by the room pays more than a kill by a bullet — `03_COMBAT.md` §3.2). This is the owner's
"the room is a weapon" law at its cheapest: no new body, no new force, one status on a rock that
already flew. Contrast with the Shove bomb's drum: the drum waits for the throw; the burning rock
throws itself on fire first. The Fractured rock is the other natural pair: a Thermal Cooker at full
heat fractures rock (`fractureHeat 48` in `EMERGENT_TUNING`) — fracture plus a hot ride down the
Lane line is one Rigger build eating the whole §1 table.

### 2.3 How burning reads on a body (seam flames, VANQUISH-1's grammar)

VANQUISH-1 established the fire look: flame starts at the breach, never as a free-floating ball;
long narrow tongues shear out of **opposite seams** and inherit the wreck's velocity; capital hulls
fail along **several** seams (3–5) before the main rupture. Burning is the same grammar at 1×:

- **1 stack — one seam breathing.** A single tongue works out of one hull seam (the foundry hulls
  are already ribbed; the seams are the manufactured lines). It flickers on the periodic tick (every
  0.5 s), so the burn has a heartbeat the player can read at chase distance.
- **2 stacks — both seams.** The opposite seam lights too, and the tongues shear the way VANQUISH
  does. This is the "alight" read.
- **3 stacks — the hull etched.** The full seam runs glow, the tongue line is continuous along the
  hull. This is the "fully burning" read, and it is also the state that sprays heat into neighbours
  via `heat: 1` per tick.

Three rules keep it honest. No full-body orange halo and no ring around the ship (the owner's
no-rings ruling, 01 §6 — fire lives on the seams). The flames inherit the body's velocity, so a
burning rock's trail is a burning tongue, not a wake — a thrown burning rock reads as a comet with a
source. The effect is cosmetic (`statuses.advance` runs the periodic clock for damage; the tongues
read the same `stacks` count) — switch effects off and the burn still ticks exactly where the
picture said. The same module should render the tongues and VANQUISH's breach fire; one fire
vocabulary, two intensities. The Neon 3D seat owns the tongue shape (§6); the class, the anchor
(seam position is deterministic by `(entity id, tick)` — never a roll, the same hash the Arc Coil's
storm arcs use), and the intensity steps ship with the code seat.

## 3. A real status layer

### 3.1 One owner, one door, one table

The layer already has the right bones; what it lacks is writers and one new row. The owner is
`src/combat/statuses.js` (`createStatusService`: `schedule` / `advance` / `clear`), the table is
`STATUS_DEFS` in `src/data/combatDefs.js`, and the **only door** is the `statuses` array on a
damage packet routed through the combat kernel (`src/combat/damage.js` lines 357/571 call
`statusService.schedule`). Fields already call `clear` for polarity cancels
(`cancelConsumeWithPartners` in `src/systems/fields.js`). That is the layer: weapons, bombs,
hazards and powers do not write statuses; they send packets that carry statuses. A hazard that
"applies burn" should build a `scalarHitToDamagePacket` with a statuses payload and hand it to
`kernel.routeDamage` — the Arc Coil already proves the packet path (`src/systems/hazardTotems.js`
`discharge`); burning is the same packet with a statuses row.

| Status | Shipped? | Stacking | Clock | Effect (through the game's existing read paths) |
|---|---|---|---|---|
| `status_burning` | yes | `stack` ×3 | 120 ticks (2 s) per light/refresh; periodic every 30 ticks: `thermal 4` + `heat 1` × stacks | The fire status of §2. Immune to `thermal_immune`. |
| `status_ionized` | yes | `refresh` ×3 | 90 ticks (1.5 s) | Capacitor regen ×0.70 (`capRegen`). The shock-adjacent: EMP damage already layers it. |
| `status_goo` | yes | `stack` ×3 | 240 ticks (4 s); periodic: `kinetic 3` | The slowed status today: movement ×0.72 and `massScale 1.8` per stack (thrust degrades, momentum is preserved — the hull wallows, never teleports slow). Immune to nothing — it is the tar, and the tar always sticks. |
| `status_pinned` / `status_unmoored` | yes | `refresh` ×1 | 90 ticks (1.5 s) | `massScale` ×6 / ×0.3 through the physics-response pipeline (a Well makes you expensive to accelerate; a Repulsor makes you throwable). They consume each other (polarity cancel). |
| `status_tumbling` | yes | `refresh` ×1 | 360 ticks (6 s) | Owns the tumble fact: dash/tether/weapon verbs locked (`blockedActionTags`), RCS recovery fights it (§1 TUMBLE-ANIM-1). A tumbling hull is a bowling ball. |
| `status_scrambled` | yes | `refresh` ×1 | 75 ticks (1.25 s) | Sensor dark. Made by ionized + overheated meeting (existing interaction — keep). |
| `status_overheated` | yes | `refresh` ×1 | 60 ticks (1 s) | Weapon/burst locked, dissipation ×0.35. The flame path's self-price. |
| `status_cryo_lock` | yes | `refresh` ×3 | 90 ticks (1.5 s) | The slowed status' cold half: the helm reads stacks through `cryoLockControlScale`. §3.3 reconciles it with goo's multiplier. |
| `status_gravity_marked` | yes | `refresh` ×1 | 360 ticks (6 s) | Field coupling ×3 (`fieldCoupling`) — the setup verb every Pull wants on its target. |
| `status_momentum_sink` | yes | `replace` ×1 | 240 ticks (4 s) | The latch the bungee reads. |
| `status_shock` | **new** | `refresh` ×2 | 45 ticks (0.75 s) | The Chain verb's paint: movement ×0.85 + capacitor regen ×0.50 while shocked, and one **`heat: 2`** tick on application (the arc cooks). Arc Caster, Conductive Primer and the Arc Coil's charged discharge apply it; the Bomb `bomb_emp` swaps its `status_ionized` for shock so the bay's disable verb and the guns' disable verb are one verb. Immune to `electronic_immune`. |
| `status_radiation` | **new** | `refresh` ×1 | 240 ticks (4 s) while refreshed by the source; no stack | The Radiation hazard's (§4) status: periodic `phase 2` (no shield, no armour — the phase channel is what radiation *is* in this damage model) every 30 ticks, sensor blanked (`capabilities: { sensor: false }`) while inside the source. No stacks because radiation is a place, not a pile: leave the place and it ends. Radiation is physical, not electronic: its immune tag is `phase_immune` only, which nothing ships today (a deliberate gap for a later hull). |
| `status_slowed` | **reconciled** | — | — | Not a new id: the design names **cryo_lock the slowed status** and moves its helm scale into the table as `effects: { multipliers: { movement: 0.8 } }`, written from the same hand as goo. Today the scale lives in the helm read (`cryoLockControlScale`) and the table says `effects: {}`; §3.3 keeps both reads in one place so the status table is the whole truth. The shipped id never changes (saves carry `status_cryo_lock`). |

**Stacking, ticks, durations, immunities (the rules, stated once).**
- Four stacking modes, all shipped: `stack` (add, capped — burning, goo), `refresh` (take the
  higher stacks, reset the clock — ionized, pinned, tumbling…), `replace` (overwrite — momentum
  sink), `ignore` (first writer wins). New rows must pick one and say why: shock is `refresh ×2`
  because a second arc re-jolts rather than doubling the jolt; radiation is `refresh ×1` because the
  source owns the clock.
- One clock per status, shared by all writers: `advance` walks periodic ticks while `nextPeriodicTick <=
  tick && expiresTick > nextPeriodicTick`, routes through `routeDamage` with `statusPeriodic: true`
  (attribution stays with the stack's attacker), and parks the clock when the body is destroyed —
  time spent dead never catches up as a burst. A rejected packet still advances the clock (no spin).
- Immunities are `immunityTags` on the status checked against the body's runtime tags, at schedule
  **and** at apply (the re-check exists because immunity can arrive between queue and apply — a
  shield dropped mid-flight between the two checks must win). New statuses must name their immune
  tag and ship at least one holder or say the tag is a deliberate gap.
- `clear` is a writer too: every duration end emits `combat:statusExpired` with the status's `data`
  riding the receipt, because owners hang end-of-life work there (tumble's stabilization). A new
  status that needs an end-beat (shock's shake, radiation's fade) hangs it on that event, not on
  presentation.

### 3.2 How it reads on the body

One visual per status, localized on the surface the force touches. The `cueId` (`combat.status.*`)
is emitted on `combat:statusApplied` and is the whole presentation contract — render keys off it and
sim never draws. The owner rules forbid rings around ships and flat sprites pasted over bodies
(01 §6–7), so:

- **Burning:** seam tongues (§2.3), intensity = stacks.
- **Shock:** a tight white-blue spark run along one hull seam, once per application, plus a 2-tick
  jitter of the running lights while active. The coil's bolt and the run are the same source; the
  player reads "the arc is still on it."
- **Radiation:** the hull goes quiet — damage lights dim, then a green-white speckle that only shows
  inside the source radius (the speckle is the source's field, not the status's; the status only
  darkens). Leaving the radius ends the speckle before the status does, so the player learns the
  place, not the number.
- **Slowed (cryo):** frost edging on the leading surfaces, speed-scaled; goo is the same read in
  amber gel smear. Two slows, two pictures, one word — "leave it alone."
- **Pinned / unmoored:** the massScale write itself is the look (a pinned hull visibly resists the
  push that would move a lighter one; a bar of faint blue drift sells unmoored). No glyph needed.

### 3.3 Writers: weapons, hazards, powers — all through one door

- **Weapons** already do it: `statuses: [{ id, stacks, durationTicks }]` on the def, riding the hit
  packet (Incinerator, Gravity Marker, Momentum Sink). The new guns add rows, not seams.
- **Bombs** already do it the same way (`statuses: [...]` on the def; `bomb_goo` → `status_goo ×2`,
  `bomb_thermite` → `status_burning ×2`, `bomb_scrambler` → `status_tumbling`, `bomb_anchor` →
  `status_pinned`, `bomb_emp` → `status_ionized` → shock). The shock swap is their only change.
- **Hazards** follow the Arc Coil's packet pattern (§3.1): build the packet, route it, the door
  applies the status, the damage, and the attribution in one step. The Brazier's radius-paint uses
  the same packet per body per refresh (rate-limited to once per periodic beat per body, tracked by
  the hazard owner, no per-tick allocation).
- **Powers** join by the same door: Pin applies `status_pinned` on the nail; Pull's mark applies
  `status_gravity_marked` (already does — `_pullMarkLockedTarget`). The rule is symmetric: anything
  that wants a status earns it a def row + a packet, and inherits stacking, ticks, immunity and
  determinism for free. No status may be written by direct field write anywhere (the tumbling
  owner's `blockedActionTags` is the one deliberate exception — it publishes through the status, so
  the exception is the status itself).

**Determinism (the non-negotiables, from the service as shipped).** Sim time and tick only; no rng,
no wall clock. Order is sorted: statuses advance in `Object.keys(statuses).sort()` order and pending
queue in `(applyTick, seq)` order, so a body carrying burn + shock resolves identically every run.
Ids and lineage ids are explicit (`hazard:${coil.id}:${tick}` is the pattern). Expiry uses `> tick`
(live), periodic uses `<= tick` with the `expiresTick > nextPeriodicTick` guard so a dying tick never
fires a periodic. The simulation's golden (`npm run check:sim`) must not move under a flag-off packet;
a packet whose point is the status table re-records it and says so, per `AGENTS.md`.

## 4. Towable hazards as a family

The owner's sentence (26 rows 25, 28): "Towable hazards ('totems'): objects with a power around
them — swirling electricity, a neutron-star chunk that sucks things in, fire, radiation, a shield
bubble — that you latch and tow, so wherever it goes behind me is mayhem." HAZARD-TOW-1 built the
owner and the first kind. The design constraint it proved is the one §4 is written under: **a towed
object just 'coming along for the ride' is not towing** (26 row 27) — what you tow has weight, a job
or a power. The Arc Coil has all three (62 t, and a charged chain). Each kind below must pass the
same three tests, and each one deliberately reuses a shipped kernel rather than inventing a force.

**The owner, restated (one writer each).** `src/systems/hazardTotems.js` owns the roster, clocks,
mode edges and posting; the physics owner moves every body; the tether owns latching; damage goes
through `kernel.routeDamage`; shoves through `queuePhysicsImpulse`; the chain through the shared hop
rule and lineage budget. A new kind is one row in `src/data/hazardTotems.js` plus one effect
function in the same module — the module never branches on the kind's name (that is the packet's
rule and §4 keeps it). All kinds live behind the same `HAZARD_TOTEMS_DEFAULT_ON` ship decision, so a
kind that is not ready is a kind not spawned, and flag-off identity (no entity, no rng draw, no id
shift) must hold for every kind, tested the way `test/hazard-tow-1.test.mjs` tests the coil.

| Kind (verb) | What it is | Dormant (nobody holds it) | Towed (on your line) | Counterplay |
|---|---|---|---|---|
| **Arc Coil** (electricity) — shipped | A squat copper-wound drum, 62 t, r 24. | Trap + landmark: one target inside 120 WU zapped every 1.2 s (30 dmg, shove 26 WU/s). The crawl of arcs on its skin is the telegraph. | Long reach 280 WU, 0.5 s cadence, up to 6 in-ring strikes at once then 2 paid hops beyond the ring (110 dmg, shove 46 WU/s). It trails ~100 WU behind the ship, so the ring sits over the chasers. 2 s hot after release. | It never hurts the pilot, wingmen or neutrals, and it cannot be destroyed — the counterplay is the pilot's own line: let it go, or tow it into a wall. The pack ignores it today; a later pass may make the pack fear its reach (a real risk to take home enabled, not filed). |
| **Gravity Core** (the neutron-star chunk) — data row `gravity` | A dense hot slug, 48 t, r 20, built as the **field kernel's WELL riding a towable body**. | A weak, honest well: strength ~60 (¼ of the PULL well's 240), radius 120, gathering loose debris and wrecks toward it. A landmark that tells the pack where the weight is. It never pulls the pilot. | Full strength 240, radius 190, the shipped convergence: radial term + velocity term cancel at 45 WU/s regardless of mass or position. Light hulls climb in; `FIELD_COUPLING` (refMass 12) keeps heavies shrugging; a marked target grips 3×. Like the Gravity Wellhead it **does not know friend from mass** — the owner is pulled too, and the pilot must fly the weakness (tow it off your nose line or accept the drag). The crush is collateral of the clump (grind-primed hulls get handed to the chain owner per `WELL_GRIND`), never an invisible damage bonus. | It has real hull hp (unlike the coil's indestructible 100 000 — the well emitter's 42 is the bar), so it can be shot dead — by anyone, friendly fire included. Mass is the second counterplay: a heavy tow drags you (a 48-tonne towed body at 135 WU/s is the measured cost), so towing the core is towing a second sun you must fit through the same doors. |
| **Fire Brazier** (fire) — data row `brazier` | A vented ceramic burner, 44 t, r 22. Its structure is the §2.2 thermal field, carried: it paints `status_burning` with `sustainedBurn` on every hull in its radius on the periodic beat. | A scorch patch: it paints burn on anything resting in its small radius (60 WU) and leaves a burn mark, no direct damage — the bonfire a fighter is lured onto. | Hot radius 150, repaint every 0.5 s, rocks and hulls alike (§2.2's burning rock), never friendly to the pilot but never hurting them — it paints hostiles only, the same candidate rule the coil uses (`hazardTargetCandidates`). Burn spread by contact (§2.1) then does the rest; the brazier is the match, not the forest fire. | Range is the counterplay: 150 WU is inside the fight, so the brazier is only worth towing if the pack comes to you. It overheats like a gun (the same heat meter, the same feathering): hold the fight in it too long and it vents dark for a beat. Drop it, and the patch is all that is left. |
| **Radiation Source** (radiation) — data row `radiation` | A shielded emitter canister, 40 t, r 20. Applies `status_radiation` (§3) to every hull in its radius on the periodic beat — phase-channel ticks, sensor blanking, no stacks, no cleanse. | A hazard field: a green-white dome, radius 110, that everyone — pilot, escorts, neutrals — must fly around (the haul contract already reads "shelter on the east side of rocks"; the dome is the shelter's opposite). | Radius 170, the same status refreshed at 0.5 s intervals, and the same no-friends rule in a harder form: **it does not exclude the carrier**. Radiation is omnidirectional; the pilot towing it eats the same ticks as the pack, because the deal is altitude for exposure. That is its price and its readability: you watch your own sensor go blank before theirs does. | Distance, literally: everything you want protected stays outside 170 WU, which is outside the fight. The pilot's counterplay is the same as the pack's — fly the source behind your enemies, not beside your escorts — plus the usual one (it has real hull hp and can be shot dead, by the pack if they are smart). Bosses take a share, the coil's `bossShare` pattern (0.35), so a Dreadnought outlasts it. |
| **Shield Bell** (a shield bubble) — data row `bell` | A folded pylon-projector on a towable body: it borrows the pylon shield code (`src/combat/pylonShieldQuery.js` geometry/eligibility + `src/data/shieldPylons.js` economy) and stands it as a **bubble around the body** instead of a panel between two endpoints. | A small, polite bubble: radius 70, capacity regen at the pylon's `regenPerS` (14 SP/s), blocking hostile hulls and shots the way a panel does — the owner and allies pass, hostiles stop at the first real intersection, and the energy the panel absorbs is the stopped body's kinetic energy (a ram it cannot afford overloads the pair and the residual carries through). | Radius 140 riding the line: the bubble protects the tow, the ship it trails behind, and any fight the pilot keeps inside it. Capacity trades against radius the way the pylon's trades against span (`capacitySpanFloor` 0.55). The bell is not a weapon — it is the proof that a towable hazard need not be a trap; it is the only kind whose mayhem is absence of mayhem. | EMP is the bell's named counter: `subsystemShare 1.0` + `shieldBypass 1.0` means the EMP disruptor couples straight through it (the shield-bypass is why the EMP gun exists — §1 Rewrite/Disable). The second counterplay is geometry: a bubble on the tow lures the pack onto your own back. A full bell forces a stand-off you must either love or shoot out of. |

**Shared laws, so the family reads as one family.**
- **One body, one verb.** Every kind is a `prop` with real authored mass on the Line (`masslineTetherable`,
  `throwable`, `combat_profile_tether_anchor`), so every one can be thrown, not just towed. A thrown
  hazard keeps its verb (the coil still discharges; the bell still blocks) — throwing a hazard is an
  attack, not a discard.
- **Mode edges are events, not reads.** `hazard:totemMode` (dormant/charged), `hazard:arcDischarge`
  (committed walk, sim coordinates), `hazard:totemHum` (loop on/off) — a new kind adds its effect
  event, never a poll. Render and audio never feed back into sim.
- **The same damage table shape.** Per-body damage through the route, boss share, mass-capped shove,
  and the kill attribution to the pilot standing behind the line only while the kind is towed (the
  coil's law: dormant kills are the room's, towed kills are yours). Radiation takes no boss share of
  its ticks (a place, not a bolt) but does take the boss's geometry (leaving the radius is the out).
- **Dormant is a trap, towed is a weapon.** The single design rule that keeps five kinds legible: a
  kind left alone must do one small honest thing in a small radius on a slow clock; latched by the
  pilot it does an outsized thing in a wide radius on a fast clock, and only while latched (plus the
  coil's 2 s hot afterglow, kept as the shared constant `hotS`).

## 5. Combos: tow two together to make a different effect

The owner's ask (26 row 26) is deliberately small: "some way to combine things together to make a
different effect" — the example given is towing two together. The design below makes the cheapest
honest version of that: **the combo is the two verbs running on the same bodies at the same time,
plus one joint payoff neither has alone.** No fusion, no new body, no recipe to memorise. If the
two hazards are not both live on the fight, there is no combo.

### 5.1 The table

| Pair | Name the player says | The joint payoff |
|---|---|---|
| **Arc Coil + Gravity Core** | **Lightning Ball** | The core pulls the pack into the coil's reach; the coil chains through the clump. Pull positions, chain punishes position — five hulls the core gathered take six strikes and two hops that would have needed a whole patrol to find. The bolt arcs are drawn from the core's centre, so the ball is visible as one object: a knot of dragged hulls with lightning running through it. |
| **Fire Brazier + Gravity Core** | **Fire Vortex** | The core gathers, the brazier paints the gathered. Burning hulls in the vortex touch each other, so contact spread (§2.1) does the colossal cheap thing: every 0.5 s the vortex re-paints to 3 stacks and the clump is an etched mass the pilot shoots like one target. |
| **Radiation Source + Gravity Core** | **Hot Heart** | The core crushes the clump (grind priming, `WELL_GRIND`) while the source ticks it in phase. A primed, irradiated, pinned-seeming clump takes the crush ticks, the radiation ticks and the pile-up damage at once — the heart is the room's most expensive volume. |
| **Shield Bell + Arc Coil** | **Storm Wall** | The coil discharges from inside the bubble, and the bubble's blocking now covers the coil's own bolt-origin against return fire: the pilot keeps the bell's radius between their hull and the pack's guns, and the coil works the pack from inside the only safe volume in the room. The bell and the coil ride the same line (two hazards, one latch order — the pilot tows the coil first and the bell trails). |
| **Fire Brazier + Radiation Source** | **Sterile Burn** | Both paints at once: the hull needs `thermal_immune` *and* `phase_immune` to be clean, and nothing ships either today. The Sterile Burn is the two-status immunities argument: a hull that resists one still takes the other, so the pair is the enemy-hard answer — and the player's hint that a `phase_immune` hull is overdue (§3). |

### 5.2 How a combo is triggered (physically, never by key)

The trigger is the same law both hazards already live under: **two live hazards whose volumes
overlap**. Concretely, the hazard owner checks each pair of live kinds once per periodic beat (0.5 s,
the same beat the Brazier repaints at — no per-tick scan, no allocation) for `fieldContainsPoint` of
each other's centre, or for body contact between the two props. Overlap is the trigger; the combo
arms after one clean beat of overlap (the 0.5 s *is* the arming, the same as a field's bounded
lifetime) and pays out continuously while the overlap holds. Either body released, either body dead,
or the overlap broken — the combo ends on the next beat, and the end is one event, not a settle.

Two deliberate exclusions keep this legible (and keep the owner's no-pinball law, 01 §7: "No chain
reactions the player did not start"):

1. **A combo never free-runs.** It only fires while the pair overlaps. Two idle hazards in one room
   do not combine across it; a combo can never propagate — a Lightning Ball cannot chain *into* a
   Fire Vortex and keep going. The player started it by towing the two together, and the player can
   stop it by pulling them apart.
2. **One combo per pair, at most two live combos room-wide.** The pilot towing three hazards has
   three overlapping pairs and two combo slots. The slots go to the pairs with the smallest stable
   sort key (the same `(kind id, spot id)` determinism the placement walk already uses), so the
   third pair visibly stays two hazards. Two is enough for a fight to read ("the Ball" and "the
   Vortex") and few enough that a room never becomes a soup of joint payoffs.

### 5.3 Why it stays legible

Three reasons, in the order a player encounters them. **The pair, then the payoff:** the two bodies
are both on screen, dragging the same fight, before anything joints — the combo explains itself
physically (watch the knot gather, then the lightning runs through it). **One name, spoken at the
moment:** the combo's name appears as a teaching-lane card the first time a pair arms ("Lightning
Ball — the core pulls, the coil chains"), the same lane the coil's card uses, and the joint effect
carries both parents' colours (cyan pull lines inside blue-white arcs; the vortex is the brazier's
tongues drawn on hulls the core is dragging). **The two verbs are still separable:** pull is still
pull and chain is still chain — the combo removes nothing and hides nothing, it only borrows the
other hazard's positioning. If a combo ever needs a third colour or a new glyph to read, it is not a
payoff any more and does not ship.

## 6. Build order and sizing

Smallest playable slice first. Every packet keeps the Arc Coil precedent: a new kind or row lands
behind `HAZARD_TOTEMS_DEFAULT_ON` (or an equivalent ship decision for a weapon), flag-off identity
holds (no entity, no rng draw, no id shift, `npm run check:sim` unmoved), and a packet whose point
is a simulation change re-records the golden in the same change and says so. "3D seat" means the
Neon 3D/animation lane; "code seat" means a sim + render-wiring seat. The lead splits and lands;
this page only sizes.

| # | Packet | Smallest playable slice | Files | Checks | Risk | Seat |
|---|---|---|---|---|---|---|
| 1 | **FIRE-1 — the Flamethrower** | One gun (`wpn_flamethrower_s`, §2.1) that paints `status_burning` with `sustainedBurn` and reads seam tongues at 1–3 stacks. The player can buy it, hold it on a hull, see the etch, and throw a burning rock. | `src/data/weapons.js` (row + `gunFamilies.js` map + `arsenalIdentity.js` sentence), `src/render/vfx/` (seam-tongue module, reusing VANQUISH's breach-fire texture), `test/` (stack/refresh/immunity pins). | Focused test: painted hull at 3 stacks takes 24 thermal/s; release → burn ends in 2 s; `thermal_immune` refuses; rock burns and its thrown kill pays as a room kill. `check:sim` unmoved (flag-off). One look at a captured frame (burn on a rock). | Low. The sustained-burn seam and the cone seam both exist; the risk is the tongue read, which is why the packet's last line is a frame, not a test. | **Code seat.** The tongue *shape* (a long narrow triangle, not a sprite) is Neon polish (§6 row 8) and must not block this packet — ship the class and the steps, shape after. |
| 2 | **STATUS-1 — shock + radiation + the slowed table** | Two new rows (`status_shock`, `status_radiation`, §3.1), the cryo/goo movement reconcile, and the bomb EMP swap. No new gun. | `src/data/combatDefs.js` (rows + `bomb_emp` statuses swap), `src/render/vfx/` cues (spark run, quiet-hull dim — no new materials), `test/` (stacking modes, immunity double-check, no-catch-up burst, sorted order). | Focused tests: shock on a charged coil discharge; radiation ticks phase through shields and stops on exit; cryo slow reconciled with helm read. `check:sim` re-recorded **in this change** (the table changed — the golden moves on purpose and the commit says so). | Medium. The golden move must be owned deliberately, and the bomb swap changes `bomb_emp`'s delivered behaviour (ionized → shock: same regen cut, plus movement + heat — pin the delta in the test message). | **Code seat.** |
| 3 | **TOW-2 — the Gravity Core** | One data row (`gravity`) + one effect function: the shipped WELL, carried. Dormant gathers debris; towed gathers the pack, pilot included. | `src/data/hazardTotems.js` (row + spot), `src/systems/hazardTotems.js` (effect fn + placement), `src/render/vfx/` (core body mesh — no new materials), `test/hazard-tow-1.test.mjs` extended (flag-off identity, latch, pull-in, pilot pulled too, kill attribution). | Tow a Wasp into the core headless: it converges at 45 WU/s; a Bastion shrugs (coupling); a marked target converges 3×. `check:sim` unmoved flag-off. One frame of the core body. | Medium. The WELL's convergence and coupling are shipped and golden-pinned; the risk is a core that pulls the pilot into the same knot it pulls the pack into — the owner must fly it, which is the feature (the Wellhead's law, quoted). | **Code seat** for the slice; the core's body mesh (a neutron slug, the VFX already has `gyro-neutron-slug`) is row 8. |
| 4 | **TOW-3 — the Fire Brazier** | One data row (`brazier`) + the §2.2 paint. Needs FIRE-1's burn path (hence order). | `src/data/hazardTotems.js`, `src/systems/hazardTotems.js`, `src/render/vfx/` (burner body + radius read on the deck, the coil's ring pattern), `test/` (paint rate, pool per beat, rock paint, hostile-only candidates). | A towed brazier etches a held hull to 3 stacks in 0.5 s; a dropped brazier leaves only the patch; heat vent beat observable. `check:sim` unmoved flag-off. One frame. | Low — it is the coil's packet with a statuses payload instead of damage. Risk is over-painting (rate-limit to the periodic beat). | **Code seat**; burner body is row 8. |
| 5 | **TOW-4 — the Shield Bell** | One data row (`bell`) + the pylon bubble (§4). | `src/data/hazardTotems.js`, `src/systems/hazardTotems.js`, `src/combat/pylonShieldQuery.js` (bubble wrapper — the panel query is the column, the radius is the read), `src/render/vfx/`, `test/` (hostile stopped, ally passes, EMP bypass, ram energy, regen). | Hostile round stops at the bell, EMP couples through, a ram it cannot afford carries residual through (the pylon law, pinned). `check:sim` unmoved flag-off. One frame of the bubble over the tow. | Medium. The bell is a new *shape* (bubble, not panel) on shipped energy law; the panel code must not be copied into a second owner — the wrapper lives in the query module (§4 shared laws). | **Code seat**; bell body is row 8. |
| 6 | **TOW-5 — the Radiation Source** | One data row (`radiation`) + `status_radiation` from STATUS-1. | `src/data/hazardTotems.js`, `src/systems/hazardTotems.js`, `src/render/vfx/` (dome + speckle), `test/` (ticks through shields, no exclusion for the carrier, sensor blank, exit ends). | Pilot towing it blanks own sensors before the pack's (the price is observable). `check:sim` unmoved flag-off. One frame. | Low. Risk is players towing it into escorts and calling it friendly fire — the packet's teach card must say "it does not know friend from mass" the way the Wellhead's identity does. | **Code seat**; dome look is row 8. |
| 7 | **COMBO-1 — Lightning Ball + Fire Vortex** | The pair check (0.5 s overlap beat, max 2 slots, no propagation) + the first two payoffs (§5.1). Two pairs prove the seam better than five. | `src/systems/hazardTotems.js` (pair check + `hazard:combo` event), `src/data/hazardTotems.js` (pair table), `src/render/vfx/` (joint colour carry + teach card), `test/` (arms after one beat, ends on separation, no free-run, third pair stays two hazards). | Tow coil+core into a held knot headless: one discharge, 6 strikes + hops through the gathered. Separation ends it the next beat. `check:sim` unmoved flag-off. One frame of the Ball. | Medium. The slot rule and the no-propagation rule are the whole packet; the payoff is borrowed positioning, so the sim risk is low and the legibility risk is high — hence a frame, not just a test. | **Code seat**; joint look (bolt origin at the core) is row 8. |
| 8 | **LOOK-1 — the 3D seat's pass (Neon)** | Everything marked 3D: seam-tongue shape (FIRE-1), the core/brazier/bell/radiation bodies (TOW-2…5), the combo joint look (COMBO-1). One packet per body if the seat wants it, not one packet for all of them. | `src/render/` bodies + materials; no sim files. | One lookbook per body in the hazard-tow style (close + fight zoom), before the veil in the loading pattern (`programsOnGlass = 0`). | Low for sim (no sim files touched). The risk is a body that reads as a stand-in in the census (HAZARD-TOW-1's bar: "never undrawn, never a stand-in") — the check is the body census, not a screenshot alone. | **Neon (3D) seat.** Nothing here blocks rows 1–7: each code packet ships behind its flag with the class, the anchor and the steps correct, and the look lands after — the same way the coil's storm look landed in continue #2. |

**Deliberately not in the order.** No new family table (FIRE-1 is a Burn gun with a cone, not a
ninth family — the curve does not need it). No `phase_immune` hull (the gap is named; a hull that
resists radiation is a ship-roster packet, not a hazard packet). No enemy-fearing-hazards (the coil
receipt left it open; it belongs to the AI seat when the pack's opinion of hazards becomes a doctrine,
not a hazard row). No writing packet for the shops (REWRITE-1 — the sentences §1 assigns are the
spec; a seat with the pen does it in an afternoon once the verbs are agreed).

**What this page is not.** It is not a balance epoch: every number it quotes is either shipped
(`FIELD_COUPLING`, `WELL_GRIND`, the burn packet's `thermal 4`/`heat 1`, the pylon's `capacity
620`/`regenPerS 14`, the coil's charged table) or proposed as a row nobody has tuned yet (the new
kinds' dormant/towed numbers are design starts for the packet's own measurement, the way the coil's
charged 110/46 was tuned by measurement on the real route). A packet that disagrees with this page's
numbers after measuring is a better packet; a packet that adds a second status owner or a second hop
rule is not.




**Powers speak it too.** Pull is the Well verb aimed (WELL force at the cursor), Shove is Scatter
without the splash, Pin is the nail whose hold writes through the status service (§3), Bomb is the
sticky charge's payoff, Rig is the snowplow that gathers rocks into the same avalanche the Juggernaut
throws by hand. A bomb and a power should never be two systems for one verb.
