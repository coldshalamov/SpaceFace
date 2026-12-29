// The four opening chains share the ordinary Helios board. The two plate-equipped
// starters split after their first writ. Old accepted ram jobs keep their terms.

export const STARTER_JOBS = Object.freeze([
  Object.freeze({
    id: 'starter_hitch',
    shipId: 'ship_kestrel',
    requiredModule: 'mod_mining_laser_s',
    // Rope first: Kessler's first payment is the Swing Drive, and the boulder round the iron tooth
    // is where it shows. One iron ticket, then two that want the Rope with raiders close by.
    // Old saves (one count per hull, no step names) load unchanged: a pilot who had cut the first
    // iron gets the rope job next, the rest carry on from the same number, and four stays finished.
    // Readers find a step by its type, so a job taken under the old order still plays out.
    // `withPart` is the line the board adds while the hull carries that part.
    steps: Object.freeze([
      Object.freeze({ step: 1, type: 'tow_recovery', title: 'Rope the claim boulder into the hopper', objectiveOp: 'rope_deliver', claimBodyId: 'helios_boulder_mass', rewardCr: 520,
        withPart: Object.freeze({ defId: 'mod_swing_drive_s', line: 'Boost on a tight Rope and the Swing Drive whips you round the boulder.' }) }),
      Object.freeze({ step: 2, type: 'mining_quota', title: 'Cut iron for the dock repairs', cmdtyId: 'cmdty_ore_iron', qty: 2, rewardCr: 560 }),
      Object.freeze({ step: 3, type: 'demolition', title: 'Throw a rock through the toll tower', variant: 'guarded_tower', rewardCr: 760 }),
      Object.freeze({ step: 4, type: 'rescue_under_fire', title: 'Rope the yard crew out from under the raiders', variant: 'open_pull', rewardCr: 1000 }),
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
    // the wall-of-drifters opener: it requires 3 rams (ramCount param on the step), flown as a pack
    // close enough for one Snarl web to tie together.
    steps: Object.freeze([
      Object.freeze({ step: 1, type: 'bounty_hunt', title: 'Ram the gate dodger', runnerName: 'Orrin Tollhand', rewardCr: 560, ramCount: 3,
        withPart: Object.freeze({ defId: 'wpn_snarl_s', line: 'Web them together first and one run of the bow takes the lot.' }) }),
      Object.freeze({ step: 2, type: 'escort', title: 'Bring the glass hauler home', rewardCr: 800,
        encounter: 'glass_freight',
        brief: 'Cover the glass hauler back to Helios. Cutter to port. Dock after the hauler. Broken glass and hull damage both come out of your pay.' }),
      Object.freeze({ step: 3, type: 'bounty_hunt', title: 'Ram the claim-rim cutter', runnerName: 'Brask Ender', rewardCr: 1000 }),
    ]),
  }),
  Object.freeze({
    id: 'starter_wasp',
    shipId: 'ship_wasp',
    requiredModule: 'mod_ram_plate',
    steps: Object.freeze([
      Object.freeze({ step: 1, type: 'bounty_hunt', title: 'Ram the gate runner', runnerName: 'Nim Gatecut', rewardCr: 480,
        withPart: Object.freeze({ defId: 'wpn_concussion_cannon_s', line: 'One Concussion Cannon hit sets him spinning. Ram him before he straightens.' }) }),
      Object.freeze({ step: 2, type: 'bounty_hunt', title: 'Catch Joss on the blind side', runnerName: 'Joss Wire', rewardCr: 720,
        encounter: 'blind_pass',
        brief: 'Joss Wire’s hiding behind a hauler outside Helios. Ram or shoot when he clears the stern. Hit the hauler and somebody’ll talk.' }),
      Object.freeze({ step: 3, type: 'bounty_hunt', title: 'Ram Vex Tollcut', runnerName: 'Vex Tollcut', rewardCr: 920 }),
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

// The Helios rig shelf follows 47-A. A pilot already paid on an older hull
// chain keeps access even if the save predates the shared opener.
export function starterTicketSettled(state) {
  return openingTicketSettled(state) || STARTER_JOBS.some(({ id }) => starterJobStepsDone(state, id) > 0);
}

export function nextStarterStep(state, shipId) {
  const job = starterJobForShip(shipId);
  if (!job) return null;
  const done = starterJobStepsDone(state, job.id);
  let step = job.steps[done];
  // A Hitch that cut its iron first, under the older order, is owed the rope job and not more iron.
  if (step?.cmdtyId && (state.missions?.receipts || []).some((r) => r?.type === step.type
    && r.sourceOfferId === `starter-${job.id}-${done}`)) step = { ...job.steps[0], step: step.step };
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
  return 'Come closer. I can’t hear you over those guns.';
}

// What the pilot's bow leaves on a kill: the plate itself, the Mule's blade on a ship it threw, and
// a ship broken by one already knocked flying. A tow-flail tag is not among them.
const RAM_KILL_NAMES = new Set(['mod_ram_plate', 'ram_plate', 'blade_throw', 'chain_impact']);

/**
 * True when a kill receipt is the pilot's ram. The live combat kill publishes its tag on
 * `presentation.impactLink.tag` and drops `weaponId` from that frozen link. A hand-emitted
 * `weaponId` / `tag` still counts so older proofs stay valid. A ship that breaks on the pilot's
 * own hull counts whoever was driving: meeting it nose to nose is the ram.
 */
export function starterRamKill(payload, playerId = null) {
  if (!payload || typeof payload !== 'object') return false;
  if (playerId != null && payload.impactorId === playerId) return true;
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
  return names.some((name) => RAM_KILL_NAMES.has(name));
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
// ram, run) — so the first choice is which way to fly, not a wall of rolled rows. The rows
// ride the ordinary offer types (tow_recovery / bounty_hunt / race) through the landed
// board sync in missionBoardOps, behind the pinned starter step and the episode rows; each
// names its posting faction, and the board sync only posts rows whose faction is inside the
// first-hour cap owned by factionPresence.js. The run is a verb every hull has from the yard;
// iron is one step of the Hitch's own chain and never a second ticket here. The board stays authored
// until three starter tickets are settled (the landed starterJobStep bag — no new save shape);
// a save at three or more, or with no starter hull active, reads the ordinary rolled board.
// The ram row posts only while the hull carries the plate, so the Hitch leads with two. The
// five-beats onboarding sequence lands the ticket offer at the first dock (dock beat completion
// stamps STARTER_TICKET_OFFERED and builds the board), so "after the ticket" here reads that same
// landed starter-step state.
export const FIRST_BOARD_DONE_TICKETS = 3;
// The buoy drifts across the far shoulder of Mass of Another Age (-220, 560).
// A straight pull toward Helios catches the bow. Either flank has room for the line.
export const FIRST_BOARD_BUOY = Object.freeze({
  id: 'first_board_rope', version: 1, label: 'Drifting claim buoy', mass: 18,
  pos: Object.freeze({ x: -336, z: 598 }), drift: Object.freeze({ x: 1.1, z: 1.7 }),
  brief: 'Find the lit buoy beyond the tanker at Checkpoint Niner. The gravity range pulls it away. Rope it, then tow or sling it into the Helios yard.',
  objective: 'Tow the claim buoy to Helios or sling it into the yard',
});

// Older accepted tickets have a rolled slag core or freighter with its own terms.
export function isFirstBoardBuoy(m) {
  return m?.source === 'firstBoard' && m.type === 'tow_recovery'
    && m.destSectorId === 'sector_helios_prime' && m.destStationId === 'station_helios'
    && m.params?.firstBoardId === FIRST_BOARD_BUOY.id && m.params.firstBoardVerb === 'rope'
    && m.params.claimBuoyVersion === FIRST_BOARD_BUOY.version && !m.params.starterJobId;
}

export const STARTER_WORKDAY_VERSION = 1;
export const OUTER_YARD_ORDER = Object.freeze({
  objective: 'Tow a pod to Helios or beat both raiders and reel it in',
  attached: 'Dock with the pod or beat both raiders and reel it in',
});
const CLAIM_BUOY = Object.freeze({ load: 'claim buoy', objective: FIRST_BOARD_BUOY.objective });
const CLAIM_BOULDER = Object.freeze({ load: 'claim boulder',
  objective: 'Rope the boulder into the hopper or dock with it in tow.' });
const WINCH_BUOY = Object.freeze({ load: 'lane buoy',
  objective: 'Winch the buoy to Helios. Dock with the line attached.' });

// Starter tickets inherit a rolled tow variant. Its generic cargo and delivery
// methods do not describe the actual body that the work site supplies.
export function starterPhysicalOrder(m) {
  if (isFirstBoardBuoy(m)) return CLAIM_BUOY;
  if (m?.source !== 'starterJob' || m.destStationId !== 'station_helios'
    || m.destSectorId !== 'sector_helios_prime') return null;
  const p = m.params;
  if (m.type === 'tow_recovery' && p?.starterJobId === 'starter_hitch') return CLAIM_BOULDER;
  if (p?.starterWorkdayVersion !== STARTER_WORKDAY_VERSION) return null;
  if (m.type === 'tow_recovery' && p.starterJobId === 'starter_pelican'
    && p.requiredModule === 'mod_winch_hd' && Number.isInteger(p.starterStep)
    && starterJobForShip('ship_pelican').steps[p.starterStep - 1]?.type === m.type) return WINCH_BUOY;
  if (m.type === 'rescue_under_fire' && p.starterJobId === 'starter_hitch'
    && p.rescueFrameId === 'poi_helios_yard') return OUTER_YARD_ORDER;
  return null;
}

export const FIRST_BOARD_TICKETS = Object.freeze([
  Object.freeze({
    id: FIRST_BOARD_BUOY.id, verb: 'rope', type: 'tow_recovery', factionId: 'faction_scn',
    title: 'Rope the drifting claim buoy home', rewardCr: 520,
  }),
  Object.freeze({
    id: 'first_board_ram', verb: 'ram', type: 'bounty_hunt', factionId: 'faction_fulfillment',
    title: 'Ram the lane runner', runnerName: 'Kestrel Vale', requiredModule: 'mod_ram_plate',
    rewardCr: 500,
  }),
  Object.freeze({
    id: 'first_board_run', verb: 'run', type: 'race', factionId: 'faction_pitborn',
    title: 'Run the outbound gates on the clock', rewardCr: 420,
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
