# Alien ecology

One fungus (the Bloom) colonises dead hulls and places. It is read as biology, not as a faction. The Vethari stay off-frame: players meet their wake (infected fauna, colonised wrecks, relay organisms, machine leftovers), never a Vethari combatant.

## 1. What the player meets

In Adventure, scanner labels start vague ("hull scarring", "debris drift") and sharpen as the pilot learns. The player finds authored sites in specific sectors (Charon Expanse and others): colonised wrecks, nurseries, gardens, a black orchard. Each has growth props, a small cast of animals with simple appetites, and often a mission offer or a salvage prize. Fauna react to heat, noise, scans, weapons and mass. A severed relay organism makes its pack lose timing. Staying in contaminated space fouls the hull ("exposure") until the player docks and purges. Rewards are odd cargo (filament, cyst resin, live specimens) that can ripen over time and that factions treat differently.

In Swarm, the same Bloom shows as brood families (mite, leecher, spitter and so on) that share timings with the ladder: linked bodies flare, a mass kill scatters a pack, a hit relay turns its members on you. The Bolus is a separate interior sector (a colonised carrier throat between Charon and Ashfall) reached by gate, played with the Massline: lanes, a false tooth, an iris on a 20 s clock, a cough.

## 2. How it works

**Data (pure, no sim state writes)**
- `src/data/alienEcology.js`: contamination model (`contaminationFromComponents`, `CONTAMINATION_BANDS`, `contaminationBand`, `contaminationAt`, `pointContaminationAt`), baselines (`ZONE_CONTAMINATION_BASELINE`, `SECTOR_CONTAMINATION_LEAN`), strains (`ALIEN_STRAINS`: `charon_grave`, `veil_glass`, `ashfall_choir`), machine posture (`ALIEN_MACHINE_PROTOCOLS`, `hasMachineProtocol`), revelation (`REVELATION_TIERS`, `scannerBiologyLabel`, `REVELATION_SOURCES`), the growth kit (`INFESTATION_MODULES`, `planInfestationModules`, `planAmbientGrowth`), the site registry (`ALIEN_SITES`, `alienSitesForSector`), fauna casts (`planFaunaCast`), encounters (`ECOLOGY_DECK`, `pickEcologyEncounter`, `ecologyEncounterWeights`), evidence (`EVIDENCE_TABLE`), setpieces (`SETPIECE_DEFS`), missions (`ECOLOGY_MISSIONS`), faction custody (`CONTAMINATION_FACTION_POLICY`, `contaminationSaleMult`), drops (`FAUNA_DROPS`, `RIPENING`), unique grants (`ALIEN_UNIQUE_GRANTS`, `grantAlienUnique`).
- `src/data/alienFauna.js`: `FAUNA_SPECIES` (one row per species with its `stimuli` and `drives`, including the `bolus_*` parts), `faunaSpeciesById`, `FAUNA_TAXONOMY`, and small per-species rule helpers (`faunaScanFlinch`, `faunaWeaponScatter`, `faunaRepairYank`).
- `src/data/alienEcologyState.js`: `createAlienEcologyState`, `ensureAlienEcologyState`, schema `ALIEN_ECOLOGY_SCHEMA` (`spaceface.alienEcology.v1`).
- `src/data/bloomLadder.js`: the Bloom family ladder `BLOOM_LADDER` (T0 spore_drift, lostcalls up to hive_hulk, bolus, long_field), shared pathology windows, `BLOOM_TIDE_SECTORS`, `bloomTidePlan`.
- `src/data/theBolus.js`, `bolusPlay.js`, `bolusForces.js`, `bolusAudio.js`, `bolusLore.js`: the Bolus layout (`planBolusLayout`), latches (`BOLUS_LATCHES`), iris clock, play predicates (`BOLUS_PLAY`), edge forces (`BOLUS_FORCES`).
- `src/data/regionalEcology.js` and `src/systems/regionalEcology.js` are a different system (sector traffic, danger and price deltas; owns `state.regionalEcology`). They are not the Bloom.

**Behaviour**
- `src/systems/alienEcology.js` is a world-owned library, not a registered system. `src/systems/world.js` calls `materializeAlienEcology` when a sector loads, `tickAlienEcology` each step, and `handleAlienEcologyEvent` for bus events; `refreshAlienLabels` is called from inside the ecology module whenever revelation or a site changes. World is the one writer of `state.world.alienEcology`. Setting revelation goes through `setRevelation`; the value read for labels is `effectiveRevelation`.
- Fauna are core entities of type `fauna`, kinematic, driven by the drive engine (each species row's drives and stimuli). Food-web rules per site: `applySiteFoodWeb`.
- `src/systems/theBolus.js` spawns its seeded cast in `materializeBolus` and ticks the throat in `tickBolus`. During play and residency changes, `captureBolusRib` and `captureBolusSpecimens` commit observations to `state.world.alienEcology.sectorFlags`. During save, `projectBolusRows` reads the bound lives without changing flags, claiming losses or retiring bodies. World applies the rows to the detached ecology copy.
- `src/systems/foldAberrant.js` (data `src/data/foldAberrant.js`): The Unclosed, a precursor containment machine boss (`materializeFoldAberrant`, `tickFoldAberrant`).
- The Hive-hulk is a Swarm capital boss (`src/data/encounters/capital-boss/hive-hulk.js`, enemy row `hive_hulk`): two coupling nodes, an armour belt and bay doors that come off as parts.
- Render: `src/render/bolus*.js`, and in `src/render/faunaVisuals.js` `buildFaunaMesh` for fauna bodies and `buildAlienGrowthProp` for growth props; `src/systems/plantEntityViews.js` is unrelated story props.

**Events listened to** (bound in `world.js`): `alienEcology:nurseryPowered`, `:relaySevered`, `:nurseryBloom`, `:relocateSite`, `:blackBoxRecovered`, `:lureDropped`; `sectorsim:impulse`, `scan:completed`, `scan:pulse`, `combat:fire`, `entity:killed`, `dock:docked`, `tether:released`, `ecology:factionOutcome`, `ecology:evidence`, `ecology:quarantinePulse`.
**Events emitted**: `toast`, `comms:log` (kind `ecology`), `mission:offered`, `economy:grantCredits`, `audio:cue`, `ecology:collar`, `ecology:coherence`, `ecology:relayPulse`, `ecology:setpiece`, `ecology:claimCrew`, `alienEcology:cystRupture`, `alienEcology:vented`, `siteEvidence:offer`.

**State and save**: `state.world.alienEcology` holds `revelation`, `machineProtocol`, `taxonomy.scannedSpecies`, `sites` (per-site aftermath), `exposure`, `machineAccess`, `machineSites`, `mapKnowledge`, `sectorFlags`, `wrenRecognized`, `factionConsequences`, `lures` (transient, dropped on save), `evidence`, `setpieces`, `uniqueGrants`. World calls `serializeAlienEcologyState` and `deserializeAlienEcologyState` inside its own save; a new game uses `createAlienEcologyState`. The ecology, fauna and Bolus modules contain no `Math.random`.

## 3. Rules and numbers in force

- Contamination `C = clamp(geometry + leakage + topology + ecologySupport, 0, 1)`. Bands: C0 under 0.05 CLEAN, C1 to 0.20 TRACE, C2 to 0.40 COLONIZED, C3 to 0.60 ACTIVE ECOLOGY, C4 to 0.80 NETWORKED REGION, C5 DOMAIN THRESHOLD.
- Zone baselines: derelict_field 0.30, anomaly_deep 0.22, radiation_field 0.18, nebula_fog 0.15, outlaw_zone 0.08, mining_belt 0.06; core, trade and patrol zones 0. Sector lean: charon 0.08, veil 0.06, ashfall 0.05, sker_haven 0.04.
- Revelation is tier 0 to 3 (UNRECOGNIZED, ANOMALOUS GROWTH, FILAMENTOUS CONTAMINATION, VETHARI-LINKED SIGNATURE). It is knowledge, independent of C. Sources: close scan and organism scanned give tier 1; sample and relay witnessed give 2; machine contact, deep trace and architecture evidence give 3.
- Entity states: none, exposed, colonized, integrated, carrier.
- Exposure (`EXPOSURE_MODEL`): gain 0.0016 per second per unit C, decay 0.002 per second, warn at 0.5, severe at 0.85; severe cuts scanner radius to 0.62.
- `DOMAIN_THRESHOLD.minC` 0.8; `WREN_RECOGNITION.minC` 0.6 (once per save); `DEEP_FILTER_GATE` minTier 3, minLean 0.03.
- `LURE_BURN_S` 60; Quiet Mask (`mod_quiet_mask_s`) `stealthBioMult` 0.45; `RIPENING` minC 0.5, period 300 s, chain filament sample to cyst resin to host archive sample, live specimen to interface tissue.
- Registered sites: veil_ray_nursery, cinder_nursery (baseContamination 0.52), warm_freighter, quiet_ice, three_hull_garden, breathing_dock, harvest_deep, converted_yards, empty_skin, closed_refinery, red_cable_yard, empty_habitat, shepherds_ring, black_orchard, preserved_cockpit, split_station, red_snow, towed_moonlet, sterile_zone.
- Pathology windows (`bloomLadder.js`, re-exported as the brood constants in `src/data/swarmBrood.js`): filament radius 28, flare 0.7 s; panic kill mass 90, scatter 1.5 to 2.5 s, reform 1.3 s, cascade radius 220; aggression 4.0 s at 2.2x speed; grief 5.0 s ring 30; thrash 2.2 s radius 14 and it sweeps.
- Tide map (`BLOOM_TIDE_SECTORS`): endemic Ashfall Reach; tidal Charon, Eunomia, Rhea Cinder, Haumea; incursion Pallas, Sker Haven, Vesta Forge. Policy is `around` or `denser`. Counts: endemic 14, tidal 9, incursion 6.
- Bolus: sector `sector_the_bolus`, world radius 3200, iris period 20 s open at 2 s for 6 s, cone range 280 at 18 degrees, nursery at (-560, -400), berth at (-980, -900), `BOLUS_FORCES` cilia 36, peristalsis 46 per 12 s, iris 48, baleen -52, exposure 0.015 per second.
- Canon: Vael are human (`fleetClass: 'contractual'`); Understory is `'biological'`.

## 4. Decided, not yet built

- Tide plans and route memory: `bloomTidePlan` exists as data and tests, but no runtime calls it yet, so adventure tides and "next tide goes around or comes back denser" do not run; husks flying their dead crew's patterns (host-shadow) have no code (bloom sheet).
- The Long Field (T6, broken by killing shepherds) is a ladder row only; no field spawns (bloom sheet). The Hive-hulk's adventure placement in Shaft 7 as a tide-pocket capital is likewise named by the bloom sheet; the code has it only as the Swarm capital boss.
- Class E sapient infected hosts, mutation presentation and "wrong" behaviours as a set (02 fauna taxonomy).
- Infestation states 4 to 5 for stations, asteroids and belts, transformation over distance, and authored GLB growth art; only the procedural kit exists (03 infestation).
- Contamination as a spreading simulation; the code derives C from baselines and site overrides only (08 engineering).
- Per-item cargo contamination custody chains (implementation phase 0-4 doc).
- The Bolus design catalog's undone ideas (16 Bolus design catalog): a scar-chart that remembers sutures on the nav map, chime knobs, spore bait that calms the drums, a suture-pin safe lane, an exit swing at the Ashfall gate, the Berth decision as a conversation with Ives. The Bolus stays heart-free with no rendered apex; the Vethari stay off-frame.

## 5. Traps

- A new Bolus part needs rows in `FAUNA_SPECIES`, `BOLUS_LATCHES` or `BOLUS_FORCES` as appropriate; do not add an `ALIEN_SITES` row for the Bolus.
- Scanner label text comes from `scannerBiologyLabel` on revelation; hard-coding names on entities leaves them stale after the tier changes (`refreshAlienLabels` rewrites them).
- `lures` are not saved. Any other new field in `state.world.alienEcology` must be added to `createAlienEcologyState`, `ensureAlienEcologyState`, and the serialize pair, or it vanishes on load.
- The ecology tick owns fauna motion; anything else that moves fauna sets a drive (`captured` for a Massline latch, `anchored` for sessile) rather than writing position.
- `regionalEcology` and `alienEcology` share a word, not state.
- Fauna must not use `Math.random`; use the stream the planner passes in.

## 6. Where to change X

- A new site: `ALIEN_SITES` in `src/data/alienEcology.js` (plus its zone, POI and world-site manifest).
- A new creature: `FAUNA_SPECIES` in `src/data/alienFauna.js`, a body in `buildFaunaMesh` (`src/render/faunaVisuals.js`), a `FAUNA_DROPS` row.
- Scanner wording by knowledge: `REVELATION_TIERS` and the term tables beside `scannerBiologyLabel`.
- How contaminated a place is: `ZONE_CONTAMINATION_BASELINE`, `SECTOR_CONTAMINATION_LEAN`, site `baseContamination`.
- Pack panic, aggression and grief timings: `src/data/bloomLadder.js` (shared with Swarm brood).
- How fauna react to a stimulus: drive engine in `tickAlienEcology` and each species row's stimuli.
- Bolus timing and forces: `src/data/theBolus.js`, `bolusPlay.js`, `bolusForces.js`; behaviour in `tickBolus`.
- Saved shape: `src/data/alienEcologyState.js` and `serializeAlienEcologyState` in `src/systems/alienEcology.js`.
