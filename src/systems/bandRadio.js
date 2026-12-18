// A1 The Band — deterministic tuner/content owner.
//
// This system owns only state.bandRadio. It routes visible ticker copy through the one-voice
// arbiter and emits audio-bed intents. The numbers station cannot create a wreck rumor: it waits
// for a matching, root-supplied canonical band:bearingResolved receipt.

import { isScanDue } from '../core/runReset.js';
import { hash32 } from '../core/rng.js';
import { weatherForecast } from '../data/seasonalWeather.js';
import { WEATHER_SECTOR_IDS, rockStreamFrontRow } from '../data/environmentalMachinery.js';
import {
  adventureSenseFor, adventureSenseSteeringOverride, isAdventureSensesActive,
  packIdForEntity, SENSE_STATE,
} from '../ai/adventureSenses.js';
import { coldBesideEntities, GHOST_LISTEN_RANGE_WU, isPlayerColdDark } from './cloak.js';
import { localizeText } from '../localization/sourceText.js';
import { entityIndexLaneVersion } from '../world/livingWorldViews.js';
import { queryLane, queryTagged, registerEntityTag } from '../core/entityQuery.js';
import { plantPoiById } from './plantEntityViews.js';
import { conflictPressureForSector } from '../data/conflictZones.js';
import { isCivilianEntity } from '../combat/stuntContracts.js';
import {
  staticSwarmBuildLine,
  BAND_BEARING_TEMPLATE,
  BAND_CHANNEL_BY_ID,
  BAND_EVENT_KEYS,
  TUNABLE_BAND_CHANNEL_IDS,
  bandSignalStrength,
  eligibleBandLines,
  resolveLandmarkBleed,
  selectBandLine,
} from '../data/bandRadio.js';
import {
  NUMBERS_SHADOW_NOISE,
  NUMBERS_SHADOW_STATION,
  numbersShadowFact,
} from '../data/numbersShadow.js';
import { hullInSolidRadarShadow } from '../world/solidDressing.js';
import { radioObserverMercyPlant } from './plants/radioObserverMercy.js';
import {
  resolveTownRadioTownNearEntities, radioLedgerRecentTexts,
  TOWN_RADIO_EVENT_KINDS, TOWN_RADIO_RANGE_WU as TOWN_RADIO_RANGE_WU_DATA,
} from '../data/townRadioVoice.js';

export const BAND_STATE_VERSION = 1;
export const BAND_PRIORITY = 5;
export const BAND_LINE_TTL_S = 4;
export const BAND_LINE_INTERVAL_S = 12;
export const BAND_MIN_SIGNAL = 0.08;
export const NUMBERS_DROP_DENOMINATOR = 29;
// fh2-d-radio-town-lines: generic band rotation near a town station speaks in that
// town's voice (see src/data/townRadioVoice.js). The range is centre-to-centre
// against the live station entity; deed/faction-channel lines still win ahead of it.
// The range constant lives with the shared resolver in the data module; this
// re-export keeps existing importers working.
export const TOWN_RADIO_RANGE_WU = TOWN_RADIO_RANGE_WU_DATA;
const _ghostEntitiesScratch = [];
// fh2-u-ghost-eavesdrop: running cold beside a pack overhears its destination order after a
// short dwell; one canned spoof per pack then reroutes it to a chosen sector hazard.
export const GHOST_SCAN_INTERVAL_S = 0.25;
export const GHOST_DWELL_S = 2.0;
export const GHOST_ARRIVE_WU = 160;

const LANDMARK_PROXIMITY_SAMPLE_INTERVAL_S = 0.2;
// Live landmark carriers, one per authored landmark (see flavor/060-quiessence, 070-hush, and the
// Resonance Obelisk landmark lore). The runtime samples world entities carrying the source's data
// key and feeds the falloff strength into resolveLandmarkBleed.
const LIVE_LANDMARK_SOURCES = Object.freeze({
  landmark_quiessence: Object.freeze({
    sectorId: 'sector_pallas_drift',
    dataKey: 'flavorTargetRef',
    dataValue: 'landmark_c14_quiessence',
    falloffRadius: 1600,
  }),
  planet_hush: Object.freeze({
    sectorId: 'sector_eunomia_gulf',
    dataKey: 'flavorSourceId',
    dataValue: 'planet_hush',
    falloffRadius: 2400,
  }),
  resonance_obelisk: Object.freeze({
    sectorId: 'sector_veil_nebula',
    dataKey: 'flavorTargetRef',
    dataValue: 'landmark_c2_resonance_obelisk',
    falloffRadius: 1900,
  }),
  // The Band wrote voice for these three carriers (040-band.js landmark_bleed idents + lines);
  // the sampler never fed their strengths, so the lines could not fire. Same data-key shape as
  // the obelisk: the landmark POI carries its flavorTargetRef, and a live bandProximityRadius
  // on the entity outranks the falloff here.
  wreck_cathedral: Object.freeze({
    sectorId: 'sector_io_reach',
    dataKey: 'flavorTargetRef',
    dataValue: 'landmark_c1_wreck_cathedral_concord_vigilant',
    falloffRadius: 1500,
  }),
  candle_fleet: Object.freeze({
    sectorId: 'sector_helios_prime',
    dataKey: 'flavorTargetRef',
    dataValue: 'landmark_c3_candle_fleet',
    falloffRadius: 1200,
  }),
  lung_of_charon: Object.freeze({
    sectorId: 'sector_charon_expanse',
    dataKey: 'flavorTargetRef',
    dataValue: 'landmark_c7_lung_of_charon',
    falloffRadius: 1600,
  }),
});
const LIVE_LANDMARK_SOURCE_ENTRIES = Object.freeze(Object.entries(LIVE_LANDMARK_SOURCES));
// Flavor-ref carriers are spawn-time stamped, matching core's flavorCarriers counter lane.
const LANDMARK_CARRIER_TAG = registerEntityTag('bandLandmarkCarrier',
  (e) => !!(e && e.data && (e.data.flavorTargetRef != null || e.data.flavorSourceId != null)));
const _landmarkCarrierScratch = [];
const _shadowPoiScratch = [];
// Version-latched carrier list: the 5 Hz sample only re-walks the entity Map when the indexed
// set changes (or the sector changes) — between bumps it distance-checks the handful of
// entities that can carry a live landmark source.
const _landmarkCarrierCache = { version: -1, sectorId: null, carriers: [] };
// Membership latch: only flavor-ref-stamped entities can sit in `carriers`, so the counter
// lane survives projectile/pickup churn that used to wake the entityMap walk every sample.
const LANDMARK_CARRIER_LANES = ['flavorCarriers'];
const _landmarkStrengths = Object.fromEntries(LIVE_LANDMARK_SOURCE_ENTRIES.map(([sourceId]) => [sourceId, 0]));

export function numbersBearingDue(programSeed, sequence) {
  return (hash32(programSeed || 1, 'band-numbers-drop', sequence | 0) % NUMBERS_DROP_DENOMINATOR) === 0;
}

// inf-band-rank: the career ids the ladder kernel completes (src/careers/ladders/*Defs.js). Only
// these map onto an authored `player.rank_*` band key; anything else is not a rank.
const BAND_RANK_CAREER_IDS = new Set(['hauler', 'hunter', 'prospector']);

export function deriveBandEventKeys(event, payload = {}, state = {}) {
  if (event === 'sector:enter') {
    // Crossing the closure: the Vael keep their space sealed; a civilian hull entering it is a
    // deed the Margin reports. `payload.sector` is the live sector def; `sectorId` is the fallback.
    const sector = payload.sector && typeof payload.sector === 'object' ? payload.sector : null;
    const factionId = sector ? sector.factionId : null;
    return factionId === 'faction_vael' ? ['player.cross_vale_closure'] : [];
  }
  if (event === 'freight:loss') {
    return state.playerId != null && payload.killerId === state.playerId
      ? ['player.destroy_freighter']
      : [];
  }
  if (event === 'mission:completed') {
    const keys = [];
    if (payload.type === 'patrol_clear') keys.push('player.clear_lane');
    if (payload.source === 'economyContract'
      && payload.type === 'cargo_delivery'
      && payload.causeTag === 'infrastructure_disruption') {
      keys.push('player.break_blockade');
    }
    if (payload.type === 'lw_helios_empty_plinth'
      || payload.missionId === 'lw_helios_empty_plinth'
      || payload.townFirstJob === true) {
      // PL-60: You finish a town's first job — Static: "Helios Prime says thanks, whoever you are."
      keys.push('player.town_first_job');
    }
    if (payload.racingContractId != null && Number(payload.racePosition) > 1
      && Number(payload.raceEntrants) > 1
      && state.world && state.world.currentSectorId === 'sector_helios_prime') {
      // PL-211: beaten to the line at the Helios crescent — a rival took the race. Positions
      // exist only when real rivals ran (a time trial has no field), and the crescent circuit
      // is the Slipway's home water; elsewhere a loss is nobody's gossip.
      keys.push('player.kid_took_a_race');
    }
    return keys;
  }
  if (event === 'pitborn:cullSettled') {
    // PL-58: the yard only settles when the run scored and paid a purse — that IS
    // winning the Pit. A cold house emits nothing and opens nothing.
    return (Number(payload.purse) || 0) > 0 ? ['player.won_pit'] : [];
  }
  if (event === 'band:throwShipStation') {
    // PL-52: You throw a ship into a station — the Static roasts: "Whoever parked that in the dock: bold."
    return ['player.throw_ship_station'];
  }
  if (event === 'band:tenNearMisses') {
    // PL-54: Ten near misses in one minute — Static: "Traffic advisory: there's one of those out today."
    return ['player.ten_near_misses'];
  }
  if (event === 'tumblerVault:claimed') {
    // OVH-14: cracking the Sedna prototype vault is Lane Nine news.
    return ['player.tumbler_vault_heist'];
  }
  if (event === 'band:lostWantedSearch') {
    return ['player.lost_wanted_search'];
  }
  if (event === 'heat:changed') {
    // PL-59: You lose a search while wanted — Static: "Concord would like a word with a certain rope."
    const prev = Number(payload.previousValue != null ? payload.previousValue : payload.value) || 0;
    const threshold = Number(payload.threshold) || 0.15;
    const prevLevel = Number.isInteger(payload.previousLevel) ? payload.previousLevel : -1;
    const wasWanted = prev >= threshold || prevLevel >= 1 || (payload.wantedCrossed && !payload.wanted);
    const escaped = payload.reason === 'escaped heat radius' || payload.reason === 'broke the sweep';
    return wasWanted && escaped ? ['player.lost_wanted_search'] : [];
  }
  if (event === 'player:death') {
    // PL-55: killed by TRAFFIC — a civilian hull, not a hostile. The receipt's killerId
    // still resolves at emit time; the law layer's own civilian test decides "traffic".
    const killer = payload.killerId != null && state.entities && typeof state.entities.get === 'function'
      ? state.entities.get(payload.killerId) : null;
    return killer && isCivilianEntity(killer) ? ['player.killed_by_traffic'] : [];
  }
  if (event === 'line:classChanged') {
    // PL-56: the lineProgression owner emits this only when the class ladder moves UP —
    // a bigger Line on the lane is exactly what the Static would gossip about.
    return ['player.line_class_up'];
  }
  if (event === 'warrant:hunterDisabled') {
    // The Margin reports the kill only when the player's hull did it — a hunter downed by another
    // party is the bond office's story, not the Tessera's.
    return payload.byPlayer === true ? ['player.downed_hunter'] : [];
  }
  if (event === 'career:ladder:completed') {
    // inf-band-rank: a finished career ladder is a rank the institutions print tickets for. The
    // ladders are the player's own careers (hauler / hunter / prospector) and the ladder kernel
    // grants its completion receipt exactly once, so the key opens once per career per save. An
    // unknown career id is nobody's rank and stays off the band.
    return BAND_RANK_CAREER_IDS.has(payload.careerId) ? [`player.rank_${payload.careerId}`] : [];
  }
  if (event === 'entity:killed') {
    // The ordinary kill — a hostile wing downed in a running fight — is the deed the band never
    // mentioned. It reports only when the player's own guns did it and the victim was actually
    // hostile to them: an accident or a rival's work is somebody else's story.
    return state.playerId != null && payload.killerId === state.playerId
      && payload.targetHostileToPlayer === true
      ? ['player.downed_raider']
      : [];
  }
  if (event === 'dock:docked') {
    const player = state.entities && typeof state.entities.get === 'function'
      ? state.entities.get(state.playerId)
      : null;
    const hull = player && Number(player.hull);
    const hullMax = player && Number(player.hullMax);
    return Number.isFinite(hull) && Number.isFinite(hullMax) && hull > 0 && hullMax > 0
      && hull / hullMax < 0.25
      ? ['player.dock_heavily_damaged']
      : [];
  }
  // --- Lane Nine: the Static reports the deed plants (design/program/INFERENCE_PLANTS.md §E).
  // Plant receipts first: the emitting plant owns the verdict; the Static only reads it.
  if (event === 'plants:pl246:taken') {
    // PL-112: the Io Plume scoured the corridor and took the loose thing — the player rode it.
    return ['player.rode_the_plume'];
  }
  if (event === 'plants:pl181:quenched') {
    // PL-186: the hot pod made the crossing and Vesta's coolant fall quenched it on the instant.
    return ['player.quenched_hot_cargo'];
  }
  if (event === 'plants:theArch') {
    // PL-187: the living Charon arch — only the inhale crossing is a story ("if you must").
    return payload.kind === 'threadedNarrow' ? ['player.threaded_arch_inhale'] : [];
  }
  if (event === 'plants:deadLaneRelit') {
    // PL-209: the player's towed lamp line relit a dark lane's beacon.
    return ['player.relit_dead_lane'];
  }
  if (event === 'plants:weldersSparks') {
    // PL-210: Slate mended something of the player's overnight. The engraved-stolen variant is
    // somebody else's property coming home — a different story the row does not claim.
    return payload.kind === 'mended' ? ['player.slate_mended_overnight'] : [];
  }
  if (event === 'plants:chasedThief') {
    // PL-160: the player lined the chased thief — the stolen load goes home to its owners.
    return payload.kind === 'lined' ? ['player.returned_stolen_cargo'] : [];
  }
  if (event === 'plants:pl146:call') {
    // PL-134: the first caller left a lamp burning on the player's rock — its first night lit.
    return Number(payload.visit) === 1 ? ['player.yard_lamp_first_night'] : [];
  }
  if (event === 'plants:mistakenTow') {
    // PL-241: the recovery tug clamped on and towed the player in while they played dead.
    return ['player.towed_playing_dead'];
  }
  if (event === 'plants:figurehead') {
    // PL-242: a thrown Wasp stuck frozen to the passing Cryo ice barge (kind 'stuck').
    return payload.kind === 'stuck' ? ['player.froze_wasp_figurehead'] : [];
  }
  if (event === 'plants:pl247:scandal') {
    // PL-254: a whole wreck went on the yard Scale and the yard stopped to watch the number.
    return ['player.weighed_wreck_on_scale'];
  }
  if (event === 'plants:strangerDelivered') {
    // PL-255: the player pushed a disabled stranger's hull all the way to the dock.
    return ['player.pushed_stranger_dock'];
  }
  // Composed receipts from the radio observer (src/systems/plants/radioObserver.js): the
  // observer only emits when the whole deed is settled, so the mapping is one-to-one.
  if (event === 'plants:radio:beatTugToWreck') {
    // PL-111: the player downed the hull a recovery tug was still approaching. Today, the tug came second.
    return ['player.beat_tug_to_wreck'];
  }
  if (event === 'plants:radio:bellCracked') {
    // PL-135: the player cracked the Ceres Bell prop — struck by their hull or destroyed by them.
    return ['player.cracked_ceres_bell'];
  }
  if (event === 'plants:radio:threeRaceWins') {
    // PL-136: three circuit race wins inside one core day.
    return ['player.three_races_one_day'];
  }
  if (event === 'plants:radio:fiveTownsOneDay') {
    // PL-162: five distinct town docks inside one core day.
    return ['player.five_towns_one_day'];
  }
  if (event === 'plants:radio:markAllTowns') {
    // PL-240: the same hull mark worn into five distinct towns.
    return ['player.mark_all_five_towns'];
  }
  if (event === 'plants:radio:ceresBellTwice') {
    // PL-51: the Ceres Bell rung twice inside a minute.
    return ['player.ceres_bell_twice'];
  }
  if (event === 'plants:pl10:freightStowaway') {
    // PL-53: rode a freight string through a sector gate on the rope.
    return ['player.freight_stowaway'];
  }
  if (event === 'plants:pl211:kidWonRace') {
    // PL-211 via PL-22's lost race — authored line lives on player.kid_took_a_race (static_96).
    return ['player.kid_took_a_race'];
  }
  if (event === 'plants:pl135:bellCracked') {
    // PL-135 via PL-19's crack strike — same authored Static line as the radioObserver composition.
    return ['player.cracked_ceres_bell'];
  }
  if (event === 'plants:pl111:beatTug') {
    if (!payload) return [];
    return ['player.beat_tug'];
  }
  if (event === 'plants:pl185:lineCut') {
    if (!payload) return [];
    return ['player.line_cut'];
  }
  if (event === 'plants:pl57:fridgeMoved') {
    // PL-57: the Fridge changed sectors — the Static files the update.
    return ['player.fridge_update'];
  }
  // --- Lane Nine mercy batch (SMALL MERCIES §E PL-305..PL-320): the Static reports quiet
  // generosity. The mercy plant modules named by the rows had not landed when this battery
  // ran, so the two rows with a pure single-event read map directly here and the rest read
  // plantsRadioObserverMercy compositions (plants/radioObserverMercy.js) built from real
  // seams only; the substitutes are noted per row.
  if (event === 'tether:snapCatch') {
    // PL-308: the steadiest catch the telemetry rates ('clean'), in the crescent — the
    // rookies' home water (the Slipway kids' sector) — reads as a steadied first tow.
    // Substitute: no rookie identity exists until the pl294 steady-rookie module lands.
    return payload.rating === 'clean'
      && state.world && state.world.currentSectorId === 'sector_helios_prime'
      ? ['player.steadied_rookie_tow']
      : [];
  }
  if (event === 'plants:deadLaneThanks') {
    // PL-311: the lane leans on its horns in thanks for light carried back into the dark —
    // the closest real lantern receipt. Substitute: no borrowed-lantern return exists until
    // the pl288 lantern module lands.
    return ['player.returned_lantern_lit'];
  }
  if (event === 'plants:radioMercy:berthGifted') {
    // PL-305: a real approach at a town dock given up without docking — the berth handed on.
    // Substitute: the overloaded hauler's identity waits for the pl267 berth-gift module.
    return ['player.gave_berth_to_hauler'];
  }
  if (event === 'plants:radioMercy:spareLeft') {
    // PL-306: freight spilled by somebody else's guns and left lying on the lane.
    // Substitute: the broke-down hull that reaches it waits for the pl259 spare-share module.
    return ['player.left_working_spare'];
  }
  if (event === 'plants:pl260:fifty') {
    // PL-307: the fiftieth arrival at one station — keyed to pl260's own receipt so the
    // voice and the toll-paid chalk can never diverge (same seam, same reset scope).
    return ['player.fiftieth_arrival_paid'];
  }
  if (event === 'plants:radioMercy:leakTowedHome') {
    // PL-309: the tether:snapCatch tow latch still fresh when the player docked — the
    // stranger came home under the line, no bounty posted. Substitute: the leak identity
    // waits for the pl299 rescue module.
    return ['player.towed_stranger_home'];
  }
  if (event === 'plants:radioMercy:darkDockClean') {
    // PL-310: docked in a dark (low security) sector and no incident opened during the
    // stay — the tab was left open. Substitute: the unlocked hatch's owner waits for the
    // mercy module the row names.
    return ['player.fuel_tab_left_open'];
  }
  if (event === 'plants:radioMercy:chalkSeatThreeDays') {
    // PL-312: the same town dock three core days running — the market line knows them.
    return ['player.market_line_three_days'];
  }
  if (event === 'plants:radioMercy:skiffTowedHome') {
    // PL-313: the tow owner's own dock:docked receipt (via 'tow') — a crew brought the
    // player's skiff in.
    return ['player.skiff_towed_home'];
  }
  if (event === 'plants:radioMercy:repairWashed') {
    // PL-314: a repair receipt followed by a hull wash at the same dock inside one visit —
    // somebody tips. Substitute: a free wash waits for the pl275 wash-included module.
    return ['player.repairs_wash_included'];
  }
  if (event === 'plants:radioMercy:threeYieldsOneShift') {
    // PL-315: three real give-ways (dwelt in dock range, left without docking) in one shift.
    return ['player.three_yields_one_shift'];
  }
  if (event === 'plants:radioMercy:convoyPacedHome') {
    // PL-316: a surrendered stranger tethered, then the line release validated inside dock
    // range — paced them all the way in, wordless. Substitute: the convoy identity waits
    // for the pl292 convoy-pace module.
    return ['player.convoy_paced_stranger'];
  }
  if (event === 'plants:radioMercy:dawnWatchHeld') {
    // PL-317: holding slow station in dock range across a dawn without docking — somebody
    // kept the watch. Substitute: the window-plating deed waits for the pl289 module.
    return ['player.plated_window_flare'];
  }
  if (event === 'plants:radioMercy:kindnessChalks') {
    // PL-318: three distinct mercy deeds in one session — the chalks read like a fan letter.
    return ['player.callsign_kindness_chalks'];
  }
  if (event === 'plants:radioMercy:medalLeftNote') {
    // PL-319: a fresh achievement unlock — the medal taken. Substitute: the note left
    // behind waits for the pl270 medal-note module.
    return ['player.took_medal_left_note'];
  }
  if (event === 'plants:radioMercy:cleanTakeoffCoached') {
    // PL-320: left dock range and flew out a full window with no impact — one clean
    // takeoff off the launch mouth. Substitute: the coached rookie waits for the pl304
    // takeoff-coach module.
    return ['player.coached_clean_takeoff'];
  }
  if (event === 'claim:raidRepelled') {
    // PL-161: the player's yard held its first raid — claims emits this seam only for a win.
    return ['player.yard_held_first_raid'];
  }
  if (event === 'claim:defenseResolved') {
    // PL-161: the settlement seam; 'defended' is the win, a loss is the raiders' story.
    return payload.outcome === 'defended' ? ['player.yard_held_first_raid'] : [];
  }
  if (event === 'massline:npcLineCut') {
    // PL-185: the player's monofilament sweep cut another hull's line — neat work.
    return ['player.cut_another_tow_line'];
  }
  if (event === 'law:fineAssessed') {
    // PL-256: the pay receipt that charges the fine and clears the warrant — settled in full.
    // The re-dock echo (alreadySettled) and the shortfall refusal are not settlements.
    return payload.paid === true && payload.choice === 'pay' && payload.alreadySettled !== true
      ? ['player.fines_settled_full']
      : [];
  }
  if (event === 'law:obligationPaid') {
    // PL-113: the itemised restitution list ("Tolliver's list") reads all square when a named
    // harm is paid at a dock and no composed obligation is left open — the whole list, settled.
    if (payload.kind !== 'restitution' || payload.status !== 'paid') return [];
    if (!(state.ui && state.ui.docked === true)) return [];
    const composed = state.lawSecurity && state.lawSecurity.composed;
    const rows = composed && typeof composed === 'object' ? Object.values(composed) : null;
    if (!Array.isArray(rows) || rows.length === 0) return [];
    if (!rows.some((row) => row && row.kind === 'restitution')) return [];
    return rows.every((row) => row && row.status === 'paid') ? ['player.settled_whole_list'] : [];
  }
  return [];
}

export function defaultBandRadioState() {
  return {
    version: BAND_STATE_VERSION,
    channelId: null,
    sequence: 0,
    nextLineAtS: 0,
    identPending: false,
    effectiveKey: null,
    effectiveChannelId: null,
    effectiveSourceId: null,
    signalStrength: 0,
    eventKeys: {},
    proximitySources: {},
    lastLineIdByChannel: {},
    heardLineIds: [],
    heardEventKeys: [],
    pendingBearingRequest: null,
    numbersReceipt: null,
    pendingBearingAnnouncement: null,
    // fh2-u-ghost-eavesdrop: overheard pack orders, the one spoofed order per pack, and the
    // player's chosen spoof target per pack. Additive saved shape: old saves normalize to empty.
    ghost: { overheard: {}, spoofed: {}, targets: {}, spent: {} },
  };
}

export function normalizeBandRadioState(value) {
  const base = defaultBandRadioState();
  const input = value && typeof value === 'object' ? value : {};
  return {
    ...base,
    channelId: TUNABLE_BAND_CHANNEL_IDS.includes(input.channelId) ? input.channelId : null,
    sequence: nonNegativeInt(input.sequence),
    nextLineAtS: Math.max(0, finite(input.nextLineAtS, 0)),
    identPending: !!input.identPending,
    effectiveKey: stringOrNull(input.effectiveKey),
    effectiveChannelId: stringOrNull(input.effectiveChannelId),
    effectiveSourceId: stringOrNull(input.effectiveSourceId),
    signalStrength: clamp01(finite(input.signalStrength, 0)),
    eventKeys: copyTruthyMap(input.eventKeys),
    proximitySources: copyFiniteMap(input.proximitySources),
    lastLineIdByChannel: copyStringMap(input.lastLineIdByChannel),
    heardLineIds: uniqueStrings(input.heardLineIds, 256),
    heardEventKeys: uniqueStrings(input.heardEventKeys, 128),
    pendingBearingRequest: normalizeBearingRequest(input.pendingBearingRequest),
    numbersReceipt: normalizeBearingReceipt(input.numbersReceipt),
    pendingBearingAnnouncement: normalizeBearingReceipt(input.pendingBearingAnnouncement),
    ghost: normalizeGhostState(input.ghost),
  };
}

function normalizeGhostState(value) {
  const ghost = { overheard: {}, spoofed: {}, targets: {}, spent: {} };
  if (!value || typeof value !== 'object') return ghost;
  for (const [packId, row] of Object.entries(value.overheard && typeof value.overheard === 'object' ? value.overheard : {})) {
    if (!packId || !row || typeof row !== 'object') continue;
    if (!Number.isFinite(row.x) || !Number.isFinite(row.z)) continue;
    if (Object.keys(ghost.overheard).length >= 64) break;
    ghost.overheard[packId] = {
      packId,
      x: row.x, z: row.z,
      label: nonEmpty(row.label) || 'the far lane',
      memberIds: (Array.isArray(row.memberIds) ? row.memberIds : []).filter((id) => id != null).slice(0, 32),
      atS: Math.max(0, finite(row.atS, 0)),
      sectorId: stringOrNull(row.sectorId),
      holding: row.holding === true,
      goalKind: nonEmpty(row.goalKind) || (row.holding === true ? 'holding' : 'travel'),
    };
  }
  for (const [packId, row] of Object.entries(value.spoofed && typeof value.spoofed === 'object' ? value.spoofed : {})) {
    if (!packId || !row || typeof row !== 'object') continue;
    if (!Number.isFinite(row.x) || !Number.isFinite(row.z)) continue;
    if (Object.keys(ghost.spoofed).length >= 64) break;
    ghost.spoofed[packId] = {
      packId,
      x: row.x, z: row.z,
      label: nonEmpty(row.label) || 'the marked hazard',
      hazardId: stringOrNull(row.hazardId),
      atS: Math.max(0, finite(row.atS, 0)),
      sectorId: stringOrNull(row.sectorId),
    };
  }
  ghost.targets = copyStringMap(value.targets);
  // CX-fh2-u-ghost-eavesdrop-F: the spent ledger — one spoof per pack, for the pack's whole
  // life. Keyed by the same stable wing/squad id the pack reforms under, so it survives
  // arrival, re-forming and save/load. Old saves normalize to empty.
  for (const [packId, row] of Object.entries(value.spent && typeof value.spent === 'object' ? value.spent : {})) {
    if (!packId || !row || typeof row !== 'object') continue;
    if (Object.keys(ghost.spent).length >= 128) break;
    ghost.spent[packId] = {
      atS: Math.max(0, finite(row.atS, 0)),
      sectorId: stringOrNull(row.sectorId),
    };
  }
  // A pack with a live spoofed row has by definition spent its one spoof (covers saves
  // written before the spent ledger existed).
  for (const packId of Object.keys(ghost.spoofed)) {
    if (!ghost.spent[packId]) ghost.spent[packId] = { atS: ghost.spoofed[packId].atS || 0, sectorId: ghost.spoofed[packId].sectorId || null };
  }
  return ghost;
}

export const bandRadio = {
  name: 'bandRadio',

  init(ctx) {
    // Registry re-initialization is legal during hot reload/test restore. The module is a singleton,
    // so remove the previous bus bindings before attaching to a new context.
    for (const unsub of this._unsubs || []) {
      try { unsub(); } catch (_) {}
    }
    this.state = ctx.state;
    this.bus = ctx.bus;
    this.helpers = ctx.helpers || {};
    this.registry = ctx.registry || null;
    this._unsubs = [];
    this._lastStatusSignature = null;
    this._lastBedSignature = null;
    this._bearingRequestEmitted = false;
    this._nextLandmarkProximitySampleAtS = 0;
    this._ensureState();
    // Lane Nine mercy rows (PL-305..PL-320): the radio slice owns its composition observer.
    // plantsRuntime registration is the plants bank's file, so the band constructs
    // plantsRadioObserverMercy itself — the observer only emits receipts onto the bus (it
    // writes nothing), and the batch list above hears them. Re-init is legal; init()
    // unsubscribes its previous bindings first.
    if (!this._mercyObserver) {
      this._mercyObserver = Object.create(radioObserverMercyPlant);
      this._mercyObserver.init(ctx);
    }
    this._listen('band:tune', (payload) => this._setChannel(payload && payload.channelId));
    this._listen('band:cycle', () => this._cycleChannel());
    this._listen('band:sourceProximity', (payload) => this._setSourceProximity(payload));
    this._listen('sector:enter', (payload) => {
      this._clearSourceProximity();
      this._nextLandmarkProximitySampleAtS = 0;
      const own = this._ensureState();
      for (const eventKey of deriveBandEventKeys('sector:enter', payload || {}, this.state)) {
        if (BAND_EVENT_KEYS.includes(eventKey)) own.eventKeys[eventKey] = true;
      }
    });
    this._listen('band:ghostSpoof', (payload) => this._ghostSpoof(payload || {}));
    this._listen('band:ghostSpoofSelect', (payload) => this._ghostSpoofSelect(payload || {}));
    this._listen('band:bearingResolved', (payload) => this._acceptBearingResolution(payload));
    this._listen('band:bearingUnavailable', (payload) => this._rejectBearingResolution(payload));
    this._listen('physics:impact', (payload) => {
      if (!payload) return;
      const state = this.state;
      // The massline system owns the live throw receipt; the band reads its record instead of
      // tracking thrown hulls a second time.
      const thrown = state && state.massline2 && state.massline2.throw && state.massline2.throw.lastThrow;
      if (!thrown || thrown.payloadId == null) return;
      const now = Number(state && state.simTime) || 0;
      const thrownAt = Number(thrown.time);
      if (!Number.isFinite(thrownAt) || now < thrownAt || now - thrownAt > 5.0) return;
      const aId = payload.aId;
      const bId = payload.bId;
      let otherId = null;
      if (thrown.payloadId === aId) otherId = bId;
      else if (thrown.payloadId === bId) otherId = aId;
      if (otherId == null) return;
      const thrownEntity = state.entities && typeof state.entities.get === 'function'
        ? state.entities.get(thrown.payloadId)
        : (Array.isArray(state.entityList) ? state.entityList.find((e) => e && e.id === thrown.payloadId) : null);
      if (!thrownEntity || thrownEntity.type !== 'ship' || thrownEntity.id === state.playerId) return;
      const other = state.entities && typeof state.entities.get === 'function'
        ? state.entities.get(otherId)
        : (Array.isArray(state.entityList) ? state.entityList.find((e) => e && e.id === otherId) : null);
      if (other && other.type === 'station' && !(other.data && other.data.isGate)) {
        const own = this._ensureState();
        for (const eventKey of deriveBandEventKeys('band:throwShipStation', {}, state)) {
          if (BAND_EVENT_KEYS.includes(eventKey)) own.eventKeys[eventKey] = true;
        }
      }
    });
    this._recentNearMissTimes = [];
    this._clearGhostListening();
    this._nextGhostScanAtS = 0;
    const onNearMiss = (payload) => {
      if (!payload) return;
      const state = this.state;
      const now = Number(payload.t != null ? payload.t : (state && state.simTime)) || 0;
      // One close pass can raise both the horn ladder and the PL-01 plant for the same hull: count a
      // hull once per 2 s so ten near misses means ten passes, not five passes heard twice.
      const id = payload.entityId;
      this._recentNearMissTimes = this._recentNearMissTimes.filter((m) => now >= m.t && now - m.t <= 60.0);
      if (id != null && this._recentNearMissTimes.some((m) => m.id === id && now - m.t < 2.0)) return;
      this._recentNearMissTimes.push({ t: now, id });
      if (this._recentNearMissTimes.length >= 10) {
        this._recentNearMissTimes.length = 0;
        const own = this._ensureState();
        for (const eventKey of deriveBandEventKeys('band:tenNearMisses', {}, state)) {
          if (BAND_EVENT_KEYS.includes(eventKey)) own.eventKeys[eventKey] = true;
        }
      }
    };
    this._listen('traffic:nearMiss', onNearMiss);
    this._listen('traffic:nearMissPlant', onNearMiss);
    this._listen('dock:docked', () => {
      const build = this.state.settings?.bestSwarmBuild;
      if (build?.pending && typeof build.name === 'string' && build.name) {
        if (this._say(staticSwarmBuildLine(build.name), 'the_static')) {
          build.pending = false;
          this.bus.emit('band:swarmBuildAnnounced', { name: build.name });
        }
      }
    });
    for (const event of ['freight:loss', 'mission:completed', 'dock:docked', 'warrant:hunterDisabled', 'entity:killed', 'career:ladder:completed', 'line:classChanged', 'player:death', 'pitborn:cullSettled', 'heat:changed', 'band:lostWantedSearch',
      // Lane Nine plant receipts (the emitting plant owns the verdict) + composed receipts
      // from plantsRadioObserver + the yard/law/line seams the rows read.
      'plants:pl246:taken', 'plants:pl181:quenched', 'plants:theArch', 'plants:deadLaneRelit',
      'plants:weldersSparks', 'plants:chasedThief', 'plants:pl146:call', 'plants:mistakenTow',
      'plants:figurehead', 'plants:pl247:scandal', 'plants:strangerDelivered',
      'plants:radio:beatTugToWreck', 'plants:radio:bellCracked', 'plants:radio:threeRaceWins',
      'plants:radio:fiveTownsOneDay', 'plants:radio:markAllTowns', 'plants:radio:ceresBellTwice',
      'plants:pl10:freightStowaway', 'plants:pl57:fridgeMoved',
      'plants:pl111:beatTug', 'plants:pl185:lineCut', 'plants:pl135:bellCracked', 'plants:pl211:kidWonRace',
      'claim:raidRepelled', 'claim:defenseResolved', 'massline:npcLineCut',
      // Lane Nine mercy batch (PL-305..PL-320): direct seams + plantsRadioObserverMercy
      // receipts (one per settled deed, emitted at most once per session).
      'tether:snapCatch', 'plants:deadLaneThanks',
      'plants:radioMercy:berthGifted', 'plants:radioMercy:spareLeft', 'plants:pl260:fifty',
      'plants:radioMercy:leakTowedHome', 'plants:radioMercy:darkDockClean', 'plants:radioMercy:chalkSeatThreeDays',
      'plants:radioMercy:skiffTowedHome', 'plants:radioMercy:repairWashed', 'plants:radioMercy:threeYieldsOneShift',
      'plants:radioMercy:convoyPacedHome', 'plants:radioMercy:dawnWatchHeld', 'plants:radioMercy:kindnessChalks',
      'plants:radioMercy:medalLeftNote', 'plants:radioMercy:cleanTakeoffCoached',
      'law:fineAssessed', 'law:obligationPaid']) {
      this._listen(event, (payload) => {
        const own = this._ensureState();
        for (const eventKey of deriveBandEventKeys(event, payload || {}, this.state)) {
          if (BAND_EVENT_KEYS.includes(eventKey)) own.eventKeys[eventKey] = true;
        }
      });
    }
  },

  newGame() {
    this.state.bandRadio = defaultBandRadioState();
    // Mercy deed ledger is session state: a fresh run starts with a clean chalk board.
    if (this._mercyObserver) this._mercyObserver.reset();
    if (this._recentNearMissTimes) this._recentNearMissTimes.length = 0;
    this._lastStatusSignature = null;
    this._lastBedSignature = null;
    this._bearingRequestEmitted = false;
    this._clearGhostListening();
    this._nextGhostScanAtS = 0;
    this._emitBed({ active: false, reason: 'new-game' });
    this._nextLandmarkProximitySampleAtS = 0;
    this._emitStatus();
  },

  serialize() {
    const snapshot = clonePlain(normalizeBandRadioState(this._ensureState()));
    // Proximity and effective-carrier fields are derived from the live sector. Persisting them lets
    // a removed landmark follow the player across sector/load boundaries until some future emitter
    // happens to publish an explicit zero-strength sample.
    snapshot.proximitySources = {};
    snapshot.effectiveKey = null;
    snapshot.effectiveChannelId = snapshot.channelId;
    snapshot.effectiveSourceId = null;
    snapshot.signalStrength = 0;
    snapshot.identPending = !!snapshot.channelId;
    return snapshot;
  },

  deserialize(data) {
    this.state.bandRadio = normalizeBandRadioState(data);
    // The saved ledger owns heard and spent orders. An in-progress listen belongs to
    // the old roster and its start time may still be in the future after loading.
    this._clearGhostListening();
    this._clearSourceProximity();
    this._nextLandmarkProximitySampleAtS = 0;
    this._bearingRequestEmitted = false;
    this._lastStatusSignature = null;
    this._lastBedSignature = null;
    this._emitStatus();
    return this.state.bandRadio;
  },

  update(_dt, state) {
    if (state) this.state = state;
    // The mercy observer sweeps its armed windows (clean takeoff, unlooted spill, dawn
    // watch) ahead of any tuner early-return, so deeds settle in every mode the band runs.
    if (this._mercyObserver) this._mercyObserver.update(_dt, state);
    const own = this._ensureState();
    const now = Math.max(0, finite(this.state.simTime, 0));
    // Ghost eavesdrop runs on the cold cloak, not the tuner: scan before every tuned early-return.
    this._updateGhostEavesdrop(now);
    const tuned = own.channelId && BAND_CHANNEL_BY_ID[own.channelId];
    const inRun = this.state.run?.kind === 'survival' && this.state.run.phase !== 'inactive';
    if (!inRun) this._sampleLiveLandmarkProximity(now);
    if (inRun || !tuned || this.state.mode !== 'flight' || !!(this.state.ui && this.state.ui.docked)) {
      own.signalStrength = 0;
      own.effectiveChannelId = tuned ? tuned.id : null;
      own.effectiveSourceId = null;
      own.effectiveKey = tuned ? tuned.id : null;
      this._emitBed({ active: false, reason: inRun ? 'crucible' : (tuned ? 'not-in-flight' : 'off') });
      this._emitStatus();
      return;
    }

    const context = this._signalContext();
    const bleed = resolveLandmarkBleed(own.proximitySources);
    const effectiveKey = bleed ? `landmark:${bleed.sourceId}` : tuned.id;
    if (own.effectiveKey !== effectiveKey) {
      own.effectiveKey = effectiveKey;
      own.identPending = true;
      own.nextLineAtS = Math.min(own.nextLineAtS, now);
    }
    own.effectiveChannelId = bleed ? 'landmark_bleed' : tuned.id;
    own.effectiveSourceId = bleed ? bleed.sourceId : null;
    own.signalStrength = bleed ? bleed.strength : bandSignalStrength(tuned, context);

    if (bleed && bleed.silence) {
      this._emitBed({
        active: false, silence: true, sourceId: bleed.sourceId,
        channelId: own.channelId, effectiveChannelId: 'landmark_bleed', strength: own.signalStrength,
      });
      this._emitStatus({ silence: true });
      return;
    }

    const floorBusy = this._voiceFloorBusy();
    const audible = own.signalStrength >= BAND_MIN_SIGNAL && !floorBusy;
    this._emitBed({
      active: audible,
      channelId: own.channelId,
      effectiveChannelId: own.effectiveChannelId,
      sourceId: own.effectiveSourceId,
      strength: own.signalStrength,
      bed: bleed ? bleed.bed : tuned.bed,
      reason: floorBusy ? 'voice-floor-busy' : (audible ? 'tuned' : 'weak-signal'),
    });
    this._emitStatus({ floorBusy });
    if (!audible || now < own.nextLineAtS) return;

    if (own.pendingBearingAnnouncement && this._speakBearingAnnouncement(own.pendingBearingAnnouncement)) {
      own.pendingBearingAnnouncement = null;
      own.nextLineAtS = now + this._cadenceForSignal(own.signalStrength);
      return;
    }

    if (own.identPending) {
      const ident = bleed ? bleed.ident : tuned.ident;
      if (ident && this._say(ident, own.effectiveChannelId)) {
        own.identPending = false;
        own.nextLineAtS = now + this._cadenceForSignal(own.signalStrength);
      } else if (!ident) {
        own.identPending = false;
      }
      return;
    }

    // A deed key earns one airing: once any line for the key has been heard the
    // debt is settled and its alternates return to the open rotation.
    const eventLines = !bleed && tuned ? eligibleBandLines(tuned, {
      eventKeys: own.eventKeys,
      reachRep: context.reachRep,
    }).filter((line) => line.eventKey) : [];
    const heardKeys = new Set(own.heardEventKeys);
    for (const line of eventLines) {
      if (own.heardLineIds.includes(line.id)) heardKeys.add(line.eventKey);
    }
    const pendingReports = [];
    for (const line of eventLines) {
      if (!heardKeys.has(line.eventKey) && !pendingReports.some((row) => row.eventKey === line.eventKey)) {
        pendingReports.push(line);
      }
    }

    const weatherSector = this.state.world && this.state.world.currentSectorId;
    if (WEATHER_SECTOR_IDS.has(weatherSector)) {
      const forecast = weatherForecast(weatherSector, now);
      if (forecast.id !== own.lastWeatherForecastId && !pendingReports.length
          && this._say(forecast, own.effectiveChannelId)) {
        own.lastWeatherForecastId = forecast.id;
        own.nextLineAtS = now + this._cadenceForSignal(own.signalStrength);
        return;
      }
    }

    if (tuned.id === 'numbers_station' && !bleed) {
      const shadowLine = this._numbersShadowLine();
      if (shadowLine) {
        if (!this._say(shadowLine, tuned.id)) return;
        own.lastLineIdByChannel[effectiveKey] = shadowLine.id;
        this._noteHeard(own, shadowLine);
        own.sequence += 1;
        own.nextLineAtS = now + this._cadenceForSignal(own.signalStrength);
        return;
      }
    }

    if (tuned.id === 'numbers_station' && !bleed && !own.numbersReceipt) {
      if (own.pendingBearingRequest) {
        this._emitOutstandingBearingRequest();
        own.nextLineAtS = now + this._cadenceForSignal(own.signalStrength);
        return;
      }
      if (numbersBearingDue(this._programSeed(), own.sequence)) {
        this._beginBearingRequest(now);
        own.sequence += 1;
        own.nextLineAtS = own.pendingBearingAnnouncement
          ? now
          : now + this._cadenceForSignal(own.signalStrength);
        return;
      }
    }

    if (pendingReports.length) {
      const report = pendingReports[own.sequence % pendingReports.length];
      if (!this._say(report, tuned.id)) return;
      own.lastLineIdByChannel[effectiveKey] = report.id;
      this._noteHeard(own, report);
      own.sequence += 1;
      own.nextLineAtS = now + this._cadenceForSignal(own.signalStrength);
      return;
    }

    // Once a deed's report has aired, its alternate lines leave the rotation —
    // the receipt is heard once, then the band moves on.
    const openEventKeys = own.eventKeys ? { ...own.eventKeys } : {};
    for (const key of heardKeys) delete openEventKeys[key];
    const source = bleed || tuned;
    // fh2-d-radio-town-lines: near a town station the generic rotation is that
    // town's bank (bank kinds rotate with the band sequence so successive picks
    // cycle hauler/courier/miner/patrol — on this tuned band that rotation is
    // only chatter, aired as such, never a claimed ship event); deed lines
    // still win inside the picker. The picker walks past the bark director's
    // own recent-lines window (its voice ledger inside the repeat guard), not
    // the never-expiring heard list, so an aged-out line can speak again.
    const townCtx = bleed ? null : this._townRadioContext(own.sequence);
    const directorRuntime = this.state && this.state.barkDirectorRuntime;
    const recentTexts = radioLedgerRecentTexts(directorRuntime && directorRuntime.voiceLedger, now);
    const line = bleed
      ? selectLandmarkLine(bleed, this._programSeed(), own.sequence, context.sectorId,
        own.lastLineIdByChannel[effectiveKey])
      : selectBandLine(tuned, {
        eventKeys: openEventKeys,
        reachRep: context.reachRep,
        lastLineId: own.lastLineIdByChannel[effectiveKey],
        townId: townCtx ? townCtx.town.townId : null,
        townKind: townCtx ? townCtx.townKind : null,
        recentTexts,
        factionId: townCtx ? townCtx.town.factionId : null,
      }, this._programSeed(), own.sequence, context.sectorId);
    let said = false;
    if (line && line.townId) {
      said = this._sayTownLine(line, townCtx);
      if (!said) {
        // The director refused the town pick (its whole bank is inside the
        // repeat window): advance the sequence and the next-line timer and air
        // the generic line for this slot instead, so the band never goes mute
        // retrying the same refusal every tick.
        const genericLine = selectBandLine(tuned, {
          eventKeys: openEventKeys,
          reachRep: context.reachRep,
          lastLineId: own.lastLineIdByChannel[effectiveKey],
        }, this._programSeed(), own.sequence + 1, context.sectorId);
        if (genericLine && this._say(genericLine, source.id || own.effectiveChannelId)) {
          own.lastLineIdByChannel[effectiveKey] = genericLine.id;
          this._noteHeard(own, genericLine);
        }
        own.sequence += 1;
        own.nextLineAtS = now + this._cadenceForSignal(own.signalStrength);
        return;
      }
    } else if (line) {
      said = this._say(line, source.id || own.effectiveChannelId);
    }
    if (!line || !said) return;
    own.lastLineIdByChannel[effectiveKey] = line.id;
    this._noteHeard(own, line);
    own.sequence += 1;
    own.nextLineAtS = now + this._cadenceForSignal(own.signalStrength);
  },

  destroy() {
    // Full unsubscribe of the mercy observer's own bus bindings before the band's.
    if (this._mercyObserver) {
      this._mercyObserver.destroy();
      this._mercyObserver = null;
    }
    if (this._recentNearMissTimes) this._recentNearMissTimes.length = 0;
    for (const unsub of this._unsubs || []) {
      try { unsub(); } catch (_) {}
    }
    this._unsubs = [];
    this._emitBed({ active: false, reason: 'destroy' });
  },

  _listen(event, handler) {
    if (!this.bus || typeof this.bus.on !== 'function') return;
    const unsub = this.bus.on(event, handler);
    if (typeof unsub === 'function') this._unsubs.push(unsub);
  },

  _ensureState() {
    const current = this.state && this.state.bandRadio;
    if (!current || current.version !== BAND_STATE_VERSION) {
      this.state.bandRadio = normalizeBandRadioState(current);
    }
    return this.state.bandRadio;
  },

  _programSeed() {
    return ((this.state.meta && this.state.meta.seed) >>> 0) || 1;
  },

  _setChannel(channelId) {
    const own = this._ensureState();
    const next = TUNABLE_BAND_CHANNEL_IDS.includes(channelId) ? channelId : null;
    if (own.channelId === next) return;
    own.channelId = next;
    own.identPending = !!next;
    own.effectiveKey = null;
    own.effectiveChannelId = next;
    own.effectiveSourceId = null;
    own.signalStrength = 0;
    own.nextLineAtS = Math.max(0, finite(this.state.simTime, 0));
    this._emitBed({ active: false, reason: next ? 'retune' : 'off' });
    this._emitStatus();
  },

  _sampleLiveLandmarkProximity(now) {
    if (now < finite(this._nextLandmarkProximitySampleAtS, 0)) return false;
    const entities = this.state && this.state.entities;
    if (!entities || typeof entities.get !== 'function' || typeof entities.values !== 'function') return false;
    const player = entities && typeof entities.get === 'function'
      ? entities.get(this.state.playerId)
      : null;
    this._nextLandmarkProximitySampleAtS = now + LANDMARK_PROXIMITY_SAMPLE_INTERVAL_S;
    if (!player || !finitePoint(player.pos)) {
      const own = this._ensureState();
      for (const [sourceId] of LIVE_LANDMARK_SOURCE_ENTRIES) setProximityValue(own.proximitySources, sourceId, 0);
      return true;
    }

    const sectorId = this.state.world && this.state.world.currentSectorId;
    const carrierVersion = entityIndexLaneVersion(this.state, LANDMARK_CARRIER_LANES);
    const carriers = (carrierVersion < 0
      || _landmarkCarrierCache.version !== carrierVersion
      || _landmarkCarrierCache.sectorId !== sectorId)
      ? this._scanLandmarkCarriers(entities, sectorId, player)
      : _landmarkCarrierCache.carriers;
    if (carriers.length === 0) {
      const own = this._ensureState();
      for (const [sourceId] of LIVE_LANDMARK_SOURCE_ENTRIES) setProximityValue(own.proximitySources, sourceId, 0);
      return true;
    }
    const strengths = _landmarkStrengths;
    for (const [sourceId] of LIVE_LANDMARK_SOURCE_ENTRIES) strengths[sourceId] = 0;
    for (const carrier of carriers) {
      const { entity, sourceId, source } = carrier;
      if (!entity || entity.alive === false || !finitePoint(entity.pos)) continue;
      const data = entity.data && typeof entity.data === 'object' ? entity.data : {};
      const configuredRadius = finite(data.bandProximityRadius, source.falloffRadius);
      const falloffRadius = configuredRadius > 0 ? configuredRadius : source.falloffRadius;
      const centerDistance = Math.hypot(entity.pos.x - player.pos.x, entity.pos.z - player.pos.z);
      const surfaceDistance = Math.max(0, centerDistance - Math.max(0, finite(entity.radius, 0)));
      const strength = clamp01(1 - surfaceDistance / falloffRadius);
      strengths[sourceId] = Math.max(strengths[sourceId], strength);
    }

    const own = this._ensureState();
    for (const [sourceId] of LIVE_LANDMARK_SOURCE_ENTRIES) {
      setProximityValue(own.proximitySources, sourceId, strengths[sourceId]);
    }
    return true;
  },

  _scanLandmarkCarriers(entities, sectorId, player) {
    const carriers = _landmarkCarrierCache.carriers;
    carriers.length = 0;
    const sectorEntries = LIVE_LANDMARK_SOURCE_ENTRIES.filter(([, source]) => source.sectorId === sectorId);
    if (sectorEntries.length === 0) {
      _landmarkCarrierCache.version = -1;
      _landmarkCarrierCache.sectorId = sectorId;
      return carriers;
    }
    for (const entity of queryTagged(this.state, LANDMARK_CARRIER_TAG, _landmarkCarrierScratch, 'map')) {
      if (!entity || entity === player || entity.alive === false || !finitePoint(entity.pos)) continue;
      const data = entity.data && typeof entity.data === 'object' ? entity.data : {};
      const entitySectorId = stringOrNull(entity.sectorId) || stringOrNull(data.sectorId);
      if (entitySectorId && entitySectorId !== sectorId) continue;
      for (const [sourceId, source] of sectorEntries) {
        if (data[source.dataKey] !== source.dataValue) continue;
        carriers.push({ entity, sourceId, source });
      }
    }
    _landmarkCarrierScratch.length = 0;
    _landmarkCarrierCache.version = entityIndexLaneVersion(this.state, LANDMARK_CARRIER_LANES);
    _landmarkCarrierCache.sectorId = sectorId;
    return carriers;
  },

  _cycleChannel() {
    const own = this._ensureState();
    const currentIndex = TUNABLE_BAND_CHANNEL_IDS.indexOf(own.channelId);
    const next = currentIndex < 0
      ? TUNABLE_BAND_CHANNEL_IDS[0]
      : (currentIndex + 1 < TUNABLE_BAND_CHANNEL_IDS.length
        ? TUNABLE_BAND_CHANNEL_IDS[currentIndex + 1]
        : null);
    this._setChannel(next);
  },

  _setSourceProximity(payload) {
    // Derive the accept-set from the source table so adding a source can never leave this seam
    // silently dropping the new id (a stale hardcoded allowlist read as "applied" but no-oped).
    if (!payload || !Object.prototype.hasOwnProperty.call(LIVE_LANDMARK_SOURCES, payload.sourceId)) return;
    const own = this._ensureState();
    const strength = clamp01(finite(payload.strength, 0));
    if (strength <= 0) delete own.proximitySources[payload.sourceId];
    else own.proximitySources[payload.sourceId] = strength;
  },

  _clearSourceProximity() {
    const own = this._ensureState();
    own.proximitySources = {};
    own.effectiveKey = null;
    own.effectiveChannelId = own.channelId;
    own.effectiveSourceId = null;
    own.signalStrength = 0;
    own.identPending = !!own.channelId;
  },

  _numbersShadowLine() {
    const station = NUMBERS_SHADOW_STATION;
    const world = this.state.world || {};
    if (world.currentSectorId !== station.sectorId) return null;
    const pois = world.activeSector && Array.isArray(world.activeSector.pois) ? world.activeSector.pois : null;
    if (!pois) return null;
    const broadcaster = pois.find((row) => row && row.poiId === station.broadcasterPoiId && finitePoint(row.pos));
    if (!broadcaster) return null;
    const occluder = shadowBody(this.state, station.occluderPoiId, station.sectorId);
    const reward = shadowBody(this.state, station.rewardPoiId, station.sectorId);
    const occluderName = displayName(occluder);
    const rewardName = displayName(reward);
    if (!occluder || !reward || !occluderName || !rewardName) return null;
    const entities = this.state.entities;
    const player = entities && typeof entities.get === 'function' ? entities.get(this.state.playerId) : null;
    if (!player || !finitePoint(player.pos)) return null;
    if (!hullInSolidRadarShadow(occluder, broadcaster.pos, player.pos)) {
      return { id: 'numbers_shadow_noise', text: NUMBERS_SHADOW_NOISE };
    }
    const text = numbersShadowFact(
      occluderName,
      rewardName,
      reward.pos.x - occluder.pos.x,
      reward.pos.z - occluder.pos.z,
    );
    return text ? { id: 'numbers_shadow_clean', text } : null;
  },

  _signalContext() {
    const world = this.state.world || {};
    const sectorId = world.currentSectorId || null;
    const sector = sectorId && world.sectors && world.sectors[sectorId] || {};
    const stations = Array.isArray(sector.stations) ? sector.stations : [];
    const activePresence = Object.values(
      (this.state.factionPresence && this.state.factionPresence.active) || {},
    ).filter((entry) => entry && (!entry.sectorId || entry.sectorId === sectorId));
    const presenceFactionIds = Array.isArray(sector.presenceFactionIds)
      ? sector.presenceFactionIds
      : activePresence.map((entry) => entry.factionId).filter(Boolean);
    return {
      sectorId,
      factionId: sector.factionId || sector.owner || null,
      stationFactionIds: stations.map((station) => station && station.factionId).filter(Boolean),
      presenceFactionIds,
      tier: finite(sector.tier, 0),
      security: finite(sector.security, 0.35),
      reachRep: factionRep(this.state, 'faction_reach'),
      conflictPressure: conflictPressureForSector(this.state.conflicts, sectorId),
      proximitySources: this._ensureState().proximitySources,
    };
  },

  _voiceFloorBusy() {
    const arbiter = this.registry && typeof this.registry.get === 'function'
      ? this.registry.get('voiceArbiter')
      : null;
    const queue = arbiter && arbiter.queue;
    if (!queue) return false;
    // The Band owns one arbiter entry while its ticker is visible. That entry must not silence its
    // own carrier; every non-Band entry does, including queued story/comms that has not surfaced yet.
    if (queue.active && queue.active.channel !== 'band') return true;
    return Array.isArray(queue.pending) && queue.pending.some((entry) => entry && entry.channel !== 'band');
  },

  _say(copy, sourceId) {
    const voice = this.helpers && this.helpers.voice;
    if (!copy || !copy.text || !voice || typeof voice.say !== 'function') return false;
    const own = this._ensureState();
    return voice.say({
      id: `band:${sourceId || own.channelId}:${copy.id}:${own.sequence}`,
      channel: 'band',
      priority: BAND_PRIORITY,
      kind: 'band',
      ttl: BAND_LINE_TTL_S,
      text: localizeText(copy.text),
    }) !== false;
  },

  _cadenceForSignal(strength) {
    return BAND_LINE_INTERVAL_S + Math.round((1 - clamp01(strength)) * 10);
  },

  // fh2-d-radio-town-lines: the town whose station the player is actually near,
  // read from the live station entities (never a hand-set sector guess), plus the
  // event kind this sequence serves. No live station in range (or no live player
  // position) means no town voice this pick — generic rotation stands.
  _townRadioContext(sequence) {
    const state = this.state;
    const entities = state && state.entities;
    if (!entities || typeof entities.get !== 'function' || typeof entities.values !== 'function') return null;
    const player = state.playerId != null ? entities.get(state.playerId) : null;
    if (!player || !finitePoint(player.pos)) return null;
    // The shared data-module resolver (traffic radio uses the same one,
    // keyed on the speaking freighter instead of the player).
    const resolved = resolveTownRadioTownNearEntities({
      state,
      sectorId: state.world && state.world.currentSectorId,
      pos: player.pos,
      rangeWu: TOWN_RADIO_RANGE_WU,
    });
    if (!resolved) return null;
    const townKind = TOWN_RADIO_EVENT_KINDS[Math.abs(sequence | 0) % TOWN_RADIO_EVENT_KINDS.length];
    return { ...resolved, townKind };
  },

  // Town lines ride the real bark director admission gate (mode tag, ten-minute
  // line memory, speaker gap, telegraph lull) onto the voice arbiter's bark
  // channel, exactly as traffic radio does (src/systems/traffic.js) — never raw.
  // The barkDirector:voice receipt names the town so plays/tests can attribute it.
  _sayTownLine(line, townCtx) {
    const voice = this.helpers && this.helpers.voice;
    if (!line || !line.text || !voice || typeof voice.say !== 'function') return false;
    const own = this._ensureState();
    const town = townCtx && townCtx.town;
    // The rotation kind only varies which town bank slot speaks; on the tuned
    // band it is chatter from the town, never a claimed miner/courier event.
    // The speaker key keeps that rotation slot solely so the director's
    // twenty-second speaker gap does not mute successive chatter slots.
    const kind = line.eventKind || (townCtx && townCtx.townKind) || 'hauler';
    const situation = 'town-chatter';
    const factionId = line.factionId || (town && town.factionId) || null;
    const voiceId = `townRadio:${line.townId}:${kind}:${own.sequence}`;
    const stationEntityId = townCtx && townCtx.entityId != null ? townCtx.entityId : null;
    const director = this.registry?.get?.('barkDirector');
    const admit = (req) => director?._admitBark ? director._admitBark(req, voice) : voice.say(req);
    const accepted = admit({
      channel: 'bark',
      text: line.text,
      kind: 'barkDirector',
      mode: 'both',
      ttl: 4,
      id: voiceId,
      factionId,
      register: 'chatter',
      situation,
      speakerId: `town:${line.townId}:${kind}`,
      importance: 0.35,
      valid: () => {
        if (stationEntityId == null) return true;
        const cur = this.state && this.state.entities && typeof this.state.entities.get === 'function'
          ? this.state.entities.get(stationEntityId) : null;
        return !!cur && cur.alive !== false;
      },
    });
    if (!accepted) return false;
    if (this.bus && typeof this.bus.emit === 'function') {
      this.bus.emit('barkDirector:voice', {
        entityId: stationEntityId != null ? stationEntityId : `town:${line.townId}:${kind}`,
        situation,
        reason: 'town-radio',
        text: line.text,
        factionId,
        register: 'chatter',
        voiceId,
        townId: line.townId,
        townKind: kind,
        t: Number(this.state && this.state.simTime) || 0,
      });
    }
    return true;
  },

  // The line-id list stays at 256 entries and evicts; the deed key receipt is what the
  // pending-report gate actually reads, so a long session cannot evict the id and
  // re-air a report that already settled.
  _noteHeard(own, line) {
    if (!line || !line.id) return;
    if (!own.heardLineIds.includes(line.id)) own.heardLineIds.push(line.id);
    if (own.heardLineIds.length > 256) own.heardLineIds.splice(0, own.heardLineIds.length - 256);
    const key = line.eventKey;
    if (key && !own.heardEventKeys.includes(key)) {
      own.heardEventKeys.push(key);
      if (own.heardEventKeys.length > 128) own.heardEventKeys.splice(0, own.heardEventKeys.length - 128);
    }
  },

  _beginBearingRequest(now) {
    const own = this._ensureState();
    const requestId = `band-bearing-${hash32(this._programSeed(), 'band-bearing', own.sequence).toString(36)}`;
    own.pendingBearingRequest = {
      requestId,
      channelId: 'numbers_station',
      requestedAtS: Math.max(0, finite(now, 0)),
      sequence: own.sequence,
      contractVersion: 1,
    };
    this._bearingRequestEmitted = false;
    this._emitOutstandingBearingRequest();
  },

  _emitOutstandingBearingRequest() {
    const own = this._ensureState();
    if (!own.pendingBearingRequest || own.numbersReceipt || this._bearingRequestEmitted) return false;
    this._bearingRequestEmitted = true;
    this.bus.emit('band:bearingRequest', clonePlain(own.pendingBearingRequest));
    return true;
  },

  _acceptBearingResolution(payload) {
    const own = this._ensureState();
    const pending = own.pendingBearingRequest;
    if (own.numbersReceipt || !pending || !payload || payload.requestId !== pending.requestId) return false;
    if (payload.canonical !== true) return false;
    const wreckId = nonEmpty(payload.wreckId);
    const sourceRef = nonEmpty(payload.sourceRef);
    const bearingLabel = nonEmpty(payload.bearingLabel);
    if (!wreckId || !sourceRef || !bearingLabel) return false;
    const receipt = {
      requestId: pending.requestId,
      wreckId,
      sourceRef,
      bearingLabel,
      sectorId: nonEmpty(payload.sectorId),
      resolvedAtS: Math.max(0, finite(this.state.simTime, pending.requestedAtS)),
      canonical: true,
    };
    own.numbersReceipt = receipt;
    own.pendingBearingAnnouncement = receipt;
    own.pendingBearingRequest = null;
    own.nextLineAtS = Math.min(own.nextLineAtS, Math.max(0, finite(this.state.simTime, 0)));
    this._bearingRequestEmitted = false;
    this.bus.emit('band:bearingReceipt', clonePlain(receipt));
    return true;
  },

  _rejectBearingResolution(payload) {
    const own = this._ensureState();
    if (!own.pendingBearingRequest || !payload || payload.requestId !== own.pendingBearingRequest.requestId) return false;
    own.pendingBearingRequest = null;
    this._bearingRequestEmitted = false;
    return true;
  },

  _speakBearingAnnouncement(receipt) {
    const voice = this.helpers && this.helpers.voice;
    if (!receipt || !BAND_BEARING_TEMPLATE || !voice || typeof voice.say !== 'function') return false;
    return voice.say({
      id: `band:numbers-bearing:${receipt.requestId}`,
      channel: 'band',
      priority: BAND_PRIORITY,
      kind: 'band',
      ttl: BAND_LINE_TTL_S,
      text: localizeText(BAND_BEARING_TEMPLATE.text, { bearing: receipt.bearingLabel }),
    }) !== false;
  },

  // --- fh2-u-ghost-eavesdrop: cold-beside-pack overhear + one spoof per pack ------------------
  // Band radio owns the saved rows; adventure senses read the spoofed order and steer the pack
  // (no second command system). Overhearing never starts combat: it only listens.

  _ghostToast(text, kind = 'info') {
    if (this.bus && typeof this.bus.emit === 'function') {
      this.bus.emit('toast', { text, kind, ttl: 3.2 });
    }
  },

  _ghostEntities() {
    const state = this.state;
    const order = state && state.entities && typeof state.entities.values === 'function' ? 'map' : 'list';
    return queryLane(state, 'shipLike', _ghostEntitiesScratch, order);
  },

  _clearGhostListening() {
    this._ghostDwell = {};
    this._ghostHint = null;
    this._ghostHintToasted = {};
  },

  _ghostPackId(entity) { return packIdForEntity(entity); },

  _ghostPackMembers(packId) {
    return this._ghostEntities().filter((e) => e && e.alive !== false
      && (e.type === 'ship' || e.type === 'drone') && this._ghostPackId(e) === packId);
  },

  _ghostCentroid(members, useHome) {
    let x = 0; let z = 0; let n = 0;
    for (const m of members || []) {
      const home = useHome && m.data && m.data.ai && m.data.ai.homePos;
      const px = home && Number.isFinite(home.x) ? home.x : (m.pos ? m.pos.x : NaN);
      const pz = home && Number.isFinite(home.z) ? home.z : (m.pos ? m.pos.z : NaN);
      if (!Number.isFinite(px) || !Number.isFinite(pz)) continue;
      x += px; z += pz; n += 1;
    }
    return n ? { x: x / n, z: z / n } : null;
  },

  _ghostPlayerEntity() {
    const state = this.state;
    return state && state.entities && typeof state.entities.get === 'function'
      ? state.entities.get(state.playerId) : null;
  },

  // CX-fh2-u-ghost-eavesdrop-F (defect 6): only packs hostile to the player or neutral-unaligned
  // can be eavesdropped or spoofed. Allied flight hulls (same team as the player), lawful
  // patrols, and protected/scripted actors (bosses, mission/story hulls — the senses-active
  // gate already excludes them) are refused. Neutral team-2 traffic stays eligible.
  _ghostEligible(entity) {
    const state = this.state;
    if (!entity || !isAdventureSensesActive(state, entity)) return false;
    const ai = entity.data && entity.data.ai;
    if (ai && ai.lawful) return false;
    const player = this._ghostPlayerEntity();
    if (player && entity.team != null && player.team != null && entity.team === player.team) return false;
    return true;
  },

  // CX-fh2-u-ghost-eavesdrop-F (defect 1): the pack's REAL current goal — the destination the
  // live steering resolves for its lead hull. Reads, in order: the senses steering override the
  // tactical shaper applies (return-to-post / investigate), then the maneuver intent's
  // flightPoint the steering motor flies. No travel goal means the pack is only holding its
  // post: the overheard line says so honestly instead of inventing a destination.
  _ghostRealGoal(members) {
    const sorted = [...(members || [])].filter((m) => m && m.pos && Number.isFinite(m.pos.x) && Number.isFinite(m.pos.z))
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const lead = sorted[0] || null;
    if (lead) {
      const player = this._ghostPlayerEntity();
      const override = adventureSenseSteeringOverride(this.state, lead, player);
      if (override && override.mode === 'return_to_post' && Number.isFinite(override.goalX) && Number.isFinite(override.goalZ)) {
        return { x: override.goalX, z: override.goalZ, holding: false, goalKind: 'returning' };
      }
      if (override && override.mode === 'investigate' && Number.isFinite(override.goalX) && Number.isFinite(override.goalZ)) {
        return { x: override.goalX, z: override.goalZ, holding: false, goalKind: 'contact' };
      }
      const intent = lead.data && lead.data.intent;
      const fp = intent && intent.flightPoint;
      if (fp && Number.isFinite(fp.x) && Number.isFinite(fp.z)) {
        return { x: fp.x, z: fp.z, holding: false, goalKind: 'travel' };
      }
    }
    const centroid = this._ghostCentroid(sorted, false);
    return centroid ? { x: centroid.x, z: centroid.z, holding: true, goalKind: 'holding' } : null;
  },

  _ghostLabelFor(x, z) {
    const pois = this.state && this.state.world && this.state.world.activeSector
      && Array.isArray(this.state.world.activeSector.pois) ? this.state.world.activeSector.pois : [];
    let best = null; let bestD2 = Infinity;
    for (const row of pois) {
      if (!row || !finitePoint(row.pos)) continue;
      const d2 = (row.pos.x - x) ** 2 + (row.pos.z - z) ** 2;
      if (d2 < bestD2) { bestD2 = d2; best = row; }
    }
    const name = best && (nonEmpty(best.name) || nonEmpty(best.label));
    return name || 'the far lane';
  },

  _ghostHazards(centroid) {
    const state = this.state;
    const sectorId = state && state.world ? state.world.currentSectorId : null;
    const rows = [];
    const front = rockStreamFrontRow();
    if (front && front.sectorId === sectorId && front.localCenter && finitePoint(front.localCenter)) {
      rows.push({
        id: `hazard:${front.id}`, kind: 'rock_stream',
        x: front.localCenter.x, z: front.localCenter.z,
        label: 'Vesta rock stream lane',
      });
    }
    const pois = state && state.world && state.world.activeSector
      && Array.isArray(state.world.activeSector.pois) ? state.world.activeSector.pois : [];
    for (const row of pois) {
      if (!row || !finitePoint(row.pos)) continue;
      const tag = `${row.poiId || ''} ${row.role || ''} ${row.name || ''} ${row.label || ''}`;
      if (!/crusher|furnace|sinkhole/i.test(tag)) continue;
      rows.push({
        id: `hazard:poi:${row.poiId || row.name || 'site'}`, kind: 'hazard_site',
        x: row.pos.x, z: row.pos.z,
        label: nonEmpty(row.name) || nonEmpty(row.label) || 'crusher site',
      });
    }
    rows.sort((a, b) => {
      const da = (a.x - centroid.x) ** 2 + (a.z - centroid.z) ** 2;
      const db = (b.x - centroid.x) ** 2 + (b.z - centroid.z) ** 2;
      return da - db || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
    });
    return rows;
  },

  _ghostLatestPackId(ghost) {
    // Prefer a pack still spoofable (not spent, no order in flight); fall back to any
    // overheard pack so a spent pack still answers the tuner with its refusal line.
    let best = null; let bestAtS = -Infinity;
    let fallback = null; let fallbackAtS = -Infinity;
    for (const row of Object.values(ghost.overheard)) {
      if (row.atS >= fallbackAtS) { fallbackAtS = row.atS; fallback = row.packId; }
      if (ghost.spent && ghost.spent[row.packId]) continue;
      if (ghost.spoofed && ghost.spoofed[row.packId]) continue;
      if (row.atS >= bestAtS) { bestAtS = row.atS; best = row.packId; }
    }
    return best || fallback;
  },

  _ghostInSurvivalRun() {
    const state = this.state;
    return !!(state && state.run && state.run.kind === 'survival' && state.run.phase !== 'inactive');
  },

  _updateGhostEavesdrop(now) {
    const state = this.state;
    if (!state) return;
    const inRun = state.run && state.run.kind === 'survival' && state.run.phase !== 'inactive';
    if (inRun || state.mode !== 'flight' || (state.ui && state.ui.docked)) {
      this._clearGhostListening();
      return;
    }
    if (!isScanDue(now, this._nextGhostScanAtS, GHOST_SCAN_INTERVAL_S)) return;
    this._nextGhostScanAtS = now + GHOST_SCAN_INTERVAL_S;
    const own = this._ensureState();
    const ghost = own.ghost;
    if (!ghost.spent) ghost.spent = {};
    const sectorId = state.world && state.world.currentSectorId ? state.world.currentSectorId : null;
    let prunedStatus = false;
    // Prune stale rows: wrong sector, pack gone, or spoofed order flown. Arrival ends the
    // ORDER (row deleted, chart mark cleared via the spent flag) but never the spent ledger:
    // one spoof per pack, held in ghost.spent across arrival and save/load.
    for (const packId of Object.keys(ghost.spoofed)) {
      const row = ghost.spoofed[packId];
      const members = this._ghostPackMembers(packId);
      const centroid = members.length ? this._ghostCentroid(members, false) : null;
      const arrived = centroid && Math.hypot(centroid.x - row.x, centroid.z - row.z) <= GHOST_ARRIVE_WU;
      if (!members.length || (row.sectorId && sectorId && row.sectorId !== sectorId)) {
        delete ghost.spoofed[packId];
        prunedStatus = true;
      } else if (arrived) {
        delete ghost.spoofed[packId];
        if (!ghost.spent[packId]) ghost.spent[packId] = { atS: row.atS || 0, sectorId: row.sectorId || sectorId };
        if (this.bus) this.bus.emit('band:ghostArrived', { packId, x: row.x, z: row.z, label: row.label });
        prunedStatus = true;
      }
    }
    for (const packId of Object.keys(ghost.overheard)) {
      const row = ghost.overheard[packId];
      if (!this._ghostPackMembers(packId).length || (row.sectorId && sectorId && row.sectorId !== sectorId)) {
        delete ghost.overheard[packId];
        delete ghost.targets[packId];
        prunedStatus = true;
      }
    }
    if (prunedStatus) this._emitStatus();
    // CX-fh2-u-ghost-eavesdrop-F (defect 4): while the cloak is up and an eligible pack is
    // within earshot, publish a readable hint (tuner line + dwell meter) and toast it once.
    this._ghostHint = null;
    const cloakUp = !!(state.massline2 && state.massline2.cloak && state.massline2.cloak.active === true);
    if (cloakUp) {
      const player = this._ghostPlayerEntity();
      if (player && player.pos && Number.isFinite(player.pos.x) && Number.isFinite(player.pos.z)) {
        const near = new Set();
        for (const entity of this._ghostEntities()) {
          if (!entity || entity.alive === false || entity.id === state.playerId) continue;
          if (entity.type !== 'ship' && entity.type !== 'drone') continue;
          if (!entity.pos || !Number.isFinite(entity.pos.x) || !Number.isFinite(entity.pos.z)) continue;
          const dx = entity.pos.x - player.pos.x; const dz = entity.pos.z - player.pos.z;
          if (dx * dx + dz * dz > GHOST_LISTEN_RANGE_WU * GHOST_LISTEN_RANGE_WU) continue;
          const packId = this._ghostPackId(entity);
          if (!packId || ghost.overheard[packId] || ghost.spent[packId]) continue;
          if (!this._ghostEligible(entity)) continue;
          near.add(packId);
        }
        const toasted = this._ghostHintToasted || (this._ghostHintToasted = {});
        for (const packId of Object.keys(toasted)) if (!near.has(packId)) delete toasted[packId];
        if (near.size) {
          const packId = [...near].sort()[0];
          const cold = isPlayerColdDark(state);
          const slot = this._ghostDwell && this._ghostDwell[packId];
          const dwellFrac = cold && slot ? clamp01((now - slot.sinceS) / GHOST_DWELL_S) : 0;
          const text = cold
            ? 'Coast dark beside the pack to listen: no thrust, no boost.'
            : 'Cloak is up — coast dark beside the pack to listen: no thrust, no boost.';
          this._ghostHint = { packId, text, dwellFrac, cold };
          if (!toasted[packId]) {
            toasted[packId] = true;
            this._ghostToast(text);
          }
          this._emitStatus();
        }
      }
    }
    if (!isPlayerColdDark(state)) {
      this._ghostDwell = {};
      return;
    }
    const packs = new Map();
    for (const entity of coldBesideEntities(state)) {
      if (!this._ghostEligible(entity)) continue;
      const packId = this._ghostPackId(entity);
      if (!packId) continue;
      if (!packs.has(packId)) packs.set(packId, []);
      packs.get(packId).push(entity);
    }
    const dwell = this._ghostDwell || (this._ghostDwell = {});
    for (const packId of Object.keys(dwell)) {
      if (!packs.has(packId)) delete dwell[packId];
    }
    for (const [packId, members] of packs) {
      if (members.length < 2) continue;
      if (ghost.overheard[packId] || ghost.spoofed[packId] || ghost.spent[packId]) continue;
      const slot = dwell[packId] || (dwell[packId] = { sinceS: now });
      if (now - slot.sinceS < GHOST_DWELL_S) continue;
      const allMembers = this._ghostPackMembers(packId).filter((m) => this._ghostEligible(m));
      if (allMembers.length < 2) continue;
      const dest = this._ghostRealGoal(allMembers);
      if (!dest) continue;
      const label = this._ghostLabelFor(dest.x, dest.z);
      const holding = dest.holding === true;
      ghost.overheard[packId] = {
        packId, x: dest.x, z: dest.z, label,
        memberIds: allMembers.map((m) => m.id),
        atS: now, sectorId, holding, goalKind: dest.goalKind || (holding ? 'holding' : 'travel'),
      };
      delete dwell[packId];
      const heardLine = holding
        ? `holding position near ${label}`
        : dest.goalKind === 'contact' ? `closing on a contact near ${label}` : `heading for ${label}`;
      this._ghostToast(`Overheard pack order: ${heardLine}. Spoof ready in the radio tuner.`);
      this._say({ id: `ghost_${packId}`, text: `Overheard order: pack ${heardLine}.` }, 'ghost_eavesdrop');
      if (this.bus) {
        this.bus.emit('band:ghostOverheard', {
          packId, x: dest.x, z: dest.z, label, holding, goalKind: ghost.overheard[packId].goalKind,
          memberIds: ghost.overheard[packId].memberIds,
        });
      }
      this._emitStatus();
    }
  },

  _ghostRefuse(text, packId, reason) {
    this._ghostToast(text, 'warn');
    if (this.bus) this.bus.emit('band:ghostSpoofRefused', { packId: packId || null, reason, text });
    return false;
  },

  _ghostSpoofSelect(payload = {}) {
    const own = this._ensureState();
    const ghost = own.ghost;
    if (!ghost.spent) ghost.spent = {};
    if (this._ghostInSurvivalRun()) {
      return this._ghostRefuse('No pack orders to spoof in the arena.', payload.packId, 'wrong-run');
    }
    const packId = nonEmpty(payload.packId) || this._ghostLatestPackId(ghost);
    if (!packId || !ghost.overheard[packId]) {
      return this._ghostRefuse('No pack order overheard yet — run cold beside a pack first.', payload.packId, 'no-order');
    }
    if (ghost.spent[packId] || ghost.spoofed[packId]) {
      return this._ghostRefuse('This pack already took your bait.', packId, 'already-spoofed');
    }
    const members = this._ghostPackMembers(packId);
    const centroid = members.length ? this._ghostCentroid(members, false) : null;
    if (!centroid) return this._ghostRefuse('That pack is gone.', packId, 'pack-gone');
    const hazards = this._ghostHazards(centroid);
    if (!hazards.length) {
      return this._ghostRefuse('No hazard marked in this sector to aim at.', packId, 'no-hazard');
    }
    const current = hazards.findIndex((h) => h.id === ghost.targets[packId]);
    const next = hazards[(current + 1) % hazards.length];
    ghost.targets[packId] = next.id;
    this._ghostToast(`Spoof target: ${next.label}. Send the spoof from the tuner to commit.`);
    this._emitStatus();
    return true;
  },

  _ghostSpoof(payload = {}) {
    const state = this.state;
    const own = this._ensureState();
    const ghost = own.ghost;
    if (!ghost.spent) ghost.spent = {};
    const now = Math.max(0, finite(state && state.simTime, 0));
    if (this._ghostInSurvivalRun()) {
      return this._ghostRefuse('No pack orders to spoof in the arena.', payload.packId, 'wrong-run');
    }
    const packId = nonEmpty(payload.packId) || this._ghostLatestPackId(ghost);
    // CX-fh2-u-ghost-eavesdrop-F (defects 3+6): a spent pack refuses forever (arrival and
    // save/load included); a lawful/allied pack refuses even before any overhear exists.
    const namedMembers = packId ? this._ghostPackMembers(packId) : [];
    if (packId && namedMembers.length && !namedMembers.some((m) => this._ghostEligible(m))) {
      return this._ghostRefuse('That pack flies lawful or friendly — your spoof will not take.', packId, 'protected');
    }
    if (!packId || !ghost.overheard[packId]) {
      return this._ghostRefuse('No pack order overheard yet — run cold beside a pack first.', payload.packId, 'no-order');
    }
    if (ghost.spent[packId] || ghost.spoofed[packId]) {
      return this._ghostRefuse('This pack already took your bait.', packId, 'already-spoofed');
    }
    const members = this._ghostPackMembers(packId);
    if (!members.length) return this._ghostRefuse('That pack is gone.', packId, 'pack-gone');
    if (!members.some((m) => this._ghostEligible(m))) {
      return this._ghostRefuse('That pack flies lawful or friendly — your spoof will not take.', packId, 'protected');
    }
    if (!isPlayerColdDark(state)) {
      return this._ghostRefuse('Run cold to spoof — cloak dark and coast first.', packId, 'not-cold');
    }
    const aware = members.some((m) => {
      const sense = adventureSenseFor(state, m);
      return sense && sense.state === SENSE_STATE.ENGAGED;
    });
    if (aware) {
      return this._ghostRefuse('Pack is onto you — spoof refused.', packId, 'aware');
    }
    const centroid = this._ghostCentroid(members, false);
    const hazards = centroid ? this._ghostHazards(centroid) : [];
    if (!hazards.length) {
      return this._ghostRefuse('No hazard marked in this sector to aim at.', packId, 'no-hazard');
    }
    const wanted = nonEmpty(payload.hazardId) || ghost.targets[packId];
    const chosen = hazards.find((h) => h.id === wanted) || hazards[0];
    const sectorId = state && state.world && state.world.currentSectorId ? state.world.currentSectorId : null;
    ghost.spoofed[packId] = {
      packId, x: chosen.x, z: chosen.z, label: chosen.label,
      hazardId: chosen.id, atS: now, sectorId,
    };
    ghost.spent[packId] = { atS: now, sectorId };
    if (this.bus) {
      this.bus.emit('band:ghostSpoofed', {
        packId, hazardId: chosen.id, x: chosen.x, z: chosen.z, label: chosen.label,
      });
    }
    this._ghostToast(`Spoof order accepted — pack rerouted to ${chosen.label}.`);
    this._say({ id: `ghost_spoof_${packId}`, text: `Spoof order sent: pack rerouted to ${chosen.label}.` }, 'ghost_eavesdrop');
    this._emitStatus();
    return true;
  },

  _emitStatus(extra = {}) {
    if (!this.bus || typeof this.bus.emit !== 'function') return;
    const own = this._ensureState();
    const payload = {
      channelId: own.channelId,
      effectiveChannelId: own.effectiveChannelId,
      sourceId: own.effectiveSourceId,
      signalStrength: own.signalStrength,
      bearingReceipt: own.numbersReceipt ? clonePlain(own.numbersReceipt) : null,
      // fh2-u-ghost-eavesdrop chart marks: overheard destinations awaiting a spoof. destX/Z
      // is the pack's effective destination (the spoofed hazard once spoofed); spent marks
      // the order as ended so the chart clears it and the tuner stands down.
      ghostMarks: Object.values(own.ghost.overheard).map((row) => {
        const spoof = own.ghost.spoofed[row.packId];
        return {
          packId: row.packId, x: row.x, z: row.z, label: row.label,
          destX: spoof ? spoof.x : row.x, destZ: spoof ? spoof.z : row.z,
          holding: row.holding === true,
          memberIds: Array.isArray(row.memberIds) ? [...row.memberIds] : [],
          spoofed: !!spoof,
          spent: !!(own.ghost.spent && own.ghost.spent[row.packId]),
        };
      }),
      // CX-fh2-u-ghost-eavesdrop-F (defect 4): live listen hint + dwell progress for the tuner.
      ghostHint: this._ghostHint || null,
      ...extra,
    };
    const signature = JSON.stringify(payload);
    if (signature === this._lastStatusSignature) return;
    this._lastStatusSignature = signature;
    this.bus.emit('band:status', payload);
  },

  _emitBed(payload) {
    if (!this.bus || typeof this.bus.emit !== 'function') return;
    const normalized = {
      active: !!(payload && payload.active),
      silence: !!(payload && payload.silence),
      channelId: payload && payload.channelId || null,
      effectiveChannelId: payload && payload.effectiveChannelId || null,
      sourceId: payload && payload.sourceId || null,
      strength: clamp01(finite(payload && payload.strength, 0)),
      bed: payload && payload.bed || null,
      reason: payload && payload.reason || null,
    };
    const signature = JSON.stringify(normalized);
    if (signature === this._lastBedSignature) return;
    this._lastBedSignature = signature;
    this.bus.emit('band:bed', normalized);
  },
};

function finitePoint(value) { return !!value && Number.isFinite(value.x) && Number.isFinite(value.z); }

function displayName(entity) {
  const name = entity && entity.data && entity.data.name;
  return typeof name === 'string' && name.trim() ? name.trim() : null;
}

function shadowBody(state, poiId, sectorId) {
  if (!state || !state.entities || typeof state.entities.values !== 'function') return null;
  const entity = plantPoiById(state, poiId, _shadowPoiScratch);
  if (!entity) return null;
  const home = entity.homeSectorId || (entity.data && entity.data.homeSectorId)
    || (entity.data && entity.data.sectorId);
  if (home && home !== sectorId) return null;
  return entity;
}

function setProximityValue(target, sourceId, strength) {
  if (strength > 0) target[sourceId] = clamp01(strength);
  else delete target[sourceId];
}

function selectLandmarkLine(bleed, seed, sequence, sectorId, lastLineId) {
  const lines = bleed && bleed.lines || [];
  if (!lines.length) return null;
  let index = hash32(seed || 1, 'band-landmark', bleed.sourceId, sequence | 0, sectorId || '') % lines.length;
  if (lines.length > 1 && lines[index].id === lastLineId) index = (index + 1) % lines.length;
  return lines[index];
}

function factionRep(state, factionId) {
  const factions = state && state.factions;
  const record = factions && factions[factionId];
  return finite(record && record.rep, finite(record, 0));
}

function normalizeBearingRequest(value) {
  if (!value || typeof value !== 'object' || !nonEmpty(value.requestId)) return null;
  return {
    requestId: nonEmpty(value.requestId),
    channelId: 'numbers_station',
    requestedAtS: Math.max(0, finite(value.requestedAtS, 0)),
    sequence: nonNegativeInt(value.sequence),
    contractVersion: 1,
  };
}

function normalizeBearingReceipt(value) {
  if (!value || typeof value !== 'object') return null;
  const requestId = nonEmpty(value.requestId);
  const wreckId = nonEmpty(value.wreckId);
  const sourceRef = nonEmpty(value.sourceRef);
  const bearingLabel = nonEmpty(value.bearingLabel);
  if (!requestId || !wreckId || !sourceRef || !bearingLabel || value.canonical !== true) return null;
  return {
    requestId, wreckId, sourceRef, bearingLabel,
    sectorId: nonEmpty(value.sectorId),
    resolvedAtS: Math.max(0, finite(value.resolvedAtS, 0)),
    canonical: true,
  };
}

function clonePlain(value) { return JSON.parse(JSON.stringify(value)); }
function nonNegativeInt(value) { return Math.max(0, Number.isInteger(value) ? value : 0); }
function finite(value, fallback) { return Number.isFinite(value) ? value : fallback; }
function clamp01(value) { return value < 0 ? 0 : value > 1 ? 1 : value; }
function stringOrNull(value) { return typeof value === 'string' && value ? value : null; }
function nonEmpty(value) { return typeof value === 'string' && value.trim() ? value.trim() : null; }

function copyTruthyMap(value) {
  const result = {};
  for (const [key, active] of Object.entries(value && typeof value === 'object' ? value : {})) {
    if (active) result[key] = true;
  }
  return result;
}

function copyFiniteMap(value) {
  const result = {};
  for (const [key, amount] of Object.entries(value && typeof value === 'object' ? value : {})) {
    if (Number.isFinite(amount) && amount > 0) result[key] = clamp01(amount);
  }
  return result;
}

function copyStringMap(value) {
  const result = {};
  for (const [key, text] of Object.entries(value && typeof value === 'object' ? value : {})) {
    if (typeof text === 'string' && text) result[key] = text;
  }
  return result;
}

function uniqueStrings(value, cap) {
  return [...new Set((Array.isArray(value) ? value : []).filter((entry) => typeof entry === 'string' && entry))]
    .slice(-cap);
}

export default bandRadio;
