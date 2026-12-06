# Characters

The people and machine-people of the game: seven authored encounter characters (Morrow, Vesper,
Bracket, Ravel, Solstice, Rubric, Ruckus) plus the station contacts, portraits and barks that give
every dock a face and a voice. Read this before changing who the player meets or what they say.

## 1. What the player meets

In Adventure the player meets named machines out in the sectors. In Helios Prime, the first sector,
they fly past Morrow (a rescue machine that returns momentum on a scan-and-orbit gesture), find
Vesper (three loose bells that play a three-note phrase when the player plucks them with the
Massline), and find Bracket (a yard robot defending a small goal in a five-shot match). Later
sectors hold Rubric (a hull marker at Tethys Junction), Ruckus and Solstice (Ceres Belt) and Ravel
(Pallas Drift).

All of them are peaceful until hurt. Each is hailed with a scan, answers in one voice at a time, and
remembers the player across saves: first meeting, visits, and whether it was destroyed. A destroyed
character stays gone and a memorial line replaces it.

Swarm has none of these encounters. They spawn only in Adventure or campaign runs.

At docks the player meets named contacts (Kessler, Rook, Voss, Hale, Mira and others) with a
portrait, a role and a few authored lines. Hostile and civilian pilots in flight speak barks picked
by faction and situation.

## 2. How it works

**Pattern (one per character).** Each encounter is three files plus a model:

- Data and save shape: `src/data/<name>.js` (constants such as `MORROW`, lines such as `MORROW_LINES`,
  `freshMorrowMemory`, `normalizeMorrowMemory`). Same pattern for `VESPER`, `BRACKET`, `RAVEL`,
  `SOLSTICE`, `RUBRIC`, `RUCKUS`.
- Pure rules: `src/characters/<name>Rules.js` (no state, bus, DOM or `Math.random`; returns forces,
  scores or booleans; see `src/characters/AGENTS.md`). Morrow and Vesper keep their pure helpers in
  their system file instead (`advanceMorrowOrbit`, `morrowLaunchDelta`, `vesperSteering`).
- Sim adapter: `src/systems/<name>.js` exporting a factory and a singleton (`createMorrow` /
  `morrow`, and so on). Each is registered in `src/core/registry.js` under its short name.
- Render model: `src/render/characters/<name>Model.js`. The sim never imports it.

**State ownership.** Each system writes only its own `state.<name>` memory and the entities it spawns
(for example `state.morrow`, `state.bracket`). It builds entities with `<name>EntitySpec` and stamps
`data.authoredCharacter` on them. Other systems send events; none write these memories.

**Gating.** Every adapter has an `_adventure()` check: no run kind, or kind `adventure` or `campaign`,
and the player is in the character's `sectorId`. Outside that, it removes its bodies.

**Events listened to (common).** `scan:pulse` (hail), `combat:damage`, `entity:killed`,
`game:newGame`, `save:restoring`, `save:loaded`, `sector:enter`. Extras: Vesper and
Bracket handle `sector:exit`; Vesper `tether:latched`, `tether:released`, `tether:cut`,
`tether:broken`, `physics:impact`, `voice:surface`; Bracket `collision` and `tether:attached`;
Ruckus `collision` and `sector:exit`; Rubric `voice:surface`.

**Events emitted.** Per character, a `<name>:voice` line plus its own milestones:
`morrow:met`, `morrow:launch`; `vesper:met`, `vesper:note`, `vesper:phraseProgress`,
`vesper:performance`; `bracket:matchStarted`, `bracket:bank`, `bracket:save`, `bracket:shotResolved`,
`bracket:matchFinished`; `ravel:telegraph`, `ravel:cast`, `ravel:hit`, `ravel:unthreaded`,
`ravel:pacified`, `ravel:destroyed`; `solstice:beam_enter`, `solstice:charged`, `solstice:bloom`,
`solstice:wisp_toggle`, `solstice:destroyed`; `rubric:marked`, `rubric:last`, `rubric:destroyed`;
`ruckus:state`, `ruckus:retrieved`, `ruckus:pulse`. Sound goes out as `audio:cue` (ids such as
`sfx_bracket_goal`; recipes in each data file, for example `BRACKET_AUDIO_RECIPES`).
Morrow, Vesper and Rubric also write to the comms log with `comms:log`.

**Voice.** Lines go through `helpers.voice.say` (the arbiter in `src/ui/voiceArbiter.js`) when
present, else a `toast`. The arbiter can drop a queued line if the floor stays held. Vesper and
Rubric listen for `voice:surface` so a story line counts as heard only after it is shown.

**Streaming.** Solstice, Ravel, Rubric and Ruckus spawn parts only while the player is within a
stream-in distance of the anchor, and withdraw past stream-out. They use
`deferSectorEnterMaterialization` (`src/core/sectorEnterDefer.js`) and the far-actor table radius
(`farActorTableRadius`), with `farFallback` where there is no table. The far-actor table (`src/world/farActorTable.js`) never shelves a body that carries
`data.authoredCharacter`, and has a migration rule for old anonymous Morrow bodies.

**Saving.** Each system has `serialize()` and `deserialize()`. `src/save/saveSystem.js` writes them
under the keys `morrow`, `vesper`, `bracket`, `ravel`, `solstice`, `rubric`, `ruckus`, and restores
with `_callDeserialize`. Memory is `version: 1` and rebuilt through the `normalize*Memory` whitelist
(clamped numbers, booleans only for known keys). Ruckus also emits `save:dirty` with kind `ruckus`.
Red Kite (Ceres courier race: `src/data/redKite.js`, `src/characters/redKiteRules.js`,
`src/systems/redKite.js`) saves under `redKite`.

**Other authored characters.** `src/characters/` also holds rules for Bellhop, Bouncer, Docket,
Gate Three, Gravedigger, Holdfast, Kessler, Lamplighter, Mop, Quill, Rook, Receipt, Shepherd 12,
Slate, Tallyho and Tare, each with a system in `src/systems/` (for example `bellhop.js`,
`gateThreeWeir.js`, `kesslerScale.js`, `rookBooth.js`, `slateColumn.js`). They follow the same
pattern and stamp `data.authoredCharacter`.

**Contacts, portraits, barks.**
- Dock residents: `CANONICAL_CONTACTS` and `canonicalContactsForStation` in
  `src/data/stationResidents.js` (stable contact ids are save identities; a berth is only an
  address). Read by `src/ui/station/barContacts.js`, `src/data/stationContactPresence.js` and the flight hail.
- Portraits: `CANONICAL_PORTRAITS`, `NAMED_CONTACT_PORTRAITS` and `portraitAssetForContact` in
  `src/data/portraits.js`; locals via `localPortraitForContact` in `src/data/localPortraits.js`.
  `src/ui/portraitArt.js` falls back to a procedural canvas face when no image exists.
- Barks: `barkFor`, `hullRecognitionBarkFor`, `historyBarkFor`, `barGreetingBarkFor` in
  `src/data/barks.js`; dock conversation registers in `CONTACT_VOICE_REGISTERS`.
- One-offs: `ONE_OFF_CAST` in `src/data/oneOffCast.js` maps each named one-off to a sector, a
  campaign book window and a chart entry; `oneOffHomeSectorIds` resolves it.

## 3. Rules and numbers in force

Values are from the data files.

- **Morrow** (`MORROW`): sector `sector_helios_prime`; hull 1600; `discoverRadius` 180,
  `scanRadius` 190; orbit between `orbitInner` 38 and `orbitOuter` 100; speed window
  `minimumSpeed` 14 to `maximumSpeed` 190; push `deltaSpeed` 48; `armSeconds` 24,
  `windupSeconds` 1.2, `cooldownSeconds` 28.
- **Vesper** (`VESPER`): Helios Prime; hub hull 1400, three bells of hull 500; `scanRadius` 195;
  pitches 130.81, 196.00, 261.63 Hz; `phrase` is bells 0, 2, 1 (low, high, middle); `reverse` is
  1, 2, 0; `noteCooldown` 0.55; `pluckSpeed` 9; `mutedSeconds` 14.
- **Bracket** (`BRACKET`): Helios Prime; `rounds` 5, `shotSeconds` 32, `aperture` 50 (the goal
  mouth is `postX - postRadius`); keeper hull 900; `maxBallSpeed` 300, `minShotSpeed` 6;
  `legalShot` needs a touch within `playerTouchSeconds` (35) and more than 8 units of travel.
  Keeper skill steps by tier 0 to 2 (read factor 0.72, 0.86, 1). A win is three goals or more.
  Goals are scored by `goalCrossing`, a swept test, never by occupancy.
- **Ravel** (`RAVEL`): `sector_pallas_drift`; core hull 720, three spools of hull 110;
  `windup` 2.1, `cast` 1.5, `exposed` 4.2, `recover` 1.8; wave `waveSpeed` 145, `waveDamage` 12,
  `waveDeltaV` 24; `freeRadius` 128. Memory holds bitmasks `freed` and `broken`; all three spools
  freed or broken (mask 7) sets `pacified`.
- **Solstice** (`SOLSTICE`): `sector_ceres_belt`; core hull 2000, prisms hull 800, three focal nodes
  (`focalRadius` 82, `focalTolerance` 26); beam `beamLength` 170; 2.5 s in the beam
  (`beamChargeTimeNeeded`) earns a 20 s speed buff (`chargeSpeedMult` 1.25); a bloom needs all three
  prisms aligned for `bloomHoldTime` 1.8 s.
- **Rubric** (`RUBRIC`): `sector_tethys_junction`; hull 160; marks only a still hull
  (`stillSpeed` 4, `stillSpin` 0.45); `paintSeconds` 6; `paintPerMark` 0.17, `reloadSeconds` 20;
  `lastAfter` 6 corrections; `maxMarks` 24. Its lines pass `violatesRegister` (flat log-entry voice,
  no named feelings), checked by `test/rubric.test.mjs`.
- **Ruckus** (`RUCKUS`): `sector_ceres_belt`; hull 900; `yardRadius` 430; a throw counts above
  `throwMinSpeed` 16 and `throwMinDistance` 38; `bondedAfter` 3 returns; pulse radius 125, at most
  24 bodies and 1800 mass. It pays no currency.
- **Red Kite** (`RED_KITE`): Ceres Belt, hull 220, three gates, `firstRewardCr` 240.

## 4. Decided, not yet built

Each item below is in the character design pages and has no code yet.

- Rubric graffiti: its corrections appear on station bulkheads, fed by `rubric:marked` into a
  `rubric_marks` graffiti set in `src/systems/world.js`. (RUBRIC)
- A Red Lead ship paint reward for Rubric, only if the Shipworks rack gets real gating. (RUBRIC)
- Ravel: a Pallas station rumor that leads to the existing encounter, with no second spawn path;
  a later scrap of the absent moon's history may change one line, never make Ravel part of a hive or
  the off-screen doom species (its origin stays ambiguous). (RAVEL)
- Morrow rescue-pod encounter that uses the real survivor-pod owner; a "ten departures" record in the
  Chronicler; a borrowed-arm repair that changes its gesture, not its history. (MORROW)
- Vesper: a salvage job that moves a real resonator; a post-performance codex entry built from
  `vesper:note`; an optional survey-memory record. (VESPER)
- Bracket: a spectator civilian after a win; a station contact that gives directions to the court; a
  heavy-ball mode with separate records; a lost-team memorial; a bounded non-scoring match replay.
  (BRACKET)
- Ruckus: missions may listen to `ruckus:retrieved`; a former crew's log on the chart. (RUCKUS)
- Solstice: its design page holds no unbuilt decisions beyond what the code does.
- Not wanted: new frameworks or generic wave summons added to these characters. (all)

## 5. Traps

- **Far-actor shelving.** A part minted from the once-a-second census can be shelved and re-minted
  when the pilot arrives from a gate. Every body must carry `data.authoredCharacter`, and a new
  character that spawns bodies should stream by distance like Ravel and Solstice
  (`test/character-far-actor-residency.test.mjs`).
- **Voice dropped.** The arbiter drops a queued line if the floor stays held past its ttl (a
  Customs alert can hold it 13 s). Rubric re-offers up to `offerAttempts`; do not count a line as
  heard until `voice:surface`.
- **Saves.** The `normalize*Memory` functions are whitelists keyed on `version: 1`. Add a field there
  and in `fresh*Memory`, or it is lost on load. Vesper's `visitPresence` has an additive migration:
  old saves read as `unknown`.
- **Tunnelling.** Bracket goals and Ravel waves use swept tests (`goalCrossing`, `sweptWaveHit`).
  Replacing them with point checks lets fast balls pass the line.
- **Rules files stay pure.** `Math.random`, bus calls or state in `src/characters/` break replay;
  Rubric's text variation uses `hash32` seeds.
- **Portraits.** A role photo must not stand in for several named people; only keys in
  `CANONICAL_PORTRAITS` or `NAMED_CONTACT_PORTRAITS` get an image, and `CULTURE_FACES_SHIPPED` is
  false in `src/data/localPortraits.js`.
- **Swarm.** The `_adventure()` gate means these never appear in Swarm; a test that expects them
  there must set the run kind.

## 6. Where to change X

- A character's lines or tuning: `src/data/<name>.js` (`<NAME>` and `<NAME>_LINES`).
- A character's behaviour or scoring: `src/characters/<name>Rules.js`, then the adapter
  `src/systems/<name>.js`.
- Saved fields: `fresh<Name>Memory` and `normalize<Name>Memory` in the data file; keys live in
  `src/save/saveSystem.js`.
- A new authored character: copy the pattern, register it in `src/core/registry.js`, add save keys
  in `saveSystem.js`, stamp `data.authoredCharacter`, add a model in `src/render/characters/`.
- Dock contacts and faces: `CANONICAL_CONTACTS` in `src/data/stationResidents.js`;
  `src/data/portraits.js` for the image.
- Dock dialogue voice: `CONTACT_VOICE_REGISTERS` in `src/data/barks.js`; flight barks: `BARKS`.
- Where a one-off lives on the chart and in the campaign: `ONE_OFF_CAST` in `src/data/oneOffCast.js`.
