# Factions

Fourteen factions share one standing number each, one rivalry matrix, one war ledger and one
palette table. This page is the reference for changing any of that. The rival captain
(`state.nemesis`) is a separate system, summarised at the end.

## 1. What the player meets

The player starts in Adventure with most factions at neutral standing. Free Frontier and the Pitborn
start friendly (+40), Crimson Reach starts hostile (-50) and the Vael start hostile (-120).
Killing a faction's ship in view of a witness costs standing with that faction, and its rivals
warm slightly. Helping a faction (jobs, rescues, freight to its stations) raises standing.

Standing sets prices, whether a station lets the player dock, and what jobs are offered. At
-150 or below the faction attacks on sight and its stations lock the player out. The player can pay a
bribe to climb back to the edge of Neutral (-29), unless they are Hated (-400 or worse). Four
named ranks per faction ("Suspect, Cleared, Trusted, Decorated" for Concord) appear in comms
and news when crossed. At the third rank (Trusted for Concord, standing 150 or more) and above, repair and refuel cost 10% less.

Factions also fight each other. Six contested sectors each hold a pair at war. Kills on that
sector push the front, and the sector can change hands. Berths and presence hulls
remember what the player did to them (struck, killed, robbed, returned, served) and change
stance from kin to known to wary to grudge. Scored Swarm and Crucible runs are sealed: nothing
earned there moves standing.

## 2. How it works

**Data (pure, no state).**
- `src/data/factions/index.js`: `FACTION_KITS` (14 kit modules, one file per faction, named `scn.js`, `mts.js`, `dmc.js`, `reach.js` and so on), plus
  `FACTION_META` (kit minus palette, shipRoles, illegalCommodities, custom, voiceRegister),
  `FACTION_BY_ID`, `FACTION_NAME_BY_ID`, `FACTION_SHORT_BY_ID`, `FACTION_PERSONALITY_BY_ID`,
  `FACTION_COLOR_BY_ID`, `LAWFUL_STATION_FACTIONS`. `src/data/factions.js` re-exports them.
  Indexes are built with `frozenIndex` in `src/data/rowIndex.js`.
- A kit row holds `id`, `name`, `short`, `color`, `personality`, `startingRep`, `homeSectors`,
  `controls`, `fleetClass`, `relations` (spillover weights to every other faction), `palette`,
  `shipRoles` (role, weight, hullIds), `illegalCommodities`, `custom` (identity mechanics) and
  `voiceRegister`.
- `src/data/palettes.js`: `FACTION_PALETTES` (primary, secondary, accent, hull, emissive,
  thruster per faction). Every kit reads its own entry. `getRoleFactionLivery` (defined in
  `src/data/occupationalSilhouettes.js`, wrapped in `palettes.js`) tints a role's silhouette in a faction's colours.
  `src/data/factionPaletteClaims.js` (`FACTION_PALETTE_CLAIMS`, `FACTION_PALETTE_COLLISIONS`,
  `OCCUPATIONAL_PALETTE_CLAIMS`) records hue claims and the documented reason for any two
  close hues.
- `src/data/factionDoctrines.js`: `FACTION_DOCTRINES`, `factionDoctrineFor`, `squadCallsign`,
  `sampleFactionBehavior` (pursuit, engagement range, formations, retreat point per faction).
- `src/data/factionContactGrammar.js`: `FACTION_CONTACT_GRAMMAR`, `contactGrammarFor`,
  `patrolJurisdictionFor` (how Concord, Reach and Quiet differ on contact).
- `src/data/factionConduct.js`: `FACTION_CONDUCT`, `deriveConductStance`, `conductActivity`,
  `recordConductAct`, `forgiveConduct`.
- `src/data/factionPresence.js`: `FACTION_PRESENCE_NODES`, `planFactionPresence`,
  `planConflictPresence`, `planBerthKeepers`, `presenceServiceForStation`.
- `src/data/factionBerths.js`: `FACTION_BERTHS` and its lookups (`factionBerthForStation`,
  `factionBerthsInSector`).
- `src/data/factionTreaties.js`: `FACTION_TREATIES`, `activeTreatyBetween`, `treatyForFlag`.
- `src/data/conflictZones.js`: `CONTESTED_SECTOR_BY_PAIR`, `CONFLICT_ESCALATION`,
  `escalationForConflict`, `activeFrontForFaction`.
- `src/data/conflictReactions.js`: reaction lines for war flips, depot patrols, ace trophies.

**Systems (state writers).**
- `src/systems/factions.js` (`factions`): the sole writer of `state.factions[id].rep` and of
  `state.conflicts[pairKey]`. Every rep change goes through `applyRep`. It also writes
  `state.world.sectors[id].owner` when a war flips a sector. Other systems send the event
  `faction:repDelta` (`factionId`, `delta`, `reason`).
- Events it listens to include `game:started`, `faction:repDelta`, `faction:tradePosture`,
  `faction:bribe`, `law:killedAdjudicated`, `law:obligationPaid`, `entity:killed`,
  `uniqueWreck:storyRewardGranted`, `day:tick`, and the deed feeds (`economy:tradeCompleted`,
  `mission:completed`, `mission:failed`, `mission:expired`, `contraband:scanned`,
  `distress:rescued`, `station:moduleGained`, `claim:depotPatrolCompleted`,
  `endgame:pullCompleted`).
- Events it emits: `faction:repChanged`, `faction:repSpillover`, `faction:aggro`, `comms:log`
  and `news:publish` (rank names, treaties), `economy:chargeCredits` (bribes), and the war events
  `conflict:frontAction`, `conflict:warDeclared`, `conflict:flip`.
- The faction checks whether a kill counts using the law's verdict (`law:killedAdjudicated`
  from the law system). Without a verdict an explicit `witnessed` flag on the kill counts; with neither, a
  spatial query for any ship or station of the victim's faction within `WITNESS_RANGE` decides, and
  with no query available the kill does not move standing.
- `src/systems/factionPresence.js` (`factionPresence`): owns `state.factionPresence` (receipts,
  stances, berth state). It reads rep and the loss ledger and never writes them. It spawns
  presence hulls and berth keepers through the core spawn helper.
- Per-faction identity systems: `src/systems/faction_concord.js`, `faction_meridian.js`,
  `faction_drift.js`, `faction_vael.js`, `faction_choir.js`, `faction_helix.js`,
  `faction_frontier.js`, `faction_understory.js`, `faction_fulfillment.js`,
  `faction_archive.js`, `faction_pitborn.js`, `faction_verge.js`. Most register under their own
  system name (`vaelLiens`, `choirResonance`, `fulfillmentRoutes`, `archiveRedaction`,
  `vergeCourt`, `frontierHomesteads`, `understoryGardens`, `pitbornCull`) and save under a key of
  their own.
- Who runs this place: `src/systems/factionDesk.js` picks the system that speaks for a berth. That
  system answers `berthDesk(state, stationId)` with one line and one action and takes the choice
  back through `berthAct(state, actionId, stationId)`. `factionPresence` publishes the answer as
  `state.factionPresence.desk` (never saved) and the People screen draws it.

**Public reads** (exported from `src/systems/factions.js`, never mutate): `getStanding`,
`getTier`, `isAggro`, `dockAccess` (`'locked' | 'restricted' | 'full'`), `priceMod`,
`priceModForState`, `missionAvailable`, `bribeCost`, `rankFromRep`, `rankForState`,
`rankTitleForStep`, `rankServiceDiscount`, `relationWeightFor`, `stationSurchargeWaiverActive`.
Docking gates read standing in `src/core/dockAccess.js`.

**Saving.** `factions.serialize()` returns `{ factions, conflicts }`; `deserialize` backfills
every missing field and adds any faction new since the save (`ensureFaction`). The save system
keys are `factions`, `factionPresence` and one key per identity system that persists
(`src/save/saveSystem.js`). A new field on a faction record needs a default in
`defaultFactionRecord` and a backfill in `backfillFactionRecord`.

## 3. Rules and numbers in force

Standing is -1000..+1000 (`clampRep`). Nine tiers, high to low: Hero 700, Allied 400, Trusted
150, Accepted 30, Neutral -29, Disliked -149, Hostile -399, Hated -699, Sworn Enemy -1000
(`TIERS`).

| Constant | Value | Meaning |
|---|---|---|
| `AGGRO_THRESHOLD` | -150 | at or below: attack on sight, docks locked |
| `dockAccess` restricted | rep below -30 | between -150 and -30 |
| `WITNESS_RANGE` | 1200 wu | range of the fallback witness query |
| `SPILL_CAP` | 8 | per-event spillover clamp, one round, never recursive |
| `KILL_BASE` | -25 | base standing for a kill |
| `KILL_CLASS_MULT` | scout 0.6, fighter 1.0, gunship 1.5, frigate 2.0, capital 2.5 | |
| `ENEMY_KILL_BONUS` | 6 | rival nudge for killing its enemy |
| `COLLISION_REP_MULT` | 0.4 | ship and terrain collision kills cost less |
| `REP_HISTORY_CAP` | 6 | deed receipts shown per faction |
| `CAUSE_LOSS_CAP` | 32 | open restitution causes |
| `RANK_SERVICE_DISCOUNT` | 0.1 | at rank step 2 and above |

Diminishing returns (`applyDiminish`): gains above +150 and losses below -150 taper linearly to
0.4x near the caps. Rank steps (`RANK_FLOORS`): step 1 at -29, step 2 at 150, step 3 at 700.
Prices (`priceModForState`): with t = rep/1000, buy runs 0.70 to 1.40 and sell 0.70 to 1.20. The
Choice A commission (`story.flags.surcharges_cleared`) removes the surcharge half.
Bribe (`bribeCost`): zero above -30, Infinity at -400 or below, else
`(|rep| - 29) * 8`, times 1.5 after one earlier bribe. A bribe moves rep to -29.
Decay (`_onDayTick`): rep below -30 climbs 2 per day toward -30. Positive rep does not decay
(`DECAY_POSITIVE` is false).

War (`_onDayTick`, `_resolveFlip`): `TENSE_THRESHOLD` 40, `WAR_THRESHOLD` 75, `FLIP_THRESHOLD`
100 (momentum). Per day, momentum gains `playerLean * PLAYER_WEIGHT (25)` plus
`(powerB - powerA) * POWER_WEIGHT (0.9)`. Faction power starts at 10 and is recomputed daily
from sector ownership, visible haulers and stations (`_recomputeFactionPower`). Front kills on
the contested sector: lean 0.15, tension 0.5, momentum 6 (`FRONT_KILL_*`), plus blockade 4,
siege 10 and thrown-mass or caused-slam 5. Station growth pays `STATION_GROWTH_REP` 8; a fed
depot rotation pays `DEPOT_PROVISIONING_REP` 2; an endgame pull costs the victim
`ENDGAME_PULL_VICTIM_REP` -10.

Contested pairs (`CONTESTED_SECTOR_BY_PAIR`): Reach/Concord at Helios Prime, Drift/Meridian at
Tethys Junction, Reach/Vael at Ashfall Reach, Quiet/Concord at Io Reach, Drift/Reach at Charon
Expanse, Concord/Vael at Dione Lane. Escalation (`CONFLICT_ESCALATION`): cold 0 pickets; tense 1
picket, pressure 0.45; war 2 pickets, 3-ship escort wing, pressure 1.

Conduct (`factionConduct.js`): stances `kin`, `known`, `wary`, `grudge`; `GRUDGE_STRIKES` is 3
strikes inside a 60 s window. Each conduct row sets `kinAt`, `waryBelow`, `kinServed`,
`waryAfterS`, and a forgiveness time and acts (Understory forgives after 90 s on feeding or
returning; others forgive more slowly or only by returning a record). A grudge, a wary or a kin
stance maps to an AI activity (loiter, hold, disengage) the existing AI already flies.

Lawful station no-fire bubbles: `LAWFUL_STATION_FACTIONS` is Concord, Meridian, Drift and Free
Frontier (a literal set, not derived from personality).

## 4. Decided, not yet built

The five-faction palette tables in the retired codex docs do not match the game: it has fourteen
factions and the live hexes are in `FACTION_PALETTES`.

- Station livery: stations take faction colour only through the material tint (`paletteFor` in
  `src/render/partsLibrary.js`, from `FACTION_PALETTES`). A per-faction station livery block
  (glow-strip colour, decal slot, silhouette tag) is not built.
- Hero faction station models (Layer B), authored where tint and livery cannot carry the faction's
  silhouette (Vael, Reach and Choir were the first candidates)
  (`design/depth-program/P3-faction-visual-identity.md`).
- Delete the helpers copied across the identity systems into one shared module (job
  `content.factions-kit-helpers`).
- Fold the standing and relations view into the station ledger (job
  `ui-screens.station-ledger-factions-fold`).

## 5. Traps

- Never write `rec.rep` outside `applyRep` and `_setRepDirect` in `systems/factions.js`. The
  run seal (`isRunSealed`) lives in `applyRep`; a second writer would leak Crucible rewards.
- `_applySpillover` writes rep directly and does not push history or rank announcements. Only
  tier changes emit `faction:repChanged` from spillover.
- Spillover reads `relationWeightFor`, which a treaty flag overrides. Edit `relations` in the
  kit for the authored default, `FACTION_TREATIES` for the override.
- Kill standing needs the law's `law:killedAdjudicated` in the same dispatch. The law's verdict arrives
  inside the same dispatch and is only valid for that tick; a verdict from an earlier tick is dropped.
- `FACTION_META` must keep the legacy shape and order; new kit fields stay on `FACTION_KITS`.
- `LAWFUL_STATION_FACTIONS` is literal. Adding a lawful faction means editing it.
- A new faction needs: a kit file, an entry in `FACTION_KITS`, `FACTION_PALETTES`, `RANK_TITLES`,
  `relations` entries on the others, and a palette claim. Saves heal missing records on load.
- Faction identity systems each save under their own key. Their ids in `saveSystem.js`
  (`faction_helix`, `faction_meridian`, `faction_concord`) are system names, not faction ids.

## 6. Where to change X

- A faction's name, start rep, ships, rivalries: its file in `src/data/factions/`.
- Colours: `FACTION_PALETTES` in `src/data/palettes.js`, then `FACTION_PALETTE_CLAIMS`.
- Standing amounts, tiers, bribes, decay, war speed: constants at the top of
  `src/systems/factions.js`.
- How a faction flies and fights: `src/data/factionDoctrines.js`, `factionContactGrammar.js`.
- How people treat the player after incidents: `src/data/factionConduct.js`.
- Who patrols a sector, berths: `src/data/factionPresence.js`, `factionBerths.js`.
- Which sector two factions fight over: `src/data/conflictZones.js`.
- A new treaty: `src/data/factionTreaties.js` plus the unique-wreck reward that sets its flag.

## Rival captain (nemesis)

`src/systems/nemesis.js` is the sole writer of `state.nemesis`; its schema and caps are in
`src/nemesis/model.js` (`NEMESIS_VERSION`, `LIMITS`, `OUTCOMES`; unknown versions throw).
`src/nemesis/learning.js` builds a model of the player's kill style (`classifyPlayerKill`,
`inferPlayerModel`, `prepareNemesisPlan`); `src/nemesis/encounterHost.js` returns spawn specs
(`buildNemesisSpawnSpecs`) and leaves spawning, damage and faction standing to their owners.
First contact comes `firstContactS` 180 after start; returns come 120 to 300 s later. The
rival retreats at hull 0.32 and surrenders at 0.18. A destroyed or lost captain does not
return; an escaped one does. Kit and style tables are in `src/data/nemesisRival.js`.
