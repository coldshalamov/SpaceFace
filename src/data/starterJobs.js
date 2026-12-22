// The four opening chains share the ordinary Helios board. The two plate-equipped
// starters split after their first writ. Old accepted ram jobs keep their terms.

export const STARTER_JOBS = Object.freeze([
  Object.freeze({
    id: 'starter_hitch',
    shipId: 'ship_kestrel',
    requiredModule: 'mod_drill_amp',
    // fh2-content-first-hour-hitch-iron-then-rope: ticket 1 is cut-then-rope. Step 2 is the rope
    // leg (objectiveOp `rope_deliver`, owned by missionObjectiveOps on the landed tow_recovery
    // seam); the three mining steps pay 420/640/1000 and iron qty 2, renumbered 1/3/4 behind it.
    // fh2-content-first-hour-hull-first-chains lifts the third mining step (step 4) from 840 to
    // 1000 so mining's completing ticket is no longer the lowest final-step pay. The rope leg pays
    // 520 — the Pelican first-tow rate for the same verb — so the landed chain still pays once per
    // step. Old saves (bag 2 or 3 from the pre-rope chain) load unchanged and simply repeat one
    // mining ticket; no save shape changes.
    steps: Object.freeze([
      Object.freeze({ step: 1, type: 'mining_quota', title: 'Cut iron for the dock repairs', cmdtyId: 'cmdty_ore_iron', qty: 2, rewardCr: 420 }),
      Object.freeze({ step: 2, type: 'tow_recovery', title: 'Rope the claim boulder into the hopper', objectiveOp: 'rope_deliver', claimBodyId: 'helios_boulder_mass', rewardCr: 520 }),
      Object.freeze({ step: 3, type: 'mining_quota', title: 'Cut replacement stock at the claim rim', cmdtyId: 'cmdty_ore_iron', qty: 2, rewardCr: 640 }),
      Object.freeze({ step: 4, type: 'mining_quota', title: 'Mine 2 iron at the outer seam', cmdtyId: 'cmdty_ore_iron', qty: 2, rewardCr: 1000 }),
    ]),
  }),
  Object.freeze({
    id: 'starter_pelican',
    shipId: 'ship_pelican',
    requiredModule: 'mod_winch_hd',
    // fh2-content-first-hour-hull-first-chains: pays kept at 520/760/960. Step 2 carries the
    // hazard-lane twist — the drifting claim-rim buoy is caught inside a hazard lane — as a
    // step param beside the tow row.
    steps: Object.freeze([
      Object.freeze({ step: 1, type: 'tow_recovery', title: 'Recover the loose 44-C lane buoy', rewardCr: 520 }),
      Object.freeze({ step: 2, type: 'tow_recovery', title: 'Catch the drifting claim-rim buoy', rewardCr: 760, hazardLane: true }),
      Object.freeze({ step: 3, type: 'tow_recovery', title: 'Recover the heavy buoy', rewardCr: 960 }),
    ]),
  }),
  Object.freeze({
    id: 'starter_mule',
    shipId: 'ship_mule',
    requiredModule: 'mod_ram_plate',
    // fh2-content-first-hour-hull-first-chains: raised from 500/740/940 to 560/800/1000 so the
    // Mule's ram chain is no longer paid below the Pelican's tow chain at any step. Step 1 is
    // the wall-of-drifters opener: it requires 3 rams (ramCount param on the step).
    steps: Object.freeze([
      Object.freeze({ step: 1, type: 'bounty_hunt', title: 'Ram the gate dodger', runnerName: 'Orrin Tollhand', rewardCr: 560, ramCount: 3 }),
      Object.freeze({ step: 2, type: 'escort', title: 'Glass freight — be the wall', rewardCr: 800,
        encounter: 'glass_freight',
        brief: 'Meet the glass hauler outside Helios. Slip one Mule length off its port side and take the hit, ram the raider or race the load home. No kill required. Dock after the hauler. 800 cr at full hull, 400 at half.' }),
      Object.freeze({ step: 3, type: 'bounty_hunt', title: 'Ram the claim-rim cutter', runnerName: 'Brask Ender', rewardCr: 1000 }),
    ]),
  }),
  Object.freeze({
    id: 'starter_wasp',
    shipId: 'ship_wasp',
    requiredModule: 'mod_ram_plate',
    steps: Object.freeze([
      Object.freeze({ step: 1, type: 'bounty_hunt', title: 'Ram the gate runner', runnerName: 'Nim Gatecut', rewardCr: 480 }),
      Object.freeze({ step: 2, type: 'bounty_hunt', title: 'Catch Joss on the blind side', runnerName: 'Joss Wire', rewardCr: 720,
        encounter: 'blind_pass',
        brief: 'Joss Wire hides behind a civilian hauler. Orbit its stern for a close pass or hang back and fire as it turns clear. Guns and plate both count. Hit the hauler and the witnesses can report you.' }),
      Object.freeze({ step: 3, type: 'bounty_hunt', title: 'Ram the third runner — she heard about you', runnerName: 'Vex Tollcut', rewardCr: 920 }),
    ]),
  }),
]);

export function starterJobForShip(shipId) {
  return STARTER_JOBS.find((job) => job.shipId === shipId) || null;
}

export function starterJobStepsDone(state, jobId) {
  const bag = state && state.missions && state.missions.starterJobStep;
  const n = bag && bag[jobId];
  return Number.isInteger(n) && n > 0 ? n : 0;
}

/**
 * FND-PLAY-ONE-OPENER: the first ticket is Kessler's 47-A sample leg for every
 * hull. The hull-specific starter chain is the SECOND ticket: it posts only
 * once 47-A is turned in (story beat 1, the beat-0 done flag, or the delivered
 * flag missions stamps at turn-in). A pilot already holding starter work from
 * an older build (a settled step or a live starterJob mission) is never
 * stranded by the gate.
 */
export function openingTicketSettled(state) {
  const story = state && state.story;
  if (!story) return false;
  const flags = story.flags || {};
  return (story.beatIndex | 0) >= 1 || flags.beat_0_done === true
    || flags.contract_47a_b0_delivered === true;
}

function starterChainAlreadyOpen(state, job) {
  if (starterJobStepsDone(state, job.id) >= 1) return true;
  const active = state && state.missions && state.missions.active;
  return Array.isArray(active) && active.some((jobRow) => jobRow
    && jobRow.source === 'starterJob' && jobRow.params?.starterJobId === job.id
    && jobRow.status === 'active');
}

export function nextStarterStep(state, shipId) {
  const job = starterJobForShip(shipId);
  if (!job) return null;
  if (!openingTicketSettled(state) && !starterChainAlreadyOpen(state, job)) return null;
  const step = job.steps[starterJobStepsDone(state, job.id)];
  return step ? { job, step } : null;
}

export function activeOwnedShip(state) {
  const player = state && state.player;
  if (!player || !Array.isArray(player.ownedShips) || !player.ownedShips.length) return null;
  const index = Number.isInteger(player.activeShipIndex) ? player.activeShipIndex : 0;
  return player.ownedShips[index] || player.ownedShips[0] || null;
}

export function shipCarriesModule(ship, moduleId) {
  if (!ship || !Array.isArray(ship.fittings)) return false;
  if (ship.fittings.includes(moduleId)) return true;
  // AL-LG-11: a scarred plate is the same hardware still carrying the mark.
  return moduleId === 'mod_ram_plate' && ship.fittings.includes('mod_ram_plate_scarred');
}

/** The plate starters share this objective line across the log, hail and waypoint. */
export function starterRamSentence(params) {
  if (!params || params.requiredModule !== 'mod_ram_plate' || params.starterEncounter === 'glass_freight') return null;
  const who = typeof params.markName === 'string' && params.markName
    ? params.markName
    : 'the runner';
  if (params.starterEncounter === 'blind_pass') return `Flank ${who} or fire when the civilian turns clear`;
  return params.ramCount > 1
    ? `Ram ${params.ramCount} runners, including ${who} — guns do not count`
    : `Ram ${who} — guns do not count`;
}

/** What the runner says when the Wasp closes. Null for every other writ. */
export function starterRamHail(params) {
  if (!starterRamSentence(params)) return null;
  if (params.starterEncounter === 'blind_pass') return 'Go on. Tell Traffic how you mistook a freighter for me.';
  return 'Put the plate on this hull. A gun is just noise.';
}

/**
 * True when a kill receipt is the Ram Plate. The live combat kill publishes the
 * plate on `presentation.impactLink.tag` and drops `weaponId` from that frozen
 * link. A hand-emitted `weaponId` / `tag` still counts so older proofs stay valid.
 * A tow-flail tag does not.
 */
export function starterRamKill(payload) {
  if (!payload || typeof payload !== 'object') return false;
  const presentation = payload.presentation && typeof payload.presentation === 'object'
    ? payload.presentation
    : null;
  const link = presentation && presentation.impactLink && typeof presentation.impactLink === 'object'
    ? presentation.impactLink
    : null;
  const names = [
    payload.weaponId,
    payload.tag,
    presentation && presentation.weaponId,
    payload.provenance && payload.provenance.weaponId,
    payload.provenance && payload.provenance.tag,
    link && link.weaponId,
    link && link.tag,
  ];
  for (const name of names) {
    if (name === 'mod_ram_plate' || name === 'ram_plate') return true;
  }
  return false;
}


/** The starter step the dock beat stamps: the active hull chain step 1 is on the Helios board. */
export const STARTER_TICKET_OFFERED = 'starter_ticket_offered';

// Episode one (fh2-content-first-hour-yard-raid-round) joins the starter board once the active
// hull's first ticket step is settled — the yard raid is the first real fight, offered after the
// opening ticket, never before. The episode row itself lives in src/data/adventureEpisodes.js;
// this file owns only the gate and the id the board sync posts. No objective op: completion is
// the `episode:cleared` event the episode-frame runner emits (unlanded); a cleared episode is
// no longer offered. The hitch-iron-then-rope and first-board dep payloads are unlanded, so the
// gate reads the landed chain directly: step 1 settled for whichever hull is active.
export const STARTER_EPISODE_ID = 'episode_yard_raid';

// Episode two (fh2-content-first-hour-sluice-run-episode) is the second tier of the starter
// board: it posts only once episode one is cleared in this save (the row's `requires`), and
// stops posting once it is itself cleared. Same seam as episode one — the cleared bag in
// `missions.episodes`, written by the unlanded episode-frame runner's `episode:cleared`.
export const SLUICE_RUN_EPISODE_ID = 'episode_sluice_run';

function episodeClearedAt(state, episodeId) {
  const cleared = state && state.missions && state.missions.episodes
    && state.missions.episodes[episodeId];
  return cleared && cleared.clearedAt != null ? cleared.clearedAt : null;
}

/** True when the yard-raid episode may be posted on the Helios starter board for this save. */
export function starterEpisodeOfferReady(state) {
  const ship = activeOwnedShip(state);
  if (!ship) return false;
  const job = starterJobForShip(ship.defId);
  if (!job || starterJobStepsDone(state, job.id) < 1) return false;
  return episodeClearedAt(state, STARTER_EPISODE_ID) == null;
}

/** True when the sluice-run episode may be posted: yard raid cleared, sluice run not yet. */
export function sluiceRunEpisodeOfferReady(state) {
  if (!activeOwnedShip(state)) return false;
  if (episodeClearedAt(state, STARTER_EPISODE_ID) == null) return false;
  return episodeClearedAt(state, SLUICE_RUN_EPISODE_ID) == null;
}

/** The starter-episode rows ready to post on the Helios board, in episode order. */
export function starterEpisodeOfferIdsReady(state) {
  const ids = [];
  if (starterEpisodeOfferReady(state)) ids.push(STARTER_EPISODE_ID);
  if (sluiceRunEpisodeOfferReady(state)) ids.push(SLUICE_RUN_EPISODE_ID);
  return ids;
}

// The fixed first board (fh2-content-first-hour-first-board-and-faction-cap): after the opening
// ticket is offered, the Helios board leads with three authored tickets — one per verb (rope,
// ram, mine) — so the first choice is which way to fly, not a wall of rolled rows. The rows
// ride the ordinary offer types (tow_recovery / bounty_hunt / mining_quota) through the landed
// board sync in missionBoardOps, behind the pinned starter step and the episode rows; each
// names its posting faction, and the board sync only posts rows whose faction is inside the
// first-hour cap owned by factionPresence.js. Pays reuse the landed chain rates for the same
// verb (rope 520 first-tow, ram 500 first writ, iron 420 first cut). The board stays authored
// until three starter tickets are settled (the landed starterJobStep bag — no new save shape);
// a save at three or more, or with no starter hull active, reads the ordinary rolled board.
// The ram row follows the landed starter-ram convention: readable by any hull, refused at
// accept without the plate. The five-beats onboarding sequence lands the ticket offer at the
// first dock (dock beat completion stamps STARTER_TICKET_OFFERED and builds the board), so
// "after the ticket" here reads that same landed starter-step state.
export const FIRST_BOARD_DONE_TICKETS = 3;

export const FIRST_BOARD_TICKETS = Object.freeze([
  Object.freeze({
    id: 'first_board_rope', verb: 'rope', type: 'tow_recovery', factionId: 'faction_scn',
    title: 'Rope the drifting claim buoy home', rewardCr: 520,
  }),
  Object.freeze({
    id: 'first_board_ram', verb: 'ram', type: 'bounty_hunt', factionId: 'faction_fulfillment',
    title: 'Ram the lane runner', runnerName: 'Kestrel Vale', requiredModule: 'mod_ram_plate',
    rewardCr: 500,
  }),
  Object.freeze({
    id: 'first_board_mine', verb: 'mine', type: 'mining_quota', factionId: 'faction_pitborn',
    title: 'Cut 2 iron for the yards', cmdtyId: 'cmdty_ore_iron', qty: 2, rewardCr: 420,
  }),
]);

/** True while the authored first board leads the Helios board for this save. */
export function firstBoardActive(state) {
  const ship = activeOwnedShip(state);
  if (!ship) return false;
  const job = starterJobForShip(ship.defId);
  if (!job) return false;
  // The board opens after Kessler's ticket is turned in (and after the
  // career origins appear at the bar — careerOrigins gates on the same fact).
  if (!openingTicketSettled(state) && starterJobStepsDone(state, job.id) < 1) return false;
  return starterJobStepsDone(state, job.id) < FIRST_BOARD_DONE_TICKETS;
}
