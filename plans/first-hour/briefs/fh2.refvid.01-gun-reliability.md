# Keep ordinary player guns firing in both modes

`fh2-refvid-01-gun-reliability` · PLAY-AIM · guns · [Build map](../../../build_map.md#flight-and-combat-decisions)

**Owner decision.** No heat interruption on player guns. Keep power cooldowns. The exception table below specifies the design boundary for the replacement. See [02](fh2.refvid.02-starter-guns.md) for proposed tuning.

**Review of Ember's draft.** The projectile branch uses the player plus a non-missile check. That can waive special deployment costs. Replace this shortcut with the eligibility rule below. Check the separate beam, cone and utility paths and the ion roll on a mixed loadout. Clearing a stale vent must leave an unrelated lock, reload or active field intact. An old HUD reference to a deleted gauge is a stale dependency, never a reason to restore the gauge.

**Files:** `src/systems/weapons.js`, `src/data/weapons.js`, `src/data/swarmMods.js`, `src/data/modules.js`, `src/data/pilotTree.js`, `src/systems/ships.js` **Lane:** sim

**Check in play.** Hold through zero capacitor, ionization, a view reversal and a target death. Load an old hot mount.

## 02  A gun you can lean on

**Player promise.** In ordinary flight, a working, manually fired direct weapon fires on its next due shot for as long as the player holds fire. They can miss, shoot a wall, outrun the effective range or choose the wrong weapon. The gun never silently decides they have been enjoying themselves for long enough.

### The rules by weapon

| Category | Examples and exact treatment |
| --- | --- |
| Ordinary direct fire | Pulse lasers, autocannons, Bank Stream, concussion cannons, flamethrower, plasma cannon and cone, railgun, Siege Lance, Disc Launcher, Glaive and ordinary sustained combat beams. Remove player heat, forced vent, capacitor spend and random ion misfires. Keep shot interval, charge wind-up if authored, recoil, range, collision, spread and weapon-specific results. Unique copies inherit the base rule. |
| Directed utility shots | Webcaster, EMP, Gravity Marker, Momentum Sink, Inertial Shunt, RCS Disruptor and Tumbler. Apply the same resource rule to a direct shot. Preserve each device's own sequence, including a pending release, trigger edge or second-stage effect. Repeated fire cannot manufacture multiple simultaneous copies of a one-at-a-time effect. |
| Turrets | A manually commanded direct turret uses the ordinary resource rule. Preserve the physical rotation limit and intercept behaviour. Independent point defence keeps its interception interval and conditions. An idle automatic turret cannot silence the player's fixed gun. |
| Guided ordnance | Missile Rack, Nestbreaker, Micro-missile Barrage, Torpedo. Remove heat. Retain existing lock, range, launch interval and energy rules. Losing a lock affects only that launcher. Preserve multiple-missile behaviour. |
| Deployments and special fields | Vector Mine, Gravity Wellhead, Debris Orbit and Singularity Mortar. Remove combat gun heat. Keep authored deployment, active-object, energy, detonation and special release rules. No newly introduced ammunition or reload timer. |
| Separate equipment | Mining tools, the Line, boost, powers, industrial machines, ambient hazards, ship status effects unrelated to firing, enemy guns and scripted boss vulnerabilities keep their own rules. An enemy using a player weapon model retains enemy balance. |

Use a property of the weapon definition to identify exceptions. Resolve a unique variant from its base first, then apply explicit exceptions. Decide ownership from the firing entity. An enemy held on a rope, wingman or automated emplacement does not inherit free fire just because its damage credits the player. A player-controlled fitted gun does. Avoid inferring the rule from damage, size, visual effect or firing rate.

**Hard interruptions.** Destruction of the ship, a genuinely disabled weapon subsystem, an explicit non-flight state or a deliberate action that owns the same trigger can halt ordinary fire. Ionization retains its movement penalty. Its random misfire chance for ordinary player shots is zero. A broken gun gets a broken-gun symbol beside that slot for the actual failure duration. Show “Weapons disabled” only when every usable firing slot is disabled. Do not invent a new damage roll to compensate for removal of heat.

**Manual aim wins.** A missed predicted intercept cannot suppress manual direct shots. If a tethered enemy swings faster than the gun can track, launch along the best legal barrel direction. Keep predictive withholding for an explicitly automated shot when appropriate. A selected enemy dying, going behind cover or leaving range cannot stop manually held fire. A locked missile in another slot cannot veto the shot.

**Modal controls.** The telekinesis throw gesture owns fire while a box is being aimed. Entering that gesture consumes the held mouse or trigger input for guns. Returning from the gesture requires a release before that physical control begins ordinary fire again. Opening a menu, losing focus, docking and dying also clear held inputs. Changing the camera, boosting, changing targets and using a power on a separate button preserve the trigger and the time of the next shot.

### Make the advertised firing rate real

At 60 steps per second the three new rates mean one shot every 8, 15 and 40 steps. A doubled Autocannon fires every 7.5 steps. Alternate 8 and 7 after the opening shot. Rounding each interval up makes every upgrade a little worse than its label.

- A ready gun fires on the first accepted press. Keep the fraction of an interval left over after a due shot. Start the next interval with that fraction credited. Track this per mount on the existing firing clock.
- If an upgrade changes the rate halfway between two shots, preserve the percentage already earned. Halfway through a normal Autocannon interval becomes halfway through a faster interval. No bonus volley on buying, switching view or swapping target.
- Releasing does not erase recovery from the last shot. Once ready while idle, store one ready shot. No stockpiling. A dropped render frame cannot merge several distinct simulated trigger times into one damage event.
- A 30-second held interval begins at step 0 and ends just before step 1,800. Expect 225 Pulse, 120 Autocannon or 45 Concussion discharges on an unmodified single mount. With Hair Trigger alone expect 450, 240 or 90. Count successful discharges separately from pellets, collisions and visual flashes.
- A beam deals its existing damage per simulated second while held. Starting it consumes no extra tick of damage. Render the beam as a continuous connected effect. Never make its output depend on display refresh.

### Places an incomplete change will leave a dead gun

In `src/systems/weapons.js`, cover both timer paths (`_tickPlayerWeaponsOnly` and `_tickWeapons`), the player branch of `_tickVent` and `_beginVent`, mount lock rejection in `_serviceShip`, projectile, beam and deploy services, the special Momentum Sink release and `weaponBankReadiness`. Beam start and beam continuation must agree. Remove player heat at the source. Setting an instance cost to zero alone can still fall back to the definition. Never refill the entire ship capacitor to make a gun work.

In `src/data/weapons.js` preserve every field changed for enemies through `npcWeaponDef`, including projectile speed, range, firing rate and spread. In `src/systems/ships.js` apply the rule to new fittings and restored fittings. The current Pulse and Autocannon have partial enemy overrides. Changing the shared definition without filling in those missing fields quietly makes the enemies harder.

Clear player-only legacy heat, feathering, forced vent time and old Drum capacity stamps on restore. Preserve real shot cooldowns, damage, locks on targets and non-weapon timers. Restore an old player save while a gun is venting. Its next legal shot leaves on schedule. The enemy next to it keeps its old burst and recovery.
