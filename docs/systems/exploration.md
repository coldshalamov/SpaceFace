# Exploration (scanner, signals, Spectrum surveys, wreck reads)

The one reference for how the player finds things in space: the scanner pulse, signal
records, anomaly bearings, the Spectrum survey cases, wreck and ship reads, and the
memory the scanner keeps.

## 1. What the player meets

The player presses the scan key. The scanner sends a pulse out from the ship, then needs
eight seconds to recharge. The pulse highlights nearby asteroids, resolves derelicts into
a manifest and a weak point, reads ship loadouts at close range, and files signal rows
(distress, anomaly, archive, salvage, cache, ambush) that the prompt deck offers to track
or investigate. Anomalies are hidden until the player takes bearings from places at least
350 world units apart and at least 8 degrees apart; three good pulses fix the position.
Tracked signals end when the ship flies within 150 units of them. In Adventure, each of
Helios, Ceres, Tethys and Vesta carries a Spectrum survey: a physical puzzle (a moving
buoy, an echo off a wall, a jammer, a decoy, a tow) solved by pulsing from several
positions and then acting on the result. Swarm and other combat modes offer no survey.
The scanner reaches less far inside a nebula and when hull fouling is severe. An owned Sensor
Post module on a claimed body raises the hidden-signal reach.

## 2. How it works

Owners and what they write:

- `src/systems/scanner.js`, system `scanner`. Owns `state.signalInvestigation`
  (records, completed, receipts, triangulations, clues, discoveryMemory; schema 2),
  the pulse cooldown, ghost contacts, and contact-hail polling. It reads
  `state.input.actions.scanPulse`, clears it, and runs `_pulse`. It saves through
  `scanner.serialize()` / `deserialize()`, which also carries `wreckSurvey` from
  `scanReveal`. The cooldown is never saved.
- Key exports of the scanner: `scannerProfileForState`, `recordAnomalyBearing`,
  `effectiveAnomalyRequiredPings`, `signalKindForPoi`, `markEntityGhost`,
  `advanceGhostReveal`, `tickGhostEscape`, `nebulaScanMult`, `playerSensorBlock`.
- `src/systems/scannerReadModel.js` holds the read-only contact helpers
  (`contactMass`, `contactThreatTier`, `isHostileToPlayer`, `SCANNER_CONTACT_RANGE`).
- `src/systems/scanReveal.js`, system `scanReveal`. Listens to `scan:pulse`. Writes
  `entity.data.scanRevealed` and a durable investigated-loss memory (saved through its
  own `serialize()` inside the scanner snapshot). Pays cartography claims for the
  first deep read of a loss-linked wreck. Exports `normalizeDiscoveryMemory`,
  `reviseDiscoveryMemory`, `discoveryPlaceCandidates`, `anomalyRuleLesson`,
  `wreckTrailLesson`.
- `src/data/scanReveal.js`: distance tiers and builders (`buildShipScanReveal`,
  `buildWreckScanReveal`, `manifestTrustForScan`, `debrisCacheFor`,
  `spawnDebrisCachePods`). `src/data/scanClues.js`: the pure clue book
  (`applyClueObservation`, `normalizeClueBook`); the scanner decides when to file.
  `src/data/surveyCartography.js`: survey memory (`SURVEY_MEMORY_CAP`).
  `src/data/discoveryPresentation.js`, `discoveryAudio.js`, `src/systems/discoverySound.js`:
  how finds read and sound.
- `src/systems/spectrum/index.js`, system `spectrum` (registered in
  `src/core/registry.js` and `src/runtime/nodeSystemFactoryTable.js`; flight-only in
  `authoritativeSystemManifest.js`). Owns `state.spectrum` (authoritative model) and
  mirrors `state.spectrumPublic` for the UI. Model code: `src/systems/spectrum/model.js`
  (`createSpectrumModel`, `applyMeasure`, `applyFocus`, `applyTow`, `applyBrake`,
  `publicSpectrum`, `serializeSpectrum`, `hydrateSpectrum`), `solve.js` (`solveTrack`),
  `geometry.js` (bearings, occlusion `segmentBlocked`, mirror `foldEcho`), `live.js`
  (turns case props into real physics entities). Cases: `src/data/spectrum/scenarios.js`;
  per-sector order: `SPECTRUM_PLACEMENTS` in `placements.js`; body pictures:
  `src/runtime/adventureSpectrumRecipes.js`; drawing: `src/render/spectrum/`.
  Saved as `data.spectrum` by `src/save/saveSystem.js`; the wrapper holds archived
  samples, completed cases per sector, physical poses and retired-body markers.
- UI: `src/ui/signalInvestigationPrompt.js` (`createSignalInvestigationPrompt`).
- Asteroid survey (separate): `src/systems/siteSurvey.js` holds pure math for the
  Massline Core claim survey (`selectSurveyTarget`, `surveyRevealFrontier`); see
  the asteroid works page.

Events:

- Scanner emits `scan:pulse`, `signal:scanResults`, `signal:tracked`,
  `signal:investigating`, `signal:investigated`, `signal:receipt`, `anomaly:bearing`,
  `anomaly:triangulated`, `scan:wreckResolved`, `scan:weakPoint`, `scan:completed`,
  `scanner:ghostRevealed`, `scanner:ghostEscaped`, `ui:setCourse`, and the
  `contactHail:*` family. It listens to `signal:track`, `signal:investigate`,
  `signal:surveyFiled`, `sensorGhost:swarm`, and lifecycle events (`game:new`,
  `save:loaded`, `sector:enter`, `dock:docked`).
- Spectrum listens to `scan:pulse`, `signal:investigate`, `signal:track`,
  `spectrum:arm`, `spectrum:tow`, `spectrum:focus`, `sector:exit`, `game:new`.
  It emits a manual `signal:scanResults` row (after the scanner's own batch),
  `signal:investigating`, toasts, and `spectrum:resolved` once per case.
  `spectrum:focus` is on the main-to-sim event surface (`mainToSimEventSurface.js`).
- Spectrum never emits `anomaly:triangulated` or `signal:investigated`, so it takes no
  research payout and plots no course. The row's public fields are observer position,
  bearing, uncertainty, return key and motion class; the source pose stays private
  until a fix is earned. The prompt deck offers one focus choice per
  `row.spectrum.tracks` entry.
- Entry: ordinary Adventure sector entry picks the next unfinished case in that sector;
  sector exit clears the public view and removes owned bodies; returning resumes or
  advances. Twelve cases, three per sector: Helios (cold parallax, drift chord, courier
  shear), Ceres (echo gallery, skimming wreck, split wake), Tethys (mirror mine, jam
  curtain, false lantern), Vesta (vent shadow, black box, lifeboat lie).
- Brake cases read the existing brake input; tow cases observe existing Massline
  attachments and at least 16 units of real relay displacement. A `spectrum:tow`
  coordinate cannot move a body.

Research pay: `src/data/researchGrants.js` `RESEARCH_GRANTS` pays firsts for
`anomaly:triangulated` and `signal:investigated` (3 RP each, once per anomaly or
signal) and `scanner:ghostRevealed` (1 RP per entity).

## 3. Rules and numbers in force

Scanner (`scanner.js`): `PULSE_COOLDOWN_S` 8; `NEAR_SCAN_RADIUS` 1200 (ship and wreck
reach, times fitted `scannerRadiusMult`/`scanRangeMult`); `HIDDEN_POI_RADIUS` 2000;
`SENSOR_POST_POI_RANGE` 12000 (a sensor post raises the hidden-POI reach to this);
`PINGED_S` 45 (wreck ping persistence, times `pingPersistMult`);
`ASTEROID_HIGHLIGHT_S` 20; `SIGNAL_INVESTIGATE_RADIUS` 150; `SIGNAL_RECORD_CAP` 64;
`SIGNAL_RECEIPT_CAP` 32; `ANOMALY_TRIANGULATION_CAP` 16;
`ANOMALY_TRIANGULATION_REQUIRED` 3; baseline 350; minimum bearing change 8 degrees.
A fitted Triangulation Suite (`anomalyPingReduction`) lowers the default count, never
below 2; authored counts other than 3 win untouched and are clamped to 2..6.
`NEBULA_SCAN_MULT` 0.45. Ghost contacts: `GHOST_REVEAL_STAGE_MAX` 3,
`GHOST_ESCAPE_RANGE` 2400, `GHOST_ESCAPE_HOLD_S` 18, checked every
`GHOST_CONTACT_CADENCE_TICKS` 8. A jammed or blind sensor refuses the pulse with a toast.

Scan reveal (`data/scanReveal.js`): `SCAN_REVEAL_FULL_RADIUS` 1200,
`SCAN_REVEAL_CLASS_RADIUS` 2200, `SCAN_REVEAL_DEEP_RADIUS` 520,
`SCAN_REVEAL_CONFIRMED_STALE_S` 240; debris caches `DEBRIS_CACHE_FRESH_CHANCE` 40,
`DEBRIS_CACHE_COLD_CHANCE` 20, `DEBRIS_CACHE_TTL_S` 150. Scan reveal cartography:
`CARTOGRAPHY_BOUNTY_CR` 150, cold cases times 2, chart milestones 3/6/10 pay
200/450/800 cr; `SURVEY_MEMORY_CAP` 64.

Clue book (`scanClues.js`): `CLUE_SUBJECT_CAP` 24, `CLUE_HISTORY_CAP` 4,
`CLUE_STALE_DISTANCE_WU` 48. Secrets never persist; history statuses are only
`stale` or `contradicted`.

Spectrum (`data/spectrum/constants.js`): `TOW_RANGE_WU` 390, `PAYOFF_RADIUS_WU` 150,
`BRAKE_HOLD_WU_S` 8, `MIN_BASELINE_WU` 350, `MIN_BEARING_DELTA_DEG` 8,
`REQUIRED_PINGS` 3, `SCANNER_GATE_PINGS` 6, `SAMPLE_CAP` 8, `TRACK_CAP` 8, `LOG_CAP` 24,
`SIGMA_WU` 48, `JAM_REJECT` 0.5, `BEARING_SPLIT_DEG` 14, `SURVEY_SPEED_WU_S` 4000,
`DRIFT_SPEED_WU_S` 7, `MANEUVER_SPEED_WU_S` 34, `DWELL_SPEED_WU_S` 8.
Motion is a kinematic tone in WU/s, not radio Doppler; occlusion is an XZ disk;
multipath is a 2D mirror; false signals fail a geometry or motion check, never a dice
roll. Uncertainty is a shrinking region, not noise on the ray. Picture reserve is at
most 5 bodies per case (`ADVENTURE_SPECTRUM_RESERVE_LIMIT`).

## 4. Decided, not yet built

- Every exploration chain should have a visible clue, an operation that is not "hold
  scan until done", a changed knowledge/access/world state, and a recoverable thread
  in the map or ledger; no universal "scan three times" pattern (WF-10).
- Access gates should be visible before the player owns the capability, and rewards
  should include routes, blueprints, evidence or faction access, not only credits (WF-10).
- Some chains should be generated by living-world behaviour (a convoy leaving its lane,
  a dead relay pulsing), not authored as fixed sites (WF-10).
- Player-built sensor networks as a discovery source (WF-10). Only the single Sensor Post
  module exists today (`mod_sensor_post` in `src/data/claimableBodies.js`); it widens reach
  and offers one local rumor card, and nothing links posts into a network.

No job in `plans/first-hour/fh2-jobs.json` is named for these. WF-10 is a design brief
for producing chains, not a list of built features. The Spectrum survey design is already
built (section 2), and nothing here contradicts `00_RULINGS.md` or `01_THE_GAME.md`.

## 5. Traps

- Scanner positions are truth. `recordAnomalyBearing` reads the target only to compute a
  bearing and keeps `fixedPos` null until the fix is earned; do not copy a hidden
  position onto a row, record or the Spectrum public view.
- Draw Spectrum from `state.spectrumPublic`, never `state.spectrum`.
- Do not give Spectrum a research grant, course plot, hidden-emitter marker or native
  object; completion is the single `spectrum:resolved` event, keyed so a new game
  can replay the same case (`newGame` resets the keys).
- `scanPulse` is consumed by the scanner each tick; a second reader of that action
  sees false. Other systems should listen to `scan:pulse` instead.
- The cooldown uses absolute `simTime`; it is reset on new game and load for that reason.
- Saved shape: `signalInvestigation` is schema 2 and is normalised on load
  (`normalizeSignalState`); add fields there, not by reading raw save data.
- Caps are real: 64 signal records, 24 clue subjects, 16 triangulations, 8 samples per
  Spectrum track. Over the cap the oldest drop.
- Spectrum bodies are real physics entities with `data.persistenceOwner === 'spectrum'`;
  the recipe lookup rejects entities carrying extra visual fields.

## 6. Where to change X

- Pulse timing, reach, nebula or fouling penalty: constants and `scannerProfileForState`
  in `src/systems/scanner.js`.
- Anomaly fix rules (pings, baseline, angle): `recordAnomalyBearing`,
  `effectiveAnomalyRequiredPings`.
- Which signals appear and their kinds: `collectSignalCandidates`, `signalKindForPoi`.
- Wreck and ship read tiers, caches, cartography pay: `src/data/scanReveal.js` and
  `src/systems/scanReveal.js`.
- A new Spectrum case: add it to `src/data/spectrum/scenarios.js`, list it in
  `SPECTRUM_PLACEMENTS`, and give its bodies pictures through
  `adventureSpectrumRecipes.js`.
- Spectrum measurement maths: `src/systems/spectrum/model.js`, `solve.js`, `geometry.js`.
- Research pay for finds: `src/data/researchGrants.js`.
- Prompt deck choices for a signal: `src/ui/signalInvestigationPrompt.js`.
