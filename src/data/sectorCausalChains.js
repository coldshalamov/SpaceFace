// Sector causal chains — the authored staged stories that unfold around the player in a sector
// other than Ceres. Data only: the choreography timer lives in `traffic.js` (`SECTOR_CAUSAL_CHAINS`),
// which reads this table, runs each chain on the same hard cap (two live links) and the same cycle
// gap as the Ceres chain, and binds every link to the sector's authored cast by actor slot id.
//
// A link here is one catalog microevent (design/incubator/microevent_library/catalog/*.json): the
// phase names, durations and visible-signal cues are the catalog's own, so the existing target
// panel, hail STATUS and signature-VFX cue readers show it with no new presentation code. Ceres
// owns eleven catalog ids; every sector's chain here borrows none of them and none of each
// other's, so the wired list in INTEGRATION.md stays an honest count and no id means two
// different stories.
//
// Link shape (same as the Ceres chain): { id, actorSlots, requires, seedAtPhase, seeds,
// interruptSeeds, jobHints, phases }. A seed is planted when its link enters `seedAtPhase`, and on
// every terminal outcome too (`interruptSeeds` when the story diverges), so a lost hull degrades
// the chain instead of stalling it.
import {
  HELIOS_ACTIVITY_SECTOR_ID,
  PALLAS_ACTIVITY_SECTOR_ID,
  SEDNA_ACTIVITY_SECTOR_ID,
  SKER_ACTIVITY_SECTOR_ID,
  TETHYS_ACTIVITY_SECTOR_ID,
  VESTA_ACTIVITY_SECTOR_ID,
} from './sectorActivityPockets.js';

// ── Dione Lane: "the convoy day" ─────────────────────────────────────────────────────────────────
// The Lane's zone copy promises this afternoon twice over: the station chart note reads "Convoy
// contracts leave after customs clears the lane", the pocket comment reads "the southbound convoy
// stages from" the relay manifest pod, and "tolls fund the patrols" names the escort. Until this
// chain the promise was wallpaper — the convoy hauler staged at the pod on an endless loop and
// nothing ever left. The catalog's ev_convoy_forms_up is that promise made visible, flown by the
// three authored hulls that already work the Lane:
//
//   logistics  ev_convoy_forms_up  the convoy forms at the manifest pod, the toll patrol takes the
//                                  flank, the spine wake ripples down the line, and the convoy
//                                  rolls out south (convoy hauler, exchange hauler, toll patrol)
//
// The catalog casts three haulers plus an escort; the Lane flies two haulers and the patrol, so
// the formation runs on the catalog's own written fallback ("a hauler despawns in line: gap
// closes, convoy departs smaller") — one hull short, same shape. The convoy hauler reaffirms its
// authored staging run throughout (the manifest leg IS the gather, the south leg IS the depart);
// the exchange hauler slots into line by the redirect seam (it closes on the staging hull and is
// released back to its lane run); the patrol takes the flank the same way.
//
// One link, so the cycle is the afternoon itself: forms (~60 s), rolls out (~90 s), the desk
// posts one line, and after the shared gap the next lot forms. Escort lost before the spine
// lights plants convoy_bare, and the news line reads the honest branch — the slot sat empty —
// instead of claiming a departure nobody saw. No phase mints cargo or pickups: choreography
// only, like Helios and Vesta.
const DIONE_CONVOY_HAULER = 'dione_convoy_hauler';
const DIONE_EXCHANGE_HAULER = 'dione_exchange_hauler';
const DIONE_TOLL_PATROL = 'dione_toll_patrol';
export const DIONE_LANE_SECTOR_ID = 'sector_dione_lane';

export const DIONE_CAUSAL_CHAIN = Object.freeze([
  Object.freeze({
    id: 'ev_convoy_forms_up',
    actorSlots: Object.freeze([DIONE_CONVOY_HAULER, DIONE_EXCHANGE_HAULER, DIONE_TOLL_PATROL]),
    requires: Object.freeze([]),
    seedAtPhase: 'spine_up',
    seeds: Object.freeze(['convoy_formed']),
    // Escort lost or skipped: the formation fell through — the honest line is the empty slot,
    // not a departure nobody saw.
    interruptSeeds: Object.freeze(['convoy_bare']),
    jobHints: Object.freeze([
      Object.freeze({
        actorSlotId: DIONE_CONVOY_HAULER,
        reaffirm: true,
        phases: Object.freeze(['gather', 'escort_arrives', 'spine_up', 'depart']),
      }),
      Object.freeze({
        actorSlotId: DIONE_EXCHANGE_HAULER,
        subjectSlotId: DIONE_CONVOY_HAULER,
        phases: Object.freeze(['gather', 'escort_arrives', 'spine_up']),
      }),
      Object.freeze({
        actorSlotId: DIONE_EXCHANGE_HAULER,
        reaffirm: true,
        phases: Object.freeze(['depart']),
      }),
      Object.freeze({
        actorSlotId: DIONE_TOLL_PATROL,
        subjectSlotId: DIONE_CONVOY_HAULER,
        phases: Object.freeze(['escort_arrives', 'spine_up']),
      }),
      Object.freeze({
        actorSlotId: DIONE_TOLL_PATROL,
        reaffirm: true,
        phases: Object.freeze(['depart']),
      }),
    ]),
    phases: Object.freeze([
      Object.freeze({ name: 'gather', durationS: 45, cue: 'heavy_burn' }),
      Object.freeze({ name: 'escort_arrives', durationS: 15, cue: 'on_the_pin' }),
      Object.freeze({ name: 'spine_up', durationS: 10, cue: 'spine_wake' }),
      Object.freeze({ name: 'depart', durationS: 20, cue: 'heavy_burn' }),
    ]),
  }),
]);

function dioneCycleNewsText(seeds) {
  return seeds && seeds.convoy_formed === true
    ? 'Dione customs cleared the lane and the convoy formed at the relay pod, rolled out south under its toll watch.'
    : 'Dione customs cleared the lane; the convoy slot at the relay pod sat empty.';
}

// ── Helios Prime: "claim day" ───────────────────────────────────────────────────────────────────
// The starter harbour already flies four authored hulls (sectorActivityPockets.js): a seam miner
// and the fence who wants its cargo on the Sanctioned Claim, and a freight hauler with the customs
// patrol on the freight spine by the tally post. The chain strings four catalog events across
// them, one per category, so the neighbourhood reads as one afternoon rather than four loops:
//
//   work      ev_prospector_stakes_claim  the seam miner hunts a rock and fires a stake      (miner)
//   law       ev_customs_pullover         customs flags the freight hauler down and walks it aside (patrol, hauler)
//   civilian  ev_prospectors_posture      the fence turns up and the two fly the argument    (miner, fence)
//   crime     ev_claim_jump               the loser works the staked rock while the owner is away (fence, miner)
//
// The stake opens the cycle (the catalog's own composability: the posture and the jump are both
// downstream of a staked rock). The pullover waits on the same stake — a staked claim is a claim
// worth watching the freight spine for — and runs in parallel there, where the opening position is.
// The Helios hauler is not guaranteed a manifest when customs reaches it, so nothing in this chain
// (or its news line) claims a cargo: the beat is the stop and the walk-around, not the hold.
//
// Catalog boundaries recorded here, same discipline as the Ceres chain: the claim-mark prop, the
// field-slot owner id and the second stake after a won jump stay unwired (no claim-mark object
// seam yet); the pullover's inspection point and orbit ride the patrol's existing job redirect
// (it closes on the hauler and is released back to its beat), not a new off-lane waypoint; the
// jump's "fight" branch is not staged — the fence yields, nobody fires.
// The first stake now exposes a real rich face through heliosClaimOpening: its finite work
// window starts on the player's approach after the optional rail, and fieldDepletion remembers
// worked/missed outcomes. Later choreography cycles never re-arm that first-visit reward.
//
// Cue honesty: two catalog lamps read as hull failure in the hail STATUS table (the discord lamp,
// the spine wake). The catalog's cues are kept for the signature VFX; contactHail.js carries
// phase-scoped means for those three phases so no hull claims a failure it does not have.

const HELIOS_SEAM_MINER = 'helios_seam_miner';
const HELIOS_SEAM_FENCE = 'helios_seam_fence';
const HELIOS_FREIGHT_HAULER = 'helios_freight_hauler';
const HELIOS_CUSTOMS_PATROL = 'helios_customs_patrol';

export const HELIOS_CAUSAL_CHAIN = Object.freeze([
  Object.freeze({
    // work, next20: "a tiny hull that hunts like a surveyor but is dressed like a miner - and then
    // it SHOOTS the rock". The stake phase is the find the rest of the afternoon answers.
    id: 'ev_prospector_stakes_claim',
    actorSlots: Object.freeze([HELIOS_SEAM_MINER]),
    requires: Object.freeze([]),
    seedAtPhase: 'stake',
    seeds: Object.freeze(['claim_staked']),
    // Miner lost mid-hunt: the rock was still read, so the dispute downstream still has a subject.
    interruptSeeds: Object.freeze(['claim_staked']),
    // The miner already works the seam through its authored extraction job — reaffirm only.
    jobHints: Object.freeze([
      Object.freeze({
        actorSlotId: HELIOS_SEAM_MINER,
        reaffirm: true,
        phases: Object.freeze(['hunt', 'stake', 'circle', 'leave_or_cut']),
      }),
    ]),
    phases: Object.freeze([
      Object.freeze({ name: 'hunt', durationS: 20, cue: 'reading_the_dark' }),
      Object.freeze({ name: 'stake', durationS: 5, cue: null }),
      Object.freeze({ name: 'circle', durationS: 15, cue: 'clean_burn' }),
      Object.freeze({ name: 'leave_or_cut', durationS: 15, cue: 'blind_cone' }),
    ]),
  }),
  Object.freeze({
    // law, next20: customs flags a hauler down on the freight spine, walks it aside and inspects
    // it. The patrol closes on the hauler for the whole stop (the Ceres patrol-scan redirect,
    // generalized) and is released back to its beat when the link ends.
    id: 'ev_customs_pullover',
    actorSlots: Object.freeze([HELIOS_CUSTOMS_PATROL, HELIOS_FREIGHT_HAULER]),
    requires: Object.freeze(['claim_staked']),
    seedAtPhase: 'inspect',
    seeds: Object.freeze(['hauler_inspected']),
    // Aborted inspection (a hull lost): the catalog's "visible unexamined marker" — the hauler
    // went through unread, and the cycle's news line says so.
    interruptSeeds: Object.freeze(['lot_unread']),
    jobHints: Object.freeze([
      Object.freeze({
        actorSlotId: HELIOS_CUSTOMS_PATROL,
        subjectSlotId: HELIOS_FREIGHT_HAULER,
        phases: Object.freeze(['flag_down', 'pull_aside', 'inspect', 'wave_on']),
      }),
    ]),
    phases: Object.freeze([
      Object.freeze({ name: 'flag_down', durationS: 15, cue: 'on_the_pin' }),
      Object.freeze({ name: 'pull_aside', durationS: 20, cue: 'stacking' }),
      Object.freeze({ name: 'inspect', durationS: 40, cue: 'on_the_pin' }),
      Object.freeze({ name: 'wave_on', durationS: 10, cue: 'spine_wake' }),
    ]),
  }),
  Object.freeze({
    // civilian, standard: "two small hulls circling one rock in OPPOSITE directions - the geometry
    // of disagreement". The fence plays the second prospector: it already shadows the miner on its
    // authored route, so the argument is flown on rails the cast already has.
    id: 'ev_prospectors_posture',
    actorSlots: Object.freeze([HELIOS_SEAM_MINER, HELIOS_SEAM_FENCE]),
    requires: Object.freeze(['claim_staked']),
    seedAtPhase: 'break',
    seeds: Object.freeze(['stake_contested']),
    interruptSeeds: Object.freeze(['stake_contested']),
    jobHints: Object.freeze([
      Object.freeze({
        actorSlotId: HELIOS_SEAM_MINER,
        reaffirm: true,
        phases: Object.freeze(['simultaneous_claim', 'posture', 'break', 'settle']),
      }),
      Object.freeze({
        actorSlotId: HELIOS_SEAM_FENCE,
        reaffirm: true,
        phases: Object.freeze(['simultaneous_claim', 'posture', 'break', 'settle']),
      }),
    ]),
    phases: Object.freeze([
      Object.freeze({ name: 'simultaneous_claim', durationS: 15, cue: 'stacking' }),
      Object.freeze({ name: 'posture', durationS: 40, cue: 'clean_burn' }),
      Object.freeze({ name: 'break', durationS: 20, cue: 'breaking_the_pattern' }),
      Object.freeze({ name: 'settle', durationS: 20, cue: 'blind_cone' }),
    ]),
  }),
  Object.freeze({
    // crime, standard: the catalog names this the posture's tomorrow ("the loser leaves knowing
    // exactly where a rich rock is and who owns it thinly"). The fence works the staked rock while
    // its owner is away; the owner returns and pushes; the jumper yields. Nobody fires.
    id: 'ev_claim_jump',
    actorSlots: Object.freeze([HELIOS_SEAM_FENCE, HELIOS_SEAM_MINER]),
    requires: Object.freeze(['stake_contested']),
    seedAtPhase: 'owner_returns',
    seeds: Object.freeze(['claim_jumped']),
    interruptSeeds: Object.freeze(['claim_jumped']),
    jobHints: Object.freeze([
      Object.freeze({
        actorSlotId: HELIOS_SEAM_FENCE,
        reaffirm: true,
        phases: Object.freeze(['poach', 'owner_returns', 'push', 'yield_or_fight']),
      }),
      Object.freeze({
        actorSlotId: HELIOS_SEAM_MINER,
        reaffirm: true,
        phases: Object.freeze(['poach', 'owner_returns', 'push', 'yield_or_fight']),
      }),
    ]),
    phases: Object.freeze([
      Object.freeze({ name: 'poach', durationS: 30, cue: 'blind_cone' }),
      Object.freeze({ name: 'owner_returns', durationS: 15, cue: 'stacking' }),
      Object.freeze({ name: 'push', durationS: 25, cue: 'blind_cone' }),
      Object.freeze({ name: 'yield_or_fight', durationS: 20, cue: 'breaking_the_pattern' }),
    ]),
  }),
]);

function heliosCycleNewsText(seeds) {
  // lot_unread is the only seed that diverges the cycle's story: customs lost a hull mid-stop.
  return seeds && seeds.lot_unread === true
    ? 'Helios customs waves a hauler on unread; the Sanctioned Claim argues over a stake.'
    : 'Helios customs pulls another hauler aside; the Sanctioned Claim argues over a stake.';
}

// ── Tethys Junction: "the quiet handoff" ─────────────────────────────────────────────────────────
// The junction already flies eight authored hulls (sectorActivityPockets.js): a toll hauler
// holding in the checkpoint queue under the gate patrol, a lane convoy and its lane patrol, the
// Quiet Cache's keeper and the runner it loads, and the customs-log pair picking seized hulks.
// The chain strings five catalog events across them so the afternoon reads as one story rather
// than five loops — and the story is the catalog's own composability:
//
//   logistics  ev_tanker_holds_for_berth  the queue is the queue: a heavy hull parked and waiting (toll hauler)
//   law        ev_patrol_shift_change     the watch passes the pin while the gate is busiest    (both patrols)
//   crime      ev_criminal_handoff        the keeper meets the runner inside the hole that opens (cache pair)
//   law        ev_smuggler_breaks         the lane patrol runs the runner down; it dumps the load (patrol, runner)
//   civilian   ev_observation_stop        the surveyor drifts to the hulk face and looks         (log surveyor)
//
// The catalog names the hole the shift change opens — "time crimes to the pass-the-pin moment" —
// so the handoff waits on watch_passed, and pursuit follows the attempted exchange window.
// cargo_moved is an anti-softlock choreography seed, not proof of a physical cargo transfer.
// The observation stop is the day's coda: the log yard is where the law's work ends up, so it
// follows the bolt.
//
// Catalog boundaries recorded here, same discipline as the other chains: the handoff's
// tail-to-tail parking pose and the patrol's abeam pass ride the job-redirect seam (an actor
// closes on its subject and the restored authored job is the departure leg — no formation
// layer); the three-piece swap and the jettison spray are REAL pickups minted by the traffic
// owner's phase effects on the standard pipeline (player-grabbable; nobody mints cargo onto a
// hull). The catalog's spawn legs — a relief hull from the station, the second smuggler party,
// marker props — stay unwired: the chain binds the authored cast only, like Helios.
const TETHYS_TOLL_HAULER = 'tethys_toll_hauler';
const TETHYS_CUSTOMS_PATROL = 'tethys_customs_patrol';
const TETHYS_LANE_PATROL = 'tethys_lane_patrol';
const TETHYS_QUIET_RUNNER = 'tethys_quiet_runner';
const TETHYS_QUIET_KEEPER = 'tethys_quiet_keeper';
const TETHYS_LOG_SURVEYOR = 'tethys_log_surveyor';

export const TETHYS_CAUSAL_CHAIN = Object.freeze([
  Object.freeze({
    // logistics, next20: "a heavy hull parked in the open pointing at a station and refusing to
    // close — the pose IS the queue". The toll hauler's authored job is already the queue-hold
    // run, so the whole link is reaffirm — the authored cast performs the wait on rails.
    id: 'ev_tanker_holds_for_berth',
    actorSlots: Object.freeze([TETHYS_TOLL_HAULER]),
    requires: Object.freeze([]),
    seedAtPhase: 'cleared',
    seeds: Object.freeze(['berth_held']),
    // The wait still happened even if the hull is lost on the approach — the queue had a body.
    interruptSeeds: Object.freeze(['berth_held']),
    jobHints: Object.freeze([
      Object.freeze({
        actorSlotId: TETHYS_TOLL_HAULER,
        reaffirm: true,
        phases: Object.freeze(['arrive_hold', 'queue_visible', 'cleared', 'approach']),
      }),
    ]),
    phases: Object.freeze([
      Object.freeze({ name: 'arrive_hold', durationS: 20, cue: 'on_the_pin' }),
      Object.freeze({ name: 'queue_visible', durationS: 40, cue: null }),
      Object.freeze({ name: 'cleared', durationS: 10, cue: 'spine_wake' }),
      Object.freeze({ name: 'approach', durationS: 25, cue: 'stacking' }),
    ]),
  }),
  Object.freeze({
    // law, first15: the lane patrol is the relief — it leaves its lane beat, closes on the gate
    // patrol's corner, and the pin passes between two hulls already in the sky. The stand_down
    // is both hulls back on their authored beats (the redirect restores at link end).
    id: 'ev_patrol_shift_change',
    actorSlots: Object.freeze([TETHYS_CUSTOMS_PATROL, TETHYS_LANE_PATROL]),
    requires: Object.freeze(['berth_held']),
    seedAtPhase: 'pass_the_pin',
    seeds: Object.freeze(['watch_passed']),
    // The watch changed or tried to; the hole the smuggler works opened either way.
    interruptSeeds: Object.freeze(['watch_passed']),
    jobHints: Object.freeze([
      Object.freeze({
        actorSlotId: TETHYS_CUSTOMS_PATROL,
        reaffirm: true,
        phases: Object.freeze(['hold_short', 'relief_inbound', 'pass_the_pin', 'stand_down']),
      }),
      Object.freeze({
        actorSlotId: TETHYS_LANE_PATROL,
        subjectSlotId: TETHYS_CUSTOMS_PATROL,
        phases: Object.freeze(['relief_inbound', 'pass_the_pin']),
      }),
      Object.freeze({
        actorSlotId: TETHYS_LANE_PATROL,
        reaffirm: true,
        phases: Object.freeze(['hold_short', 'stand_down']),
      }),
    ]),
    phases: Object.freeze([
      Object.freeze({ name: 'hold_short', durationS: 15, cue: 'on_the_pin' }),
      Object.freeze({ name: 'relief_inbound', durationS: 20, cue: 'clean_burn' }),
      Object.freeze({ name: 'pass_the_pin', durationS: 8, cue: 'on_the_pin' }),
      Object.freeze({ name: 'stand_down', durationS: 15, cue: 'clean_burn' }),
    ]),
  }),
  Object.freeze({
    // crime, next20: "the oldest hole in every guard schedule". The keeper leaves its stash
    // sweep, closes on the runner's hold, and the swap drops three real contraband pickups in
    // the gap — grabbable evidence, the catalog's "three pickups cross the gap one at a time".
    // The part is the restore: both hulls return to their authored routes on different bearings.
    id: 'ev_criminal_handoff',
    actorSlots: Object.freeze([TETHYS_QUIET_RUNNER, TETHYS_QUIET_KEEPER]),
    requires: Object.freeze(['watch_passed']),
    seedAtPhase: 'swap',
    seeds: Object.freeze(['cargo_moved']),
    // Interrupted, the meet still leaves cargo loose — "the pickups stay; evidence" — so the
    // pursuit downstream keeps its subject either way.
    interruptSeeds: Object.freeze(['cargo_moved']),
    jobHints: Object.freeze([
      Object.freeze({
        actorSlotId: TETHYS_QUIET_RUNNER,
        reaffirm: true,
        phases: Object.freeze(['converge', 'standoff', 'swap', 'part']),
      }),
      Object.freeze({
        actorSlotId: TETHYS_QUIET_KEEPER,
        subjectSlotId: TETHYS_QUIET_RUNNER,
        phases: Object.freeze(['converge', 'standoff', 'swap']),
      }),
      Object.freeze({
        actorSlotId: TETHYS_QUIET_KEEPER,
        reaffirm: true,
        phases: Object.freeze(['part']),
      }),
    ]),
    phases: Object.freeze([
      Object.freeze({ name: 'converge', durationS: 20, cue: 'clean_burn' }),
      Object.freeze({ name: 'standoff', durationS: 10, cue: null }),
      Object.freeze({ name: 'swap', durationS: 20, cue: 'mouth_open' }),
      Object.freeze({ name: 'part', durationS: 15, cue: 'clean_burn' }),
    ]),
  }),
  Object.freeze({
    // law, first15: the lane patrol runs the runner down. The patrol's redirect IS the pursuit
    // leg (it closes on the runner while the bolt burns); at jettison the runner sheds its load
    // as three real pickups sprayed off its tail — the law's evidence, the player's window.
    // Resolve restores both: the patrol walks its beat past the drifting evidence.
    id: 'ev_smuggler_breaks',
    actorSlots: Object.freeze([TETHYS_LANE_PATROL, TETHYS_QUIET_RUNNER]),
    requires: Object.freeze(['cargo_moved']),
    seedAtPhase: 'jettison',
    seeds: Object.freeze(['runner_bolted']),
    interruptSeeds: Object.freeze(['runner_bolted']),
    jobHints: Object.freeze([
      Object.freeze({
        actorSlotId: TETHYS_LANE_PATROL,
        subjectSlotId: TETHYS_QUIET_RUNNER,
        phases: Object.freeze(['bolt', 'pursuit', 'jettison']),
      }),
      Object.freeze({
        actorSlotId: TETHYS_LANE_PATROL,
        reaffirm: true,
        phases: Object.freeze(['resolve']),
      }),
      Object.freeze({
        actorSlotId: TETHYS_QUIET_RUNNER,
        reaffirm: true,
        phases: Object.freeze(['bolt', 'pursuit', 'jettison', 'resolve']),
      }),
    ]),
    phases: Object.freeze([
      Object.freeze({ name: 'bolt', durationS: 8, cue: 'clean_burn' }),
      Object.freeze({ name: 'pursuit', durationS: 30, cue: 'on_the_pin' }),
      Object.freeze({ name: 'jettison', durationS: 8, cue: null }),
      Object.freeze({ name: 'resolve', durationS: 20, cue: null }),
    ]),
  }),
  Object.freeze({
    // civilian, standard: "a parked hull aimed at nothing minable, dockable or scannable — the
    // only explanation left is that it is LOOKING". The log surveyor's authored sweep already
    // parks it at the seized-hulk face — the yard is the junction's overlook, so the day's coda
    // is one small hull looking at what the law's work costs. Reaffirm throughout.
    id: 'ev_observation_stop',
    actorSlots: Object.freeze([TETHYS_LOG_SURVEYOR]),
    requires: Object.freeze(['runner_bolted']),
    seedAtPhase: 'linger',
    seeds: Object.freeze(['day_noted']),
    interruptSeeds: Object.freeze(['day_noted']),
    jobHints: Object.freeze([
      Object.freeze({
        actorSlotId: TETHYS_LOG_SURVEYOR,
        reaffirm: true,
        phases: Object.freeze(['drift_in', 'linger', 'move_on']),
      }),
    ]),
    phases: Object.freeze([
      Object.freeze({ name: 'drift_in', durationS: 15, cue: 'clean_burn' }),
      Object.freeze({ name: 'linger', durationS: 50, cue: 'on_the_pin' }),
      Object.freeze({ name: 'move_on', durationS: 15, cue: 'clean_burn' }),
    ]),
  }),
]);

function tethysCycleNewsText(seeds) {
  // These seeds advance the watch/chase window even on interruption or spawn refusal.
  // Report the watch, never assert that finite cargo was successfully released.
  return seeds && seeds.runner_bolted !== true
    ? 'Tethys customs changes the watch on a full queue; the Quiet Cache keeps its own hours.'
    : 'Tethys customs logs another tense watch; the Quiet Cache keeps its own hours.';
}

// ── Vesta Forge: "the feedstock day" ────────────────────────────────────────────────────────────
// The foundry already flies eight authored hulls (sectorActivityPockets.js): a seam miner and
// surveyor on the Feedstock Belt, the ore hauler and lawful patrol on the foundry approach, two
// salvor cutters on the dead freighter's drift, and the relay tender with the slag runner out by
// the outlying yard. The zone copy already promised this day — "ore haulers shuttle from these
// seams to the foundry lines around the clock" — and until the chain the promise was wallpaper:
// the same eight hulls flew the same loops forever and nothing ever happened to the work.
// The chain strings four catalog events across all eight hulls so one afternoon reads as the
// catalog's own composability — ore in, slag out, five off, and the drift getting stripped while
// nobody watches:
//
//   logistics  ev_haulers_rendezvous        the two runs cross at the forge junction; strobes trade (slag runner, ore hauler)
//   law        ev_hazmat_escort             the patrol takes the molten half of the crossing (patrol, slag runner)
//   civilian   ev_yard_break                while the law walks the slag out the seam takes five (miner, surveyor, tender)
//   crime      ev_scavengers_at_fresh_wreck the drift cutters pile on the dead freighter's face (both cutters)
//
// The junction crossing opens the cycle and seeds both middles at once — the escort and the break
// run overlapped under the shared cap, which is the point: the break happens because the law is
// somewhere else. The swarm waits on BOTH halves of the day (escort_out from the handoff,
// tools_down from the huddle): the pile-on lands in the gap between the law coming back to its
// lane and the yard relighting, and the scatter is the lookout reading the patrol's restored
// beat. The patrol stays out of the swarm's cast — an optional catalog participant the fiction
// uses by its absence, so no law hull ever wears a salvage lamp.
//
// Catalog boundaries recorded here, same discipline as the other chains: the rendezvous's real
// manifest transfer stays unwired (the swap is the lamp trade — "one dims as the other warms",
// nobody's hold changes — the catalog's own demotion note for want of an ownership helper); the
// break's cold-locker prop stays unwired, so the huddle takes the catalog's written fallback
// ("the huddle forms around the largest worker instead") and the seam crew gathers on its own
// ground. The swarm's catalog note records the ambush encounter already wired in derelict fields;
// what this chain stages is the half that note itself defers — the scatter-when-the-law-approaches
// beat, with the patrol's returning nose as its cause and the standing authored hulk as the face.
// No phase mints cargo or pickups: choreography only, like Helios.
//
// Cue honesty: the catalog pins the patrol lamp on four phases that are not law locks (the swap
// hold, the two escort flank legs, the break huddle), a drive-failure lamp on the scatter, and a
// tender-callout lamp on the relight. The catalog's cues are kept for the signature VFX;
// contactHail.js carries phase-scoped means for those six phases so no hull claims a lock, a
// failure, or a call-out it does not have.
const VESTA_SLAG_RUNNER = 'vesta_slag_runner';
const VESTA_FORGE_HAULER = 'vesta_forge_hauler';
const VESTA_FORGE_PATROL = 'vesta_forge_patrol';
const VESTA_SEAM_MINER = 'vesta_seam_miner';
const VESTA_SEAM_SURVEYOR = 'vesta_seam_surveyor';
const VESTA_RELAY_TENDER = 'vesta_relay_tender';
const VESTA_DRIFT_CUTTER = 'vesta_drift_cutter';
const VESTA_DRIFT_PROWLER = 'vesta_drift_prowler';

export const VESTA_CAUSAL_CHAIN = Object.freeze([
  Object.freeze({
    // logistics, next20: "the strobes visibly TRADE - one dims as the other warms". The slag
    // runner burns over to the loaded ore hauler on the junction bearing and holds the transfer
    // window; the hauler keeps its run — the runner comes alongside the moving load, which is
    // the honest mid-lane read (the catalog's parked geometry rides the redirect seam).
    id: 'ev_haulers_rendezvous',
    actorSlots: Object.freeze([VESTA_SLAG_RUNNER, VESTA_FORGE_HAULER]),
    requires: Object.freeze([]),
    seedAtPhase: 'swap',
    seeds: Object.freeze(['junction_crossed']),
    // A runner lost mid-meet still crossed the junction — downstream links keep their subject.
    interruptSeeds: Object.freeze(['junction_crossed']),
    jobHints: Object.freeze([
      Object.freeze({
        actorSlotId: VESTA_SLAG_RUNNER,
        subjectSlotId: VESTA_FORGE_HAULER,
        phases: Object.freeze(['converge', 'park', 'swap']),
      }),
      Object.freeze({
        actorSlotId: VESTA_SLAG_RUNNER,
        reaffirm: true,
        phases: Object.freeze(['split']),
      }),
      Object.freeze({
        actorSlotId: VESTA_FORGE_HAULER,
        reaffirm: true,
        phases: Object.freeze(['converge', 'park', 'swap', 'split']),
      }),
    ]),
    phases: Object.freeze([
      Object.freeze({ name: 'converge', durationS: 25, cue: 'heavy_burn' }),
      Object.freeze({ name: 'park', durationS: 10, cue: 'on_the_pin' }),
      Object.freeze({ name: 'swap', durationS: 25, cue: 'mouth_open' }),
      Object.freeze({ name: 'split', durationS: 15, cue: 'clean_burn' }),
    ]),
  }),
  Object.freeze({
    // law, next20: "patrol slides into the flank slot; other traffic yields TWO widths" — the
    // slag run is the hazardous half of the crossing, the load the escort exists for. The patrol
    // leaves its foundry beat, holds the runner's flank through the dump leg, and hands off back
    // to its ring at the boundary. The slag runner reaffirms its authored run: the escort is the
    // patrol's behavior, not the freight's.
    id: 'ev_hazmat_escort',
    actorSlots: Object.freeze([VESTA_FORGE_PATROL, VESTA_SLAG_RUNNER]),
    requires: Object.freeze(['junction_crossed']),
    seedAtPhase: 'handoff',
    seeds: Object.freeze(['escort_out']),
    // Escort lost or skipped: the law still went off the foundry beat for the leg — the break
    // and the swarm keep their alibi either way.
    interruptSeeds: Object.freeze(['escort_out']),
    jobHints: Object.freeze([
      Object.freeze({
        actorSlotId: VESTA_FORGE_PATROL,
        subjectSlotId: VESTA_SLAG_RUNNER,
        phases: Object.freeze(['join', 'transit']),
      }),
      Object.freeze({
        actorSlotId: VESTA_FORGE_PATROL,
        reaffirm: true,
        phases: Object.freeze(['handoff']),
      }),
      Object.freeze({
        actorSlotId: VESTA_SLAG_RUNNER,
        reaffirm: true,
        phases: Object.freeze(['join', 'transit', 'handoff']),
      }),
    ]),
    phases: Object.freeze([
      Object.freeze({ name: 'join', durationS: 15, cue: 'on_the_pin' }),
      Object.freeze({ name: 'transit', durationS: 60, cue: 'on_the_pin' }),
      Object.freeze({ name: 'handoff', durationS: 15, cue: 'clean_burn' }),
    ]),
  }),
  Object.freeze({
    // civilian, standard: "cones, welds and floods die in near-sync; hulls park nose-in like
    // boots around a fire". The catalog's own fallback covers a missing cold-locker prop — "the
    // huddle forms around the largest worker instead" — and the seam pocket has no locker, so the
    // crew gathers on its own ground: both hulls leave their marks and close on each other's
    // position, the loose mid-field drift the catalog calls boots around a fire. The tender
    // takes the same five on its relay leg — the locker's clock is the yard's, so the lights
    // die across two pockets at once. Runs overlapped with the escort under the shared cap:
    // the same junction_crossed seed opens both middles.
    id: 'ev_yard_break',
    actorSlots: Object.freeze([VESTA_SEAM_MINER, VESTA_SEAM_SURVEYOR, VESTA_RELAY_TENDER]),
    requires: Object.freeze(['junction_crossed']),
    seedAtPhase: 'huddle',
    seeds: Object.freeze(['tools_down']),
    // A break cut short still happened — the yard's eyes were down either way.
    interruptSeeds: Object.freeze(['tools_down']),
    jobHints: Object.freeze([
      Object.freeze({
        actorSlotId: VESTA_SEAM_MINER,
        subjectSlotId: VESTA_SEAM_SURVEYOR,
        phases: Object.freeze(['huddle']),
      }),
      Object.freeze({
        actorSlotId: VESTA_SEAM_MINER,
        reaffirm: true,
        phases: Object.freeze(['down_tools', 'back_to_it']),
      }),
      Object.freeze({
        actorSlotId: VESTA_SEAM_SURVEYOR,
        subjectSlotId: VESTA_SEAM_MINER,
        phases: Object.freeze(['huddle']),
      }),
      Object.freeze({
        actorSlotId: VESTA_SEAM_SURVEYOR,
        reaffirm: true,
        phases: Object.freeze(['down_tools', 'back_to_it']),
      }),
      Object.freeze({
        actorSlotId: VESTA_RELAY_TENDER,
        reaffirm: true,
        phases: Object.freeze(['down_tools', 'huddle', 'back_to_it']),
      }),
    ]),
    phases: Object.freeze([
      Object.freeze({ name: 'down_tools', durationS: 15, cue: null }),
      Object.freeze({ name: 'huddle', durationS: 45, cue: 'on_the_pin' }),
      Object.freeze({ name: 'back_to_it', durationS: 20, cue: 'spine_wake' }),
    ]),
  }),
  Object.freeze({
    // crime, first15: "guilt has a geometry - at a timer or a patrol contact both bolt in
    // DIFFERENT directions". The two drift cutters pile onto the standing hulk face in the gap
    // the gating seeds mark: the huddle has opened (the yard's eyes are down until the relight)
    // and the escort has just handed off, so the law's nose is coming back down the lane — the
    // scatter is the lookout reading it. The patrol is the catalog's optional participant and
    // plays its part by gate, not by stamp: it stays on its authored beat so no law hull wears
    // a salvage lamp, and the bolt on breaking_the_pattern is the catalog's timer/contact read.
    id: 'ev_scavengers_at_fresh_wreck',
    actorSlots: Object.freeze([VESTA_DRIFT_CUTTER, VESTA_DRIFT_PROWLER]),
    requires: Object.freeze(['escort_out', 'tools_down']),
    seedAtPhase: 'strip',
    seeds: Object.freeze(['drift_swarmed']),
    // Nothing downstream gates on this seed and the pile-on only counts when the cutters really
    // reach the face: a link lost in the swoop plants nothing, so the cycle news reads the
    // honest branch instead of claiming a swarm that never landed.
    interruptSeeds: Object.freeze([]),
    jobHints: Object.freeze([
      Object.freeze({
        actorSlotId: VESTA_DRIFT_CUTTER,
        reaffirm: true,
        phases: Object.freeze(['swoop', 'strip', 'scatter']),
      }),
      Object.freeze({
        actorSlotId: VESTA_DRIFT_PROWLER,
        reaffirm: true,
        phases: Object.freeze(['swoop', 'strip', 'scatter']),
      }),
    ]),
    phases: Object.freeze([
      Object.freeze({ name: 'swoop', durationS: 12, cue: 'stacking' }),
      Object.freeze({ name: 'strip', durationS: 40, cue: 'picking_the_bones' }),
      Object.freeze({ name: 'scatter', durationS: 15, cue: 'breaking_the_pattern' }),
    ]),
  }),
]);

function vestaCycleNewsText(seeds) {
  // The drift pile-on is the one beat a lost hull can erase from the afternoon; the day still
  // runs without it. escort_out plants on every outcome, so the escort leg is the day's frame,
  // not a discriminating branch.
  return seeds && seeds.drift_swarmed === true
    ? 'Vesta haulers swapped the junction and the slag ran out under escort; cutters swarmed the dead freighter while the yard broke.'
    : 'Vesta haulers swapped the junction and the slag ran out under escort; the yard took its break on schedule.';
}

// ── Kepler Scar: "the tally day" ─────────────────────────────────────────────────────────────────
// The Scar Bazaar already flies its four authored hulls (sectorActivityPockets.js): the stash
// runner and the Reach picket on the apron, and the salvor with the glow reader working the hulk's
// cut plate. The zone copy sells the Bazaar as a place where cargo changes hands off the books;
// until this chain the hands were static — the runner fetched and the salvor cut and the tally
// never moved. The chain strings the two catalog events that were always the Bazaar's own story
// across three of those hulls:
//
//   work   ev_tug_repositions_cargo   a drift lot is walked back to the stack — the runner's
//                                     stash run is the walk, the salvor's plate is the stack
//                                     (runner, salvor)
//   crime  ev_smuggler_dumps_cache    the same runner sheds one hot piece off the stash leg,
//                                     unhurried (runner)
//
// The catalog casts a tug plus a pod; the Bazaar flies a runner whose fetch legs ARE the reposition
// walk — line up, kiss, walk, set — so both hulls reaffirm their authored routes throughout and the
// story rides the lamp the catalog already draws. The dump needs no gate: the stash leg is the
// runner's own habit, not a sequel to the walk, so the two links share the afternoon side by side
// under the two-link cap. Losing the runner mid-walk plants the honest branch — the stack kept its
// drift — and the same hull then skips the dump outright (terminal cast), never a stall.
// Catalog boundaries recorded here: no lot prop is minted on the walk phase (the stack is the
// salvor's authored cut plate, not a spawned pod), the drop phase mints no pickup (the catalog's
// cache is choreography, not a player take), and nobody shoots — the picket never leaves its chord.
const KEPLER_BAZAAR_RUNNER = 'kepler_bazaar_runner';
const KEPLER_HULK_SALVOR = 'kepler_hulk_salvor';
export const KEPLER_SCAR_SECTOR_ID = 'sector_kepler_scar';

export const KEPLER_CAUSAL_CHAIN = Object.freeze([
  Object.freeze({
    // work, next20: "a hull flying NOSE-FIRST at a dead object, decelerating to a crawl nobody
    // else uses". The Bazaar's version is the tally's own: a drift lot walked home while the
    // salvor holds the stack face it will sit on.
    id: 'ev_tug_repositions_cargo',
    actorSlots: Object.freeze([KEPLER_BAZAAR_RUNNER, KEPLER_HULK_SALVOR]),
    requires: Object.freeze([]),
    seedAtPhase: 'walk',
    seeds: Object.freeze(['lot_walked']),
    // Tug or stack lost before the walk: the lot drifted on — the tally posts the honest miss.
    interruptSeeds: Object.freeze(['lot_drifted']),
    jobHints: Object.freeze([
      // The runner's stash fetch is the walk; the salvor's plate loop is the stack face. Both
      // fly their authored routes — the story is the stamps on them, not a redirect.
      Object.freeze({
        actorSlotId: KEPLER_BAZAAR_RUNNER,
        reaffirm: true,
        phases: Object.freeze(['line_up', 'kiss', 'walk', 'set']),
      }),
      Object.freeze({
        actorSlotId: KEPLER_HULK_SALVOR,
        reaffirm: true,
        phases: Object.freeze(['line_up', 'kiss', 'walk', 'set']),
      }),
    ]),
    phases: Object.freeze([
      Object.freeze({ name: 'line_up', durationS: 15, cue: 'stacking' }),
      Object.freeze({ name: 'kiss', durationS: 8, cue: null }),
      Object.freeze({ name: 'walk', durationS: 30, cue: 'heavy_burn' }),
      Object.freeze({ name: 'set', durationS: 10, cue: 'clean_burn' }),
    ]),
  }),
  Object.freeze({
    // crime, next20: "a trader flying a lane exit that serves no destination". The stash leg
    // already IS that exit — the runner sheds the hot piece on its own route, and rejoins light.
    id: 'ev_smuggler_dumps_cache',
    actorSlots: Object.freeze([KEPLER_BAZAAR_RUNNER]),
    requires: Object.freeze([]),
    seedAtPhase: 'drop',
    seeds: Object.freeze(['cache_shed']),
    // Runner lost before the drop: nothing left the hull — the stash kept its cache.
    interruptSeeds: Object.freeze(['cache_kept']),
    jobHints: Object.freeze([
      Object.freeze({
        actorSlotId: KEPLER_BAZAAR_RUNNER,
        reaffirm: true,
        phases: Object.freeze(['drift_out', 'drop', 'rejoin']),
      }),
    ]),
    phases: Object.freeze([
      Object.freeze({ name: 'drift_out', durationS: 15, cue: 'clean_burn' }),
      Object.freeze({ name: 'drop', durationS: 6, cue: null }),
      Object.freeze({ name: 'rejoin', durationS: 20, cue: 'clean_burn' }),
    ]),
  }),
]);

function keplerCycleNewsText(seeds) {
  const walked = !!(seeds && seeds.lot_walked === true);
  const shed = !!(seeds && seeds.cache_shed === true);
  if (walked && shed) {
    return 'The Scar Bazaar tally logged a walked lot; the runner shed one cache.';
  }
  if (walked) return 'The Scar Bazaar tally logged a walked lot; the stash leg stayed light.';
  if (shed) return 'The runner left one cache dark off the stash leg; the Bazaar stack kept its drift.';
  return 'The Scar Bazaar posted an empty tally: no lot walked, no cache shed.';
}

// ── Orcus Shadow: "the shelf round" ──────────────────────────────────────────────────────────────
// Orcus is the deliberate hollow rim (trafficPerMin: 0) — the four authored hulls are the only
// life: a supply hauler on its Plinth run, the anomaly listener, and the two quiet workers off
// the vault. The outpost exists to watch the anomaly, and the supply hull is the one beat that
// says somebody still feeds it. Until this chain that beat was invisible: the hauler flew its
// 24 s loop forever and no observer ever learned the schedule existed. The catalog's
// ev_courier_overtakes is the cheapest event in the library and the Shadow's own shape: one fast
// hull threading past the only other traffic the rim has.
//
//   logistics  ev_courier_overtakes  the supply hull closes on the listener's post, threads it
//                                    one hull-width abeam, and pulls away up-lane toward the dock
//                                    (supply hauler, anomaly listener)
//
// The catalog casts a courier plus a hauler; the Shadow flies the schedule itself — the supply
// hull's authored Plinth leg IS the courier beat. It closes on the listener for the overtake
// window (the redirect seam, released at pull_away back to its run); the listener reaffirms its
// anomaly chord throughout — it is the observer, the slow post being threaded. The seed plants
// at the pass: a hull that never got there left the shelf empty, and the cycle news says so in
// the outpost's own words rather than minting a delivery nobody saw.
// Catalog boundaries recorded here: no cargo pickups mint (the shelf line is the story, not a
// take), nobody's route is rewritten outside the two-phase redirect, and the hollow rim stays
// hollow — the chain stages nothing ambient, only stamps the cast that already exists.
const ORCUS_SUPPLY_HAULER = 'orcus_supply_hauler';
const ORCUS_ANOMALY_LISTENER = 'orcus_anomaly_listener';
export const ORCUS_SHADOW_SECTOR_ID = 'sector_orcus_shadow';

export const ORCUS_CAUSAL_CHAIN = Object.freeze([
  Object.freeze({
    // logistics, first15: "a fast dim-bar hull closing on a slow amber-heartbeat one - empty
    // overtakes heavy, always". The rim's version: the one supply hull on its schedule,
    // threading the listener's post on the way to the dock.
    id: 'ev_courier_overtakes',
    actorSlots: Object.freeze([ORCUS_SUPPLY_HAULER, ORCUS_ANOMALY_LISTENER]),
    requires: Object.freeze([]),
    seedAtPhase: 'pass',
    seeds: Object.freeze(['courier_through']),
    // Supply hull or listener lost before the pass: the shelf stays empty — the honest miss,
    // not a stocked claim nobody saw.
    interruptSeeds: Object.freeze(['shelf_empty']),
    jobHints: Object.freeze([
      // The supply hull leaves its authored run only for the overtake itself: closing on the
      // listener through close and pass, then released back to its Plinth leg for the pull-away.
      Object.freeze({
        actorSlotId: ORCUS_SUPPLY_HAULER,
        subjectSlotId: ORCUS_ANOMALY_LISTENER,
        phases: Object.freeze(['close', 'pass']),
      }),
      Object.freeze({
        actorSlotId: ORCUS_SUPPLY_HAULER,
        reaffirm: true,
        phases: Object.freeze(['pull_away']),
      }),
      // The listener is the observer: it holds its anomaly chord while the schedule passes it.
      Object.freeze({
        actorSlotId: ORCUS_ANOMALY_LISTENER,
        reaffirm: true,
        phases: Object.freeze(['close', 'pass', 'pull_away']),
      }),
    ]),
    phases: Object.freeze([
      Object.freeze({ name: 'close', durationS: 10, cue: 'clean_burn' }),
      Object.freeze({ name: 'pass', durationS: 6, cue: 'clean_burn' }),
      Object.freeze({ name: 'pull_away', durationS: 8, cue: 'clean_burn' }),
    ]),
  }),
]);

function orcusCycleNewsText(seeds) {
  return seeds && seeds.courier_through === true
    ? 'The supply hull threaded its pass on the Plinth round; the Shadow\'s one shelf is stocked.'
    : 'No supply hull made the pass on the Plinth round; the Shadow\'s one shelf stays empty.';
}

// ── Lived-in lane events (fh2-u-lived-in-events) ─────────────────────────────────────────────────
// Five authored-but-unwired catalog ids reach the pocket sectors that had no chain yet:
// Pallas Drift and Sker Haven. Each sector's def below carries maxConcurrent 1 and a
// 90 s calm window (traffic.js reads both off the def): one lived-in event at a time, nothing in
// the opening minutes, and a link never starts on the same tick another one is live. The links
// are sequential (each requires the seed the last one planted), so the cap is belt and braces.
//
//   Pallas  ev_gravity_snag     the ambush-run hauler is pulled off its lane to the grave
//                               salvor's eddy post; the visit cuts one real fragment pickup free
//           ev_static_squall   the seam crew shelters on the surveyor; traffic radio goes
//                               silent while the squall phase runs (traffic.js gate)
//           ev_dock_rush_hour  hub tender holds the hub; hauler, fence and seam miner stack
//                               onto it across the window, then thin back out to their runs
//           ev_memorial_convoy  the Grave Drift cast gathers on the grave salvor and orbits
//                               it at a fixed radius (per-tick waypoints, traffic.js); candle
//                               pickups are laid in a ring round the salvor at the drop
//   Sker    ev_toll_gate_popup  both press-gang pickets close on the apron runner and hold
//                               it while a till of real pickups piles up; fold restores all
//
// The memorial convoy belongs to Pallas (fourth link, after rush_worked), not Sedna: Sedna is
// tier 4 deep frontier, hours past the first hour, while Pallas is two jumps from the Helios
// start (Helios -> Ceres -> Pallas) and its grave/ambush/den pockets held three cast slots no
// other link used. It fires ~590 s after entering Pallas (90 calm + 180 snag + 150 squall +
// 170 rush), orbit proper ~630 s in — inside a first-hour session that reaches Pallas.
//
// Catalog boundaries, same discipline as the other chains: the snag's orbiting ring stays
// unwired (the flat drift model cannot orbit — the pull, the hold and the freed fragment are
// the staged shape); the squall's dust bank and arc damage stay unwired (the silence, the
// shelter and the still hulls are the readable beat); the rush hour stacks the authored cast
// rather than minting ambient hulls. Minted pickups ride the standard pipeline with a TTL and
// a home sector, so a sector leave never orphans them.
const PALLAS_GRAVE_SALVOR = 'pallas_grave_salvor';
const PALLAS_AMBUSH_HAULER = 'pallas_ambush_hauler';
const PALLAS_SEAM_MINER = 'pallas_seam_miner';
const PALLAS_SEAM_SURVEYOR = 'pallas_seam_surveyor';
const PALLAS_HUB_TENDER = 'pallas_hub_tender';
const PALLAS_HUB_HAULER = 'pallas_hub_hauler';
const PALLAS_DEN_FENCE = 'pallas_den_fence';
// The memorial convoy's orbiters: the pockets' unused slots (grave patrol, ambush escort,
// shoal scavenger) — no other lived-in link flies them, so the memorial reads as its own beat.
const PALLAS_GRAVE_PATROL = 'pallas_grave_patrol';
const PALLAS_AMBUSH_ESCORT = 'pallas_ambush_escort';
const PALLAS_SHOAL_SCAV = 'pallas_shoal_scav';

export const PALLAS_CAUSAL_CHAIN = Object.freeze([
  Object.freeze({
    // environmental: the hauler's lane bends toward the grave salvor's post and holds there
    // while the eddy "rings" the fragment; at the visit the salvor cuts it free (traffic.js
    // mints the fragment pickup at the salvor's hull on that phase).
    id: 'ev_gravity_snag',
    actorSlots: Object.freeze([PALLAS_GRAVE_SALVOR, PALLAS_AMBUSH_HAULER]),
    requires: Object.freeze([]),
    seedAtPhase: 'ring',
    seeds: Object.freeze(['fragment_ringed']),
    // A hauler lost mid-pull never rang anything: the cycle news reads the honest branch.
    interruptSeeds: Object.freeze([]),
    jobHints: Object.freeze([
      Object.freeze({
        actorSlotId: PALLAS_AMBUSH_HAULER,
        subjectSlotId: PALLAS_GRAVE_SALVOR,
        phases: Object.freeze(['capture']),
      }),
      Object.freeze({
        actorSlotId: PALLAS_GRAVE_SALVOR,
        reaffirm: true,
        phases: Object.freeze(['capture', 'ring', 'visit']),
      }),
      Object.freeze({
        actorSlotId: PALLAS_AMBUSH_HAULER,
        reaffirm: true,
        phases: Object.freeze(['visit']),
      }),
    ]),
    phases: Object.freeze([
      Object.freeze({ name: 'capture', durationS: 40, cue: null }),
      Object.freeze({ name: 'ring', durationS: 90, cue: null }),
      Object.freeze({ name: 'visit', durationS: 50, cue: 'picking_the_bones' }),
    ]),
  }),
  Object.freeze({
    // environmental: the seam crew reads the squall before the player does — the miner leaves
    // its marks and shelters on the surveyor's face, both hulls go dark and still while the
    // bank crosses (traffic.js holds them and silences traffic radio for the squall phase),
    // then the cones relight trade by trade.
    id: 'ev_static_squall',
    actorSlots: Object.freeze([PALLAS_SEAM_MINER, PALLAS_SEAM_SURVEYOR]),
    requires: Object.freeze(['fragment_ringed']),
    seedAtPhase: 'all_clear',
    seeds: Object.freeze(['squall_passed']),
    interruptSeeds: Object.freeze(['squall_passed']),
    jobHints: Object.freeze([
      Object.freeze({
        actorSlotId: PALLAS_SEAM_MINER,
        subjectSlotId: PALLAS_SEAM_SURVEYOR,
        phases: Object.freeze(['warning']),
      }),
      Object.freeze({
        actorSlotId: PALLAS_SEAM_SURVEYOR,
        reaffirm: true,
        phases: Object.freeze(['warning', 'squall', 'all_clear']),
      }),
      Object.freeze({
        actorSlotId: PALLAS_SEAM_MINER,
        reaffirm: true,
        phases: Object.freeze(['all_clear']),
      }),
    ]),
    phases: Object.freeze([
      Object.freeze({ name: 'warning', durationS: 30, cue: null }),
      Object.freeze({ name: 'squall', durationS: 90, cue: null }),
      Object.freeze({ name: 'all_clear', durationS: 30, cue: 'blind_cone' }),
    ]),
  }),
  Object.freeze({
    // civilian: shift change at the hollow hub — the tender holds the face while the hub
    // hauler, the den fence and the seam miner stack onto it, the door running two-way,
    // then the ellipse empties one hull at a time back to their runs.
    id: 'ev_dock_rush_hour',
    actorSlots: Object.freeze([
      PALLAS_HUB_TENDER, PALLAS_HUB_HAULER, PALLAS_DEN_FENCE, PALLAS_SEAM_MINER,
    ]),
    requires: Object.freeze(['squall_passed']),
    seedAtPhase: 'cycle',
    seeds: Object.freeze(['rush_worked']),
    // Rush lost before the cycle never stacked: the news reads the thinner round.
    interruptSeeds: Object.freeze([]),
    jobHints: Object.freeze([
      Object.freeze({
        actorSlotId: PALLAS_HUB_TENDER,
        reaffirm: true,
        phases: Object.freeze(['converge', 'cycle', 'thin_out']),
      }),
      Object.freeze({
        actorSlotId: PALLAS_HUB_HAULER,
        subjectSlotId: PALLAS_HUB_TENDER,
        phases: Object.freeze(['converge', 'cycle']),
      }),
      Object.freeze({
        actorSlotId: PALLAS_DEN_FENCE,
        subjectSlotId: PALLAS_HUB_TENDER,
        phases: Object.freeze(['converge', 'cycle']),
      }),
      Object.freeze({
        actorSlotId: PALLAS_SEAM_MINER,
        subjectSlotId: PALLAS_HUB_TENDER,
        phases: Object.freeze(['converge', 'cycle']),
      }),
      Object.freeze({
        actorSlotId: PALLAS_HUB_HAULER,
        reaffirm: true,
        phases: Object.freeze(['thin_out']),
      }),
      Object.freeze({
        actorSlotId: PALLAS_DEN_FENCE,
        reaffirm: true,
        phases: Object.freeze(['thin_out']),
      }),
      Object.freeze({
        actorSlotId: PALLAS_SEAM_MINER,
        reaffirm: true,
        phases: Object.freeze(['thin_out']),
      }),
    ]),
    phases: Object.freeze([
      Object.freeze({ name: 'converge', durationS: 40, cue: 'stacking' }),
      Object.freeze({ name: 'cycle', durationS: 90, cue: 'spilling_the_count' }),
      Object.freeze({ name: 'thin_out', durationS: 40, cue: 'clean_burn' }),
    ]),
  }),
  Object.freeze({
    // civilian: the grave-drift cast leaves its rounds and files onto the grave salvor —
    // the hull working the shard. In the orbit phase traffic.js advances each orbiter's
    // route waypoint around the salvor on a fixed-radius circle from simTime, so the hulls
    // really circle (the flight systems consume that waypoint); at the candle drop it lays
    // real lamp pickups in the same ring round the salvor; dispersing hulls reaffirm their
    // authored rounds.
    id: 'ev_memorial_convoy',
    actorSlots: Object.freeze([
      PALLAS_GRAVE_SALVOR, PALLAS_GRAVE_PATROL, PALLAS_AMBUSH_ESCORT, PALLAS_SHOAL_SCAV,
    ]),
    requires: Object.freeze(['rush_worked']),
    seedAtPhase: 'orbit',
    seeds: Object.freeze(['convoy_circled']),
    // Attendance below a full file still flew the circuit shape, but a cast lost before the
    // orbit never circled: the news reads the smaller grief honestly.
    interruptSeeds: Object.freeze([]),
    jobHints: Object.freeze([
      Object.freeze({
        actorSlotId: PALLAS_GRAVE_SALVOR,
        reaffirm: true,
        phases: Object.freeze(['gather', 'orbit', 'candle_drop', 'disperse']),
      }),
      Object.freeze({
        actorSlotId: PALLAS_GRAVE_PATROL,
        subjectSlotId: PALLAS_GRAVE_SALVOR,
        phases: Object.freeze(['gather', 'orbit']),
      }),
      Object.freeze({
        actorSlotId: PALLAS_AMBUSH_ESCORT,
        subjectSlotId: PALLAS_GRAVE_SALVOR,
        phases: Object.freeze(['gather', 'orbit']),
      }),
      Object.freeze({
        actorSlotId: PALLAS_SHOAL_SCAV,
        subjectSlotId: PALLAS_GRAVE_SALVOR,
        phases: Object.freeze(['gather', 'orbit']),
      }),
      Object.freeze({
        actorSlotId: PALLAS_GRAVE_PATROL,
        reaffirm: true,
        phases: Object.freeze(['disperse']),
      }),
      Object.freeze({
        actorSlotId: PALLAS_AMBUSH_ESCORT,
        reaffirm: true,
        phases: Object.freeze(['disperse']),
      }),
      Object.freeze({
        actorSlotId: PALLAS_SHOAL_SCAV,
        reaffirm: true,
        phases: Object.freeze(['disperse']),
      }),
    ]),
    phases: Object.freeze([
      Object.freeze({ name: 'gather', durationS: 40, cue: 'on_the_pin' }),
      Object.freeze({ name: 'orbit', durationS: 80, cue: null }),
      Object.freeze({ name: 'candle_drop', durationS: 30, cue: null }),
      Object.freeze({ name: 'disperse', durationS: 30, cue: 'clean_burn' }),
    ]),
  }),
]);

function pallasCycleNewsText(seeds) {
  if (seeds && seeds.convoy_circled === true) {
    return 'Pallas Drift worked its full round: a hauler bent off the Sker run, a seam closed for the squall, a rush-hour stack at the hub, and the grave cast circled the salvor laying candles on the drift.';
  }
  if (seeds && seeds.rush_worked === true) {
    return 'Pallas Drift worked its round without the memorial: a hauler bent off the Sker run, a seam closed for the squall, and a rush-hour stack at the hub.';
  }
  return seeds && seeds.fragment_ringed === true
    ? 'Pallas Drift kept a thinner round: the snag bent a hauler, but the hub never stacked.'
    : 'Pallas Drift kept a quiet round: no snag rang, and the hub never stacked.';
}

const SKER_DOOR_PICKET = 'sker_door_picket';
const SKER_SEAM_GUN = 'sker_seam_gun';
const SKER_APRON_RUNNER = 'sker_apron_runner';

export const SKER_CAUSAL_CHAIN = Object.freeze([
  Object.freeze({
    // crime: the press-gang's two pickets flank the apron runner at the haven bend, lights
    // declaring the gate together; the runner is held still while its toll piles up as real
    // till pickups between the pirates (traffic.js), then the gate folds and everyone
    // restores their authored run.
    id: 'ev_toll_gate_popup',
    actorSlots: Object.freeze([SKER_DOOR_PICKET, SKER_SEAM_GUN, SKER_APRON_RUNNER]),
    requires: Object.freeze([]),
    seedAtPhase: 'collect',
    seeds: Object.freeze(['toll_collected']),
    interruptSeeds: Object.freeze([]),
    jobHints: Object.freeze([
      Object.freeze({
        actorSlotId: SKER_DOOR_PICKET,
        subjectSlotId: SKER_APRON_RUNNER,
        phases: Object.freeze(['setup', 'collect']),
      }),
      Object.freeze({
        actorSlotId: SKER_SEAM_GUN,
        subjectSlotId: SKER_APRON_RUNNER,
        phases: Object.freeze(['setup', 'collect']),
      }),
      Object.freeze({
        actorSlotId: SKER_APRON_RUNNER,
        reaffirm: true,
        phases: Object.freeze(['setup', 'fold']),
      }),
      Object.freeze({
        actorSlotId: SKER_DOOR_PICKET,
        reaffirm: true,
        phases: Object.freeze(['fold']),
      }),
      Object.freeze({
        actorSlotId: SKER_SEAM_GUN,
        reaffirm: true,
        phases: Object.freeze(['fold']),
      }),
    ]),
    phases: Object.freeze([
      Object.freeze({ name: 'setup', durationS: 20, cue: 'on_the_pin' }),
      Object.freeze({ name: 'collect', durationS: 90, cue: 'mouth_open' }),
      Object.freeze({ name: 'fold', durationS: 20, cue: 'breaking_the_pattern' }),
    ]),
  }),
]);

function skerCycleNewsText(seeds) {
  return seeds && seeds.toll_collected === true
    ? 'Two pickets ran a pop-up toll on the haven bend and folded before the watch came looking.'
    : 'The haven bend stayed open this round; no hand went out.';
}

/**
 * Every non-Ceres sector that runs a staged ambient chain, keyed by sector id. `traffic.js` turns
 * each row into a `SECTOR_CAUSAL_CHAINS` entry (shared cap, shared cycle gap).
 */
export const SECTOR_CAUSAL_CHAIN_DEFS = Object.freeze({
  [HELIOS_ACTIVITY_SECTOR_ID]: Object.freeze({
    sectorId: HELIOS_ACTIVITY_SECTOR_ID,
    chain: HELIOS_CAUSAL_CHAIN,
    stationId: 'station_helios',
    newsKind: 'helios_claim_story',
    cycleNewsText: heliosCycleNewsText,
  }),
  [TETHYS_ACTIVITY_SECTOR_ID]: Object.freeze({
    sectorId: TETHYS_ACTIVITY_SECTOR_ID,
    chain: TETHYS_CAUSAL_CHAIN,
    stationId: 'station_customs',
    newsKind: 'tethys_quiet_handoff',
    cycleNewsText: tethysCycleNewsText,
  }),
  [VESTA_ACTIVITY_SECTOR_ID]: Object.freeze({
    sectorId: VESTA_ACTIVITY_SECTOR_ID,
    chain: VESTA_CAUSAL_CHAIN,
    stationId: 'station_forge',
    newsKind: 'vesta_feedstock_day',
    cycleNewsText: vestaCycleNewsText,
  }),
  [DIONE_LANE_SECTOR_ID]: Object.freeze({
    sectorId: DIONE_LANE_SECTOR_ID,
    chain: DIONE_CAUSAL_CHAIN,
    stationId: 'station_dione',
    newsKind: 'dione_convoy_day',
    cycleNewsText: dioneCycleNewsText,
  }),
  [KEPLER_SCAR_SECTOR_ID]: Object.freeze({
    sectorId: KEPLER_SCAR_SECTOR_ID,
    chain: KEPLER_CAUSAL_CHAIN,
    stationId: 'station_kepler_scar',
    newsKind: 'kepler_bazaar_tally',
    cycleNewsText: keplerCycleNewsText,
  }),
  [ORCUS_SHADOW_SECTOR_ID]: Object.freeze({
    sectorId: ORCUS_SHADOW_SECTOR_ID,
    chain: ORCUS_CAUSAL_CHAIN,
    stationId: 'station_orcus_shadow',
    newsKind: 'orcus_plinth_round',
    cycleNewsText: orcusCycleNewsText,
  }),
  // Lived-in sectors: one live link at a time (maxConcurrent 1, against the shared cap of two)
  // and a 90 s calm after the ledger arms before the first link may start.
  [PALLAS_ACTIVITY_SECTOR_ID]: Object.freeze({
    sectorId: PALLAS_ACTIVITY_SECTOR_ID,
    chain: PALLAS_CAUSAL_CHAIN,
    stationId: 'station_smuggler',
    newsKind: 'pallas_drift_day',
    cycleNewsText: pallasCycleNewsText,
    maxConcurrent: 1,
    calmS: 90,
  }),
  [SKER_ACTIVITY_SECTOR_ID]: Object.freeze({
    sectorId: SKER_ACTIVITY_SECTOR_ID,
    chain: SKER_CAUSAL_CHAIN,
    stationId: 'station_sker',
    newsKind: 'sker_toll_bend',
    cycleNewsText: skerCycleNewsText,
    maxConcurrent: 1,
    calmS: 90,
  }),
});

