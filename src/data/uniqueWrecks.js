// R2 unique-wreck registry — the authored "rumor -> bearing -> scan -> salvage" contract.
//
// Determinism contract: every placement is derived only from
//   (programSeed, wreckId, sectorId)
// through hash32 + a private mulberry32 stream. Placement never consumes state.rng, wall-clock
// time, or iteration order. `programSeed` is derived from the save's immutable meta seed. Seeded
// complications declare their own salt and run on sim time, never wall-clock time.
//
// T4c integration seam: wreckClasses.js / aftermathWrecks.js remain owner-controlled. The pure
// `promoteToAuthored(lossLike)` adapter returns the provenance/class fields a live wreck preserves.

import { hash32, mulberry32 } from '../core/rng.js';
import { sectorLocalToGlobalForSector } from './sectorCoordinates.js';
import { wreckClassById } from './wreckClasses.js';
import { ASHFALL_BURN_SURGE_PERIOD_S, ASHFALL_BURN_VENT_WINDOW_S } from './environmentalMachinery.js';
import { CATALYST_MODULES } from '../features/kineticCatalysts/catalog.js';

export const UNIQUE_WRECK_STATE_SCHEMA_VERSION = 3;
export const UNIQUE_WRECK_RECEIPT_LIMIT = 24;
export const UNIQUE_WRECK_SCAN_RADIUS = 1200;

const PROGRAM_SEED_LABEL = 'spaceface:galaxy-keeps-receipts:v1';
const REQUIRED_RUMOR_CHANNELS = Object.freeze([
  'bar', 'news', 'comms_intercept', 'bark', 'mission', 'campaign', 'loss_investigation',
]);

function deepFreeze(value) {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
  for (const child of Object.values(value)) deepFreeze(child);
  return Object.freeze(value);
}

function salvageDecision({
  headline,
  prompt,
  claimLabel,
  claimConsequence,
  claimTitle,
  claimDetail,
  claimStamp,
  handoverLabel,
  handoverConsequence,
  handoverTitle,
  handoverDetail,
  handoverStamp,
  handoverCredits = 0,
  claimRepDelta = 0,
  handoverRepDelta = 0,
}) {
  return {
    headline,
    prompt,
    choices: [
      {
        id: 'claim_hardware',
        label: claimLabel,
        consequence: claimConsequence,
        outcome: 'claimed',
        uniqueDrop: true,
        bonusCargo: true,
        credits: 0,
        repDelta: claimRepDelta,
        receiptTitle: claimTitle,
        receiptDetail: claimDetail,
        // Stamped onto the persisted site husk's scan identity after this choice wins.
        siteStamp: claimStamp || 'CLAIMED UNDER YOUR NAME',
      },
      {
        id: 'authority_handover',
        label: handoverLabel,
        consequence: handoverConsequence,
        outcome: 'handed_over',
        uniqueDrop: false,
        bonusCargo: false,
        credits: handoverCredits,
        repDelta: handoverRepDelta,
        receiptTitle: handoverTitle,
        receiptDetail: handoverDetail,
        siteStamp: handoverStamp || 'FILED WITH THE AUTHORITY',
      },
    ],
  };
}

function wreck(spec) {
  return {
    scanRequirement: null,
    scanGate: null,
    salvageLaw: null,
    complications: [],
    seededTimers: [],
    encounterRefs: [],
    salvagePool: { cmdty_scrap_metal: 1 },
    bonusCargo: [],
    // Optional like every other list field: a wreck entry with no unique-drop table must not
    // crash the module-load drop index. validateUniqueWreckRegistry still flags the absence.
    uniqueDrops: [],
    reactor: null,
    ...spec,
  };
}

const CONCORD_RESTRICTED_SALVAGE = {
  restricted: true,
  jurisdictionFactionId: 'faction_scn',
  consequence: 'classified_salvage_fine',
  currentFenceFactionId: 'faction_quiet',
  futureFenceFactionId: 'faction_pitborn',
};

const RAW_UNIQUE_WRECKS = [
  wreck({
    id: 'wreck_isc_vigilant', programSlot: 'D1', name: 'ISC Vigilant', victimLabel: 'ISC Vigilant',
    wreckClass: 'military', sectorId: 'sector_veil_nebula', factionId: 'faction_scn',
    scanLabel: 'ISC VIGILANT · RESTRICTED SURVEY WRECK',
    scanRequirement: 'mod_survey_suite',
    scanGate: { kind: 'module', moduleId: 'mod_survey_suite', purpose: 'bearing_fix' },
    uniqueDropId: 'unique_veil_cutter',
    uniqueDrops: [{ id: 'unique_veil_cutter', kind: 'weapon', baseId: 'wpn_beam_laser_m' }],
    bearingSourceRef: 'loss.vigilant',
    rumorSources: [
      { id: 'losses_in_the_veil', sourceRef: 'news.losses_in_the_veil', channelId: 'news' },
      { id: 'vigilant_case_file', sourceRef: 'loss.vigilant', channelId: 'loss_investigation' },
    ],
    provenance: { lossId: 'loss_vigilant', incidentId: 'incident_veil_final_survey', sourceRef: 'loss.vigilant', recordType: 'survey_loss' },
    hazardContext: { label: 'Veil nebula core', anchorType: 'zone', anchorId: 'zone_veil_fog', zoneId: 'zone_veil_fog', hazardTypes: ['nebula'], placementRule: 'inside_hazard_core', approachGate: 'survey_scan_only' },
    salvageLaw: CONCORD_RESTRICTED_SALVAGE,
    bonusCargo: [{ commodityId: 'cmdty_salvage_electronics', qty: 2 }],
    placement: { anchorLocal: { x: -280, z: 640 }, minRadius: 90, maxRadius: 360, bearingRadiusMin: 420, bearingRadiusMax: 680 },
    decision: salvageDecision({
      headline: 'VIGILANT RESTRICTED RECOVERY',
      prompt: 'Choose whether to claim the prototype or file it as Concord evidence.',
      claimLabel: 'CLAIM VEIL-CUTTER',
      claimConsequence: 'Keep the unique beam weapon and classified salvage; SCN records an unlawful military claim.',
      claimTitle: 'VEIL-CUTTER CLAIMED',
      claimDetail: 'The Vigilant prototype and classified electronics entered your manifest.',
      claimStamp: 'CLAIMED BY INDEPENDENT REGISTRY',
      handoverLabel: 'FILE CONCORD EVIDENCE',
      handoverConsequence: 'Surrender the prototype and black box for a lawful recovery award.',
      handoverTitle: 'VIGILANT EVIDENCE FILED',
      handoverDetail: 'Concord accepted the Vigilant black box and sealed prototype custody.',
      handoverStamp: 'FILED AS CONCORD EVIDENCE',
      handoverCredits: 6800, claimRepDelta: -14, handoverRepDelta: 18,
    }),
    followup: { id: 'vigilant_recovered', text: 'VIGILANT RECOVERY ENTERS CONCORD EVIDENCE; SALVAGE FINES REMAIN PAYABLE.' },
  }),
  wreck({
    id: 'wreck_dmc_ironsong', programSlot: 'D2', name: 'DMC Ironsong', victimLabel: 'DMC Ironsong',
    wreckClass: 'military', sectorId: 'sector_nyx_march', factionId: 'faction_dmc',
    scanLabel: 'DMC IRONSONG · RESTRICTED CUT-LANE WRECK',
    uniqueDropId: 'unique_ironsong_ac',
    uniqueDrops: [{ id: 'unique_ironsong_ac', kind: 'weapon', baseId: 'wpn_autocannon_m' }],
    bearingSourceRef: 'comms.ironsing_gun',
    rumorSources: [{ id: 'ironsing_gun_intercept', sourceRef: 'comms.ironsing_gun', channelId: 'comms_intercept' }],
    provenance: { lossId: 'loss_dmc_ironsong', incidentId: 'incident_nyx_cutlane_ironsong', sourceRef: 'comms.ironsing_gun', recordType: 'cutlane_ambush' },
    hazardContext: { label: 'Hyperion Cut Lane ambush zone', anchorType: 'zone', anchorId: 'zone_nyx_cutlane', zoneId: 'zone_nyx_cutlane', hazardTypes: ['ambush_lane'], placementRule: 'inside_zone', approachGate: null },
    salvageLaw: CONCORD_RESTRICTED_SALVAGE,
    complications: [{ id: 'ironsong_cutlane_ambush', kind: 'ambient_zone', trigger: 'approach', zoneId: 'zone_nyx_cutlane' }],
    salvagePool: { cmdty_scrap_metal: 2 },
    bonusCargo: [{ commodityId: 'cmdty_salvage_electronics', qty: 2 }],
    placement: { anchorLocal: { x: 1120, z: 760 }, minRadius: 80, maxRadius: 340, bearingRadiusMin: 360, bearingRadiusMax: 620 },
    decision: salvageDecision({
      headline: 'IRONSONG RESTRICTED RECOVERY', prompt: 'Choose who keeps the gun and the recording.',
      claimLabel: 'CLAIM IRONSONG AC', claimConsequence: 'Keep the etched gun; Concord can still fine the military salvage.',
      claimTitle: 'IRONSONG AC CLAIMED', claimDetail: 'The gun and captain recording entered your manifest.',
      claimStamp: 'CLAIMED BY INDEPENDENT REGISTRY',
      handoverLabel: 'SELL THROUGH QUIET', handoverConsequence: 'Let the Quiet launder the restricted recovery for a smaller clean payment.',
      handoverTitle: 'IRONSONG FENCED', handoverDetail: 'Quiet custody erased your name from the first transfer.',
      handoverStamp: 'FENCED THROUGH QUIET',
      handoverCredits: 5600, claimRepDelta: -10, handoverRepDelta: 6,
    }),
    followup: { id: 'ironsong_recovered', text: 'IRONSONG GUN CHANGES HANDS; CAPTAIN RECORDING REMAINS UNCLAIMED.' },
  }),
  wreck({
    id: 'wreck_isc_lighthouse', programSlot: 'D3', name: 'ISC Lighthouse', victimLabel: 'ISC Lighthouse',
    wreckClass: 'military', sectorId: 'sector_ashfall_reach', factionId: 'faction_scn',
    scanLabel: 'ISC LIGHTHOUSE · PROTOTYPE SIEGE-BEAM WRECK',
    uniqueDropId: 'unique_lighthouse_heavy_beam',
    uniqueDrops: [{ id: 'unique_lighthouse_heavy_beam', kind: 'weapon', baseId: 'wpn_heavy_beam_l' }],
    bearingSourceRef: 'campaign.lighthouse_reveal',
    rumorSources: [{ id: 'lighthouse_campaign_reveal', sourceRef: 'campaign.lighthouse_reveal', channelId: 'campaign' }],
    provenance: { lossId: 'loss_isc_lighthouse', incidentId: 'incident_lighthouse_return_fire', sourceRef: 'campaign.lighthouse_reveal', recordType: 'prototype_weapon_loss' },
    // periodS/openWindowS are the Ashfall burn's vent/roar beat (environmentalMachinery.js
    // ASHFALL_BURN_*): the survey gate's open window IS the burn's vent, phase-locked to the
    // same deterministic clock heart, so the read window is a physical fact of the storm.
    hazardContext: { label: 'Ashfall moving radiation field', anchorType: 'hazard', anchorId: null, zoneId: null, hazardTypes: ['radiation'], hazardSelector: { type: 'radiation', moving: true }, placementRule: 'inside_moving_hazard', approachGate: 'moving_radiation_window', moving: true, periodS: ASHFALL_BURN_SURGE_PERIOD_S, openWindowS: ASHFALL_BURN_VENT_WINDOW_S },
    timingGate: { id: 'lighthouse_radiation_window', kind: 'hazard_window', hazardType: 'radiation', requiresMoving: true, clock: 'sim_time' },
    salvageLaw: CONCORD_RESTRICTED_SALVAGE,
    complications: [{ id: 'lighthouse_radiation_timing', kind: 'hazard_window', trigger: 'approach', hazardType: 'radiation' }],
    salvagePool: { cmdty_scrap_metal: 2 },
    bonusCargo: [{ commodityId: 'cmdty_salvage_electronics', qty: 3 }],
    placement: { anchorLocal: { x: 0, z: 0 }, minRadius: 520, maxRadius: 1420, bearingRadiusMin: 300, bearingRadiusMax: 500 },
    decision: salvageDecision({
      headline: 'LIGHTHOUSE PROTOTYPE RECOVERY', prompt: 'Choose whether the siege-beam leaves Ashfall with you.',
      claimLabel: 'CLAIM HEAVY BEAM', claimConsequence: 'Keep the endgame prototype and inherit its restricted-custody trail.',
      claimTitle: 'LIGHTHOUSE BEAM CLAIMED', claimDetail: 'The siege-beam cleared the moving burn under your registry.',
      claimStamp: 'CLAIMED OUT OF ASHFALL',
      handoverLabel: 'SEAL WITH CONCORD', handoverConsequence: 'Return the prototype to sealed custody for the largest lawful recovery award.',
      handoverTitle: 'LIGHTHOUSE SEALED', handoverDetail: 'Concord accepted the beam without answering what returned fire.',
      handoverStamp: 'SEALED WITH CONCORD',
      handoverCredits: 18000, claimRepDelta: -18, handoverRepDelta: 24,
    }),
    followup: { id: 'lighthouse_recovered', text: 'LIGHTHOUSE PROTOTYPE REMOVED FROM ASHFALL; RETURN-FIRE SOURCE STILL SEALED.' },
  }),
  wreck({
    id: 'wreck_lanebreaker_pale_coil', programSlot: 'D4', name: 'Lanebreaker Pale-Coil', victimLabel: 'Lanebreaker Pale-Coil',
    wreckClass: 'ancient', sectorId: 'sector_phoebe_echo', factionId: 'faction_vael',
    scanLabel: 'LANEBREAKER PALE-COIL · SEALED VAEL PROTOTYPE',
    scanRequirement: 'mod_survey_suite', scanGate: { kind: 'module', moduleId: 'mod_survey_suite', purpose: 'bearing_fix' },
    uniqueDropId: 'unique_pale_coil_warp_drive',
    uniqueDrops: [{ id: 'unique_pale_coil_warp_drive', kind: 'module', baseId: 'mod_engine_warp_l' }],
    bearingSourceRef: 'mission.the_lost_coils',
    rumorSources: [{ id: 'the_lost_coils', sourceRef: 'mission.the_lost_coils', channelId: 'mission' }],
    provenance: { lossId: 'loss_lanebreaker_pale_coil', incidentId: 'incident_pale_coil_impossible_blink', sourceRef: 'mission.the_lost_coils', recordType: 'sealed_relic' },
    hazardContext: { label: 'Silent Vault', anchorType: 'poi', anchorId: 'poi_phoebe_vault', zoneId: 'zone_phoebe_shrine', hazardTypes: ['radiation', 'nebula'], placementRule: 'near_hidden_poi', approachGate: 'survey_scan_only' },
    placement: { anchorLocal: { x: -1480, z: 520 }, minRadius: 80, maxRadius: 240, bearingRadiusMin: 260, bearingRadiusMax: 460 },
    decision: salvageDecision({
      headline: 'PALE-COIL VAULT CLAIM', prompt: 'Choose whether the impossible coil flies or remains evidence.',
      claimLabel: 'CLAIM PALE-COIL', claimConsequence: 'Keep the blink-capable drive and end the Vael argument by using it.',
      claimTitle: 'PALE-COIL CLAIMED', claimDetail: 'The sealed coil entered your engine inventory.',
      claimStamp: 'CLAIMED FROM THE VAULT',
      handoverLabel: 'LEAVE VAEL FINDING', handoverConsequence: 'Return the coil to the shrine and receive a Vael research award.',
      handoverTitle: 'PALE-COIL PRESERVED', handoverDetail: 'The relic-or-weapon finding remains open.',
      handoverStamp: 'RETURNED TO VAEL CUSTODY',
      handoverCredits: 9200, handoverRepDelta: 14,
    }),
    followup: { id: 'pale_coil_recovered', text: 'PALE-COIL VAULT OPENED; RELIC-OR-WEAPON FINDING REMAINS UNRESOLVED.' },
  }),
  wreck({
    id: 'wreck_choir_bell_aegis', programSlot: 'D5', name: 'Choir-Bell Aegis', victimLabel: 'Choir-Bell Aegis',
    wreckClass: 'ancient', sectorId: 'sector_triton_wake', factionId: 'faction_choir',
    scanLabel: 'CHOIR-BELL AEGIS · RESONANT FORTRESS SHRINE',
    uniqueDropId: 'unique_choir_bell_aegis',
    uniqueDrops: [{ id: 'unique_choir_bell_aegis', kind: 'module', baseId: 'mod_shield_aegis_l' }],
    bearingSourceRef: 'bark.singing_bell',
    rumorSources: [{ id: 'singing_bell_taunt', sourceRef: 'bark.singing_bell', channelId: 'bark' }],
    provenance: { lossId: 'loss_choir_bell_aegis', incidentId: 'incident_triton_silenced_bell', sourceRef: 'bark.singing_bell', recordType: 'fortress_loss' },
    hazardContext: { label: 'Wake Marker resonance field', anchorType: 'poi', anchorId: 'poi_triton_beacon', zoneId: 'zone_triton_glow', hazardTypes: ['nebula', 'radiation'], placementRule: 'hazard_intersection_near_poi', approachGate: 'tractor_resonance_beat' },
    timingGate: { id: 'choir_bell_resonance', kind: 'tractor_beat', periodS: 6, windowS: 1.2, failure: 'shield_discharge', clock: 'sim_time' },
    complications: [{ id: 'choir_bell_discharge', kind: 'timed_salvage', trigger: 'tractor', timingGateId: 'choir_bell_resonance' }],
    placement: { anchorLocal: { x: -600, z: -200 }, minRadius: 80, maxRadius: 260, bearingRadiusMin: 280, bearingRadiusMax: 500 },
    decision: salvageDecision({
      headline: 'CHOIR-BELL SHRINE CLAIM', prompt: 'Choose whether the ringing shield leaves the Wake.',
      claimLabel: 'CLAIM CHOIR-BELL', claimConsequence: 'Keep the reactive Aegis; the Vael mark the shrine as broken.',
      claimTitle: 'CHOIR-BELL CLAIMED', claimDetail: 'The shield answered one final tractor beat.',
      claimStamp: 'TAKEN FROM THE SHRINE',
      handoverLabel: 'PRESERVE THE SHRINE', handoverConsequence: 'Leave the Aegis ringing and receive Vael standing.',
      handoverTitle: 'SHRINE PRESERVED', handoverDetail: 'The Wake continues to ring around an unlooted fortress.',
      handoverStamp: 'SHRINE PRESERVED',
      handoverCredits: 7600, handoverRepDelta: 16,
    }),
    followup: { id: 'choir_bell_recovered', text: 'WAKE SHRINE FALLS SILENT; AEGIS RESONANCE NOW TRAVELS WITH A PILOT.' },
  }),
  wreck({
    id: 'wreck_gravhand_tideline', programSlot: 'D6', name: 'Gravhand Tideline', victimLabel: 'Gravhand Tideline',
    wreckClass: 'ancient', sectorId: 'sector_eunomia_gulf', factionId: 'faction_dmc',
    scanLabel: 'GRAVHAND TIDELINE · TRACTOR COUPLING STILL LIVE',
    uniqueDropId: 'unique_tideline_tractor',
    uniqueDrops: [{ id: 'unique_tideline_tractor', kind: 'module', baseId: 'mod_tractor_beam_m' }],
    bearingSourceRef: 'news.hand_that_fed_the_gulf',
    rumorSources: [{ id: 'hand_that_fed_the_gulf', sourceRef: 'news.hand_that_fed_the_gulf', channelId: 'news' }],
    provenance: { lossId: 'loss_gravhand_tideline', incidentId: 'incident_tideline_held_mass', sourceRef: 'news.hand_that_fed_the_gulf', recordType: 'recovery_tug_loss' },
    hazardContext: { label: 'Gulf Hulk debris chain', anchorType: 'poi', anchorId: 'poi_eunomia_hulk', zoneId: 'zone_eunomia_hulk', hazardTypes: ['debris'], placementRule: 'along_debris_chain', approachGate: null },
    complications: [{ id: 'tideline_held_mass', kind: 'authored_encounter', trigger: 'wreck_fixed', encounterRef: 'unique_wreck_tideline_held_mass', role: 'held_mass_boss' }],
    encounterRefs: ['unique_wreck_tideline_held_mass'],
    placement: { anchorLocal: { x: 1180, z: 720 }, minRadius: 100, maxRadius: 300, bearingRadiusMin: 320, bearingRadiusMax: 560 },
    decision: salvageDecision({
      headline: 'TIDELINE COUPLING CLAIM', prompt: 'Choose whether to cut the tractor or preserve its final hold.',
      claimLabel: 'CLAIM TIDELINE TRACTOR', claimConsequence: 'Take the tractor after confronting what remains on its line.',
      claimTitle: 'TIDELINE TRACTOR CLAIMED', claimDetail: 'The Gulf coupling released into your manifest.',
      claimStamp: 'CUT FREE UNDER YOUR NAME',
      handoverLabel: 'FILE THE HELD MASS', handoverConsequence: 'Leave the coupling intact and sell the full survey record.',
      handoverTitle: 'TIDELINE FILED', handoverDetail: 'The recovery record names what the old report omitted.',
      handoverStamp: 'FILED AS RECOVERY EVIDENCE',
      handoverCredits: 9800, handoverRepDelta: 10,
    }),
    followup: { id: 'tideline_recovered', text: 'TIDELINE TRACTOR RELEASED; GULF RECOVERY NOTICE WITHHOLDS WHAT IT HELD.' },
  }),
  wreck({
    id: 'wreck_nestbreaker', programSlot: 'D7', name: "Corsair-King Vrael's Nestbreaker", victimLabel: "Vrael's Nestbreaker",
    wreckClass: 'battlefield', sectorId: 'sector_sker_haven', factionId: 'faction_reach',
    scanLabel: 'NESTBREAKER · CORSAIR-KING BATTLEFIELD SHRINE',
    uniqueDropId: 'unique_nestbreaker_rack',
    uniqueDrops: [{ id: 'unique_nestbreaker_rack', kind: 'weapon', baseId: 'wpn_missile_rack_m' }],
    bearingSourceRef: 'bar.sker.nestbreaker',
    rumorSources: [{ id: 'vraels_nestbreaker_legend', sourceRef: 'bar.sker.nestbreaker', channelId: 'bar' }],
    provenance: { lossId: 'loss_nestbreaker', incidentId: 'incident_vrael_fourth_nest', sourceRef: 'bar.sker.nestbreaker', recordType: 'battlefield_loss' },
    hazardContext: { label: 'Bounty Wrecks asteroid field', anchorType: 'zone', anchorId: 'zone_sker_belt', zoneId: 'zone_sker_belt', hazardTypes: ['dense_asteroid'], placementRule: 'inside_dense_field', approachGate: null },
    complications: [{
      id: 'nestbreaker_admirers',
      kind: 'bounty_escalation',
      trigger: 'unique_drop_claimed',
      claimOnly: true,
      factionId: 'faction_reach',
      encounterRef: 'unique_wreck_nestbreaker_admirers',
      aceId: 'ace_yara_no_cut',
    }],
    encounterRefs: ['unique_wreck_nestbreaker_admirers'],
    salvagePool: { cmdty_scrap_metal: 2 },
    placement: { anchorLocal: { x: 720, z: -420 }, minRadius: 100, maxRadius: 360, bearingRadiusMin: 300, bearingRadiusMax: 520 },
    decision: salvageDecision({
      headline: 'NESTBREAKER SHRINE CLAIM', prompt: 'Choose whether to take the rack from a Reach shrine.',
      claimLabel: 'CLAIM NESTBREAKER', claimConsequence: 'Keep the split-missile rack and accept the admirers\' bounties.',
      claimTitle: 'NESTBREAKER CLAIMED', claimDetail: 'Vrael\'s rack entered your manifest under your name.',
      claimStamp: 'TAKEN FROM THE SHRINE',
      handoverLabel: 'LEAVE THE SHRINE', handoverConsequence: 'Preserve the wreck and take a Reach honor payment.',
      handoverTitle: 'SHRINE LEFT INTACT', handoverDetail: 'Sker records that you read the legend and left it whole.',
      handoverStamp: 'SHRINE LEFT WHOLE',
      handoverCredits: 8200, claimRepDelta: -8, handoverRepDelta: 14,
    }),
    followup: { id: 'nestbreaker_recovered', text: 'NESTBREAKER SHRINE LOOTED; ADMIRERS POST PRIVATE RECOVERY BOUNTIES.' },
  }),
  wreck({
    id: 'wreck_deepsurvey', programSlot: 'D8', name: "Pell Okar's Deepsurvey", victimLabel: "Okar's Deepsurvey",
    wreckClass: 'battlefield', sectorId: 'sector_haumea_rift', factionId: 'faction_free',
    scanLabel: 'DEEPSURVEY · REPEATING ICE-FISSURE PING',
    uniqueDropId: 'unique_deepsurvey_suite',
    uniqueDrops: [
      { id: 'unique_deepsurvey_suite', kind: 'module', baseId: 'mod_survey_suite' },
      { id: 'unique_cryo_shroud_sink', kind: 'module', baseId: 'mod_thermal_sink_m' },
    ],
    bearingSourceRef: 'bar.rift_observatory.deepsurvey',
    rumorSources: [{ id: 'okars_deep_ping', sourceRef: 'bar.rift_observatory.deepsurvey', channelId: 'bar' }],
    provenance: { lossId: 'loss_deepsurvey', incidentId: 'incident_okar_third_ping', sourceRef: 'bar.rift_observatory.deepsurvey', recordType: 'survey_loss' },
    hazardContext: { label: 'Burned Survey Cache at the Ice Fissure', anchorType: 'poi', anchorId: 'poi_haumea_fissure', zoneId: 'zone_haumea_fissure', hazardTypes: ['dense_asteroid', 'anomaly_deep'], placementRule: 'near_ice_fissure', approachGate: null },
    complications: [{ id: 'deepsurvey_repeated_ping', kind: 'authored_encounter', trigger: 'equipped_scan_pulse_threshold', threshold: 3, requiredPings: 3, encounterRef: 'unique_wreck_deepsurvey_ping_elite', role: 'ping_summoned_elite' }],
    encounterRefs: ['unique_wreck_deepsurvey_ping_elite'],
    salvagePool: { cmdty_scrap_metal: 2 },
    placement: { anchorLocal: { x: 0, z: 180 }, minRadius: 90, maxRadius: 260, bearingRadiusMin: 280, bearingRadiusMax: 500 },
    decision: salvageDecision({
      headline: 'DEEPSURVEY RECOVERY', prompt: 'Choose whether Okar\'s deep-ping returns to service.',
      claimLabel: 'CLAIM DEEPSURVEY', claimConsequence: 'Keep the suite; repeated pings may call the ice again.',
      claimTitle: 'DEEPSURVEY CLAIMED', claimDetail: 'Okar\'s final ping now belongs to your scanner.',
      claimStamp: 'RETURNED TO SERVICE',
      handoverLabel: 'RETURN TO OBSERVATORY', handoverConsequence: 'Give the suite and its warning to the Rift Observatory.',
      handoverTitle: 'DEEPSURVEY RETURNED', handoverDetail: 'The Observatory filed the third ping as evidence.',
      handoverStamp: 'RETURNED TO THE OBSERVATORY',
      handoverCredits: 7000, handoverRepDelta: 12,
    }),
    followup: { id: 'deepsurvey_recovered', text: 'DEEPSURVEY PING RETURNS TO SERVICE; RIFT OBSERVATORY ADVISES RESTRAINT.' },
  }),
  wreck({
    id: 'wreck_smokesong', programSlot: 'D9', name: "Ana Tirr's Smokesong", victimLabel: "Tirr's Smokesong",
    wreckClass: 'battlefield', sectorId: 'sector_io_reach', factionId: 'faction_reach',
    scanLabel: 'SMOKESONG · TRACER-FLECHETTE BATTLEFIELD WRECK',
    uniqueDropId: 'unique_smokesong_chaff',
    uniqueDrops: [
      { id: 'unique_smokesong_chaff', kind: 'module', baseId: 'mod_chaff_dispenser_m' },
      { id: 'unique_phantom_scrambler', kind: 'module', baseId: 'mod_sensor_scrambler_m' },
    ],
    bearingSourceRef: 'bar.io_mercenary.smokesong',
    rumorSources: [{ id: 'tirrs_smokesong', sourceRef: 'bar.io_mercenary.smokesong', channelId: 'bar' }],
    provenance: { lossId: 'loss_smokesong', incidentId: 'incident_tirr_tracer_cloud', sourceRef: 'bar.io_mercenary.smokesong', recordType: 'battlefield_loss' },
    hazardContext: { label: 'Mercenary Outpost nebula', anchorType: 'poi', anchorId: 'poi_merc', zoneId: 'zone_io_merc', hazardTypes: ['nebula'], placementRule: 'inside_nebula_near_outpost', approachGate: null },
    salvagePool: { cmdty_scrap_metal: 2 },
    // anchorLocal tracks poi_merc's authored position — the nav buoy moved off the station berth.
    placement: { anchorLocal: { x: 1520, z: 780 }, minRadius: 100, maxRadius: 340, bearingRadiusMin: 260, bearingRadiusMax: 460 },
    decision: salvageDecision({
      headline: 'SMOKESONG RECOVERY', prompt: 'Choose whether Tirr\'s smoke joins your countermeasures.',
      claimLabel: 'CLAIM SMOKESONG', claimConsequence: 'Keep the broad chaff cloud and its long reset.',
      claimTitle: 'SMOKESONG CLAIMED', claimDetail: 'Tracer flechettes were cut free before installation.',
      claimStamp: 'CLAIMED FROM THE SMOKE',
      handoverLabel: 'RETURN TO THE MERCS', handoverConsequence: 'Return the dispenser to Tirr\'s old outpost.',
      handoverTitle: 'SMOKESONG RETURNED', handoverDetail: 'The mercenaries put her name back over the berth.',
      handoverStamp: 'RETURNED TO THE MERCS',
      handoverCredits: 6200, handoverRepDelta: 10,
    }),
    followup: { id: 'smokesong_recovered', text: 'SMOKESONG CHAFF RECOVERED; CUSTOMS TRACER LOT REMAINS UNACCOUNTED.' },
  }),
  wreck({
    id: 'wreck_choir_tender', programSlot: 'D10', name: 'Relief-Freighter Choir-Tender', victimLabel: 'Choir-Tender',
    // SF-149: the Choir vigil SP1 chain (data/missions.js `choir_vigil`) owns this hull as its
    // dedicated three-visit site — the same `wreckChainId` binding the D13-D16 wrecks carry.
    wreckChainId: 'choir_vigil',
    wreckClass: 'fresh', sectorId: 'sector_helios_prime', factionId: 'faction_choir',
    scanLabel: 'RELIEF-FREIGHTER CHOIR-TENDER · REACTOR LEAK',
    uniqueDropId: 'unique_knitbots',
    uniqueDrops: [{ id: 'unique_knitbots', kind: 'module', baseId: 'mod_repair_nanobots_m' }],
    bearingSourceRef: 'news.tragedy_at_helios',
    rumorSources: [
      { id: 'tragedy_at_helios', sourceRef: 'news.tragedy_at_helios', channelId: 'news' },
      // SF-149: accepting the vigil chain reprints the same public loss report through the
      // mission channel — the chain's accept is the native bearing carrier, same law as the
      // D13-D16 mission sources.
      { id: 'sp1_choir_vigil_assignment', sourceRef: 'news.tragedy_at_helios', channelId: 'mission' },
    ],
    provenance: { lossId: 'loss_choir_tender', incidentId: 'incident_helios_relief_reactor', sourceRef: 'news.tragedy_at_helios', recordType: 'fresh_civilian_loss' },
    hazardContext: { label: 'Helios outer yard', anchorType: 'sector', anchorId: 'sector_helios_prime', zoneId: 'zone_helios_core', hazardTypes: [], placementRule: 'near_spawn_outer_yard', approachGate: null },
    complications: [
      { id: 'choir_tender_reactor_leak', kind: 'reactor', trigger: 'wreck_fixed', gentle: true },
      { id: 'choir_tender_investigator', kind: 'report_or_loot', trigger: 'salvaged', factionId: 'faction_scn',
        encounterRef: 'unique_wreck_choir_tender_investigator' },
    ],
    encounterRefs: ['unique_wreck_choir_tender_investigator'],
    bonusCargo: [{ commodityId: 'cmdty_medical', qty: 50 }], reactor: { timerS: 60, damage: 12 },
    // SF-141 warm-site freight: the relief lot that tore loose on impact is physically on the
    // field — real persistent pods owned by the attendant's durable record, so scooping them is
    // cargo-first theft the law can price while Mercy and the attendant still need help. The
    // spawn is one-shot per site (uniqueWrecks.state.warm); offsets are galactic-global deltas
    // from the materialized hull.
    warm: {
      cargoPods: [
        { id: 'choir_medical_triage', commodityId: 'cmdty_medical', amount: 4, unitMass: 0.4, radius: 6, offset: { x: 96, z: -54 } },
        { id: 'choir_relief_provisions', commodityId: 'cmdty_food', amount: 6, unitMass: 0.7, radius: 5, offset: { x: -78, z: 84 } },
        { id: 'choir_patch_alloy', commodityId: 'cmdty_alloys', amount: 3, unitMass: 0.6, radius: 5, offset: { x: 44, z: 118 } },
      ],
    },
    placement: { anchorLocal: { x: 0, z: 0 }, minRadius: 700, maxRadius: 920, bearingRadiusMin: 260, bearingRadiusMax: 420 },
    decision: salvageDecision({
      headline: 'CHOIR-TENDER RECOVERY CLAIM',
      prompt: 'Choose who receives the relief freighter\'s surviving systems.',
      claimLabel: 'CLAIM KNITBOTS',
      claimConsequence: 'Keep the repair swarm and medical cargo. Mercy remains stranded beside the wreck; SCN records an adverse claim.',
      claimTitle: 'KNITBOTS CLAIMED',
      claimDetail: 'Choir-Tender repair swarm and relief cargo entered your manifest.',
      claimStamp: 'CLAIMED AS SALVAGE',
      handoverLabel: 'RETURN RELIEF CLAIM',
      handoverConsequence: 'Return the swarm to the Choir attendant. It can repair Mercy and carry the survivors to Helios; relief control pays the claim.',
      handoverTitle: 'RELIEF CLAIM RETURNED',
      handoverDetail: 'The Choir attendant receives the Knitbots to repair Mercy. Relief control accepted the recovery manifest.',
      handoverStamp: 'RETURNED TO RELIEF CONTROL',
      handoverCredits: 3200, claimRepDelta: -6, handoverRepDelta: 12,
    }),
    followup: { id: 'choir_tender_recovered', text: 'CHOIR-TENDER RECOVERED; RELIEF CARGO CLAIM FILED BY INDEPENDENT PILOT.' },
  }),
  wreck({
    id: 'wreck_mts_silver_draft', programSlot: 'D11', name: 'Courier MTS Silver-Draft', victimLabel: 'MTS Silver-Draft',
    wreckClass: 'fresh', sectorId: 'sector_helios_prime', factionId: 'faction_mts',
    scanLabel: 'MTS SILVER-DRAFT · COURIER WRECK · CLEANER INBOUND',
    uniqueDropId: 'unique_truesight_scanner',
    uniqueDrops: [
      { id: 'unique_lost_ledger', kind: 'story_commodity', name: 'Lost Ledger', flagKey: 'uniqueWreck.lostLedger', qty: 1, choices: ['sell_meridian', 'file_concord', 'publish_independent'] },
      { id: 'unique_truesight_scanner', kind: 'module', baseId: 'mod_cargo_scanner_s' },
    ],
    bearingSourceRef: 'bar.helios_meridian.silver_draft',
    rumorSources: [{ id: 'silver_draft_clerk', sourceRef: 'bar.helios_meridian.silver_draft', channelId: 'bar' }],
    provenance: { lossId: 'loss_mts_silver_draft', incidentId: 'incident_silver_draft_ledger', sourceRef: 'bar.helios_meridian.silver_draft', recordType: 'courier_loss' },
    hazardContext: { label: 'Helios outer field', anchorType: 'sector', anchorId: 'sector_helios_prime', zoneId: null, hazardTypes: [], placementRule: 'outer_field', approachGate: null },
    complications: [{
      id: 'silver_draft_cleaner',
      kind: 'cleaner_pursuit',
      trigger: 'bearing_recorded',
      role: 'meridian_cleaner',
      encounterRef: 'unique_wreck_silver_draft_cleaner',
    }],
    encounterRefs: ['unique_wreck_silver_draft_cleaner'],
    seededTimers: [{ id: 'silver_draft_cleaner', trigger: 'bearing_recorded', minS: 180, maxS: 300, seedSalt: 'wreck_mts_silver_draft:cleaner:v1', clock: 'sim_time' }],
    placement: { anchorLocal: { x: 0, z: 0 }, minRadius: 1350, maxRadius: 1850, bearingRadiusMin: 320, bearingRadiusMax: 520 },
    decision: salvageDecision({
      headline: 'SILVER-DRAFT LEDGER CLAIM', prompt: 'Choose whether the ledger leaves with you or the cleaner.',
      claimLabel: 'CLAIM LEDGER + TRUESIGHT', claimConsequence: 'Keep the evidence and scanner; three buyers will ask what truth costs.',
      claimTitle: 'LOST LEDGER CLAIMED', claimDetail: 'The ledger and Truesight scanner entered your manifest.',
      claimStamp: 'CLAIMED BEFORE THE DEADLINE',
      handoverLabel: 'LET THE CLEANER FILE IT', handoverConsequence: 'Surrender the courier record before its deadline.',
      handoverTitle: 'LEDGER SANITIZED', handoverDetail: 'Meridian paid for a record it now denies existed.',
      handoverStamp: 'FILED BY THE CLEANER',
      handoverCredits: 8400, handoverRepDelta: 12,
    }),
    followup: { id: 'silver_draft_recovered', text: 'SILVER-DRAFT LEDGER MISSED SANITIZATION; THREE BUYERS DENY INTEREST.' },
  }),
  wreck({
    id: 'wreck_choir_cassandra', programSlot: 'D12', name: 'Diplomat-Yacht Choir-Cassandra', victimLabel: 'Choir-Cassandra',
    wreckClass: 'fresh', sectorId: 'sector_haumea_rift', factionId: 'faction_choir',
    scanLabel: 'CHOIR-CASSANDRA · DIPLOMATIC WRECK · TREATY DATA LIVE',
    uniqueDropId: 'unique_quietcloak',
    uniqueDrops: [
      { id: 'unique_cassandra_treaty', kind: 'story_data', name: 'Cassandra Treaty', flagKey: 'uniqueWreck.cassandraTreaty', unlockFlag: 'crossRep.choirVaelTreaty' },
      { id: 'unique_quietcloak', kind: 'module', baseId: 'mod_cloak_mk2' },
    ],
    bearingSourceRef: 'campaign.cassandra_reveal',
    rumorSources: [{ id: 'cassandra_thread_reveal', sourceRef: 'campaign.cassandra_reveal', channelId: 'campaign' }],
    provenance: { lossId: 'loss_choir_cassandra', incidentId: 'incident_cassandra_treaty_sabotage', sourceRef: 'campaign.cassandra_reveal', recordType: 'diplomatic_loss' },
    hazardContext: { label: 'Ice Fissure Signal', anchorType: 'poi', anchorId: 'poi_haumea_fissure', zoneId: 'zone_haumea_fissure', hazardTypes: ['dense_asteroid', 'anomaly_deep'], placementRule: 'inside_ice_fissure', approachGate: null },
    complications: [{
      id: 'cassandra_hardliners',
      kind: 'story_reward_pursuit',
      trigger: 'story_reward_granted',
      requiredRewardId: 'unique_cassandra_treaty',
      factionIds: ['faction_choir', 'faction_vael'],
      encounterRef: 'unique_wreck_cassandra_hardliners',
    }],
    encounterRefs: ['unique_wreck_cassandra_hardliners'],
    placement: { anchorLocal: { x: 0, z: 180 }, minRadius: 280, maxRadius: 460, bearingRadiusMin: 300, bearingRadiusMax: 520 },
    decision: salvageDecision({
      headline: 'CASSANDRA TREATY CLAIM', prompt: 'Choose whether the peace draft travels or disappears.',
      claimLabel: 'CLAIM TREATY + QUIETCLOAK', claimConsequence: 'Keep the proof and unlock a Choir–Vael cross-reputation path; hardliners will follow.',
      claimTitle: 'CASSANDRA TREATY CLAIMED', claimDetail: 'The draft and cloak telemetry survived together.',
      claimStamp: 'CLAIMED INTO YOUR CUSTODY',
      handoverLabel: 'RETURN DIPLOMATIC CUSTODY', handoverConsequence: 'Surrender the draft before either hardline wing can burn it.',
      handoverTitle: 'TREATY RETURNED', handoverDetail: 'Diplomatic custody accepted a peace neither side admits drafting.',
      handoverStamp: 'RETURNED TO DIPLOMATIC CUSTODY',
      handoverCredits: 11000, handoverRepDelta: 16,
    }),
    followup: { id: 'cassandra_recovered', text: 'CASSANDRA TREATY SURVIVES; CHOIR AND VAEL HARDLINERS DENY THE DRAFT.' },
  }),
  // ── D13-D16: the four remaining SP1 story chains' authored wrecks. Each chain's opening stage
  // is bound to its wreck (data/missions.js SET_PIECE_MISSIONS[n].wreckId): the chain offer is the
  // wreck's live `mission`-channel rumor carrier, the placed hull is the scan target, and the
  // recovery stage requires THIS hull. `wreckChainId` names the owning SP1 archetype.
  wreck({
    id: 'wreck_mts_quadrille', programSlot: 'D13', name: 'Courier MTS Quadrille', victimLabel: 'MTS Quadrille',
    wreckChainId: 'investigation_chain',
    wreckClass: 'fresh', sectorId: 'sector_io_reach', factionId: 'faction_mts',
    scanLabel: 'MTS QUADRILLE · SILENT COURIER WRECK · SEAL LOG PINGING',
    uniqueDropId: 'unique_quadrille_box_reader',
    uniqueDrops: [
      { id: 'unique_quadrille_box_reader', kind: 'module', baseId: 'mod_cargo_scanner_s' },
      {
        id: 'unique_quadrille_seal_log', kind: 'story_commodity', name: 'Quadrille Seal-Log',
        flagKey: 'uniqueWreck.quadrilleSealLog', qty: 1, choices: ['file_public', 'sell_quiet'],
      },
    ],
    bearingSourceRef: 'mission.sp1.investigation_chain.quadrille',
    rumorSources: [{ id: 'sp1_quadrille_assignment', sourceRef: 'mission.sp1.investigation_chain.quadrille', channelId: 'mission' }],
    provenance: { lossId: 'loss_mts_quadrille', incidentId: 'incident_quadrille_silent_reach', sourceRef: 'mission.sp1.investigation_chain.quadrille', recordType: 'courier_loss' },
    hazardContext: { label: 'Io Reach derelict shelf', anchorType: 'sector', anchorId: 'sector_io_reach', zoneId: null, hazardTypes: [], placementRule: 'derelict_shelf', approachGate: null },
    complications: [{ id: 'quadrille_reactor_leak', kind: 'reactor', trigger: 'wreck_fixed', gentle: true }],
    reactor: { timerS: 75, damage: 10 },
    salvagePool: { cmdty_scrap_metal: 2 },
    bonusCargo: [{ commodityId: 'cmdty_salvage_electronics', qty: 2 }],
    placement: { anchorLocal: { x: 900, z: -800 }, minRadius: 140, maxRadius: 420, bearingRadiusMin: 280, bearingRadiusMax: 500 },
    decision: salvageDecision({
      headline: 'QUADRILLE SEAL-LOG CLAIM', prompt: 'Choose who first reads the corridor count the Quadrille died carrying.',
      claimLabel: 'KEEP THE SEAL-LOG', claimConsequence: 'Keep the log and the box; the names stay yours to price.',
      claimTitle: 'QUADRILLE SEAL-LOG CLAIMED', claimDetail: 'The silent courier’s seal-log entered your manifest.',
      claimStamp: 'CLAIMED UNDER YOUR NAME',
      handoverLabel: 'FILE THE BOX WITH CONCORD', handoverConsequence: 'Surrender the log for a lawful recovery award and a public docket.',
      handoverTitle: 'QUADRILLE BOX FILED', handoverDetail: 'Concord accepted the Quadrille seal-log as corridor evidence.',
      handoverStamp: 'FILED AS CONCORD EVIDENCE',
      handoverCredits: 6400, claimRepDelta: -8, handoverRepDelta: 12,
    }),
    followup: { id: 'quadrille_recovered', text: 'QUADRILLE SEAL-LOG RECOVERED; THE CORRIDOR COUNT NOW HAS A READER.' },
  }),
  wreck({
    id: 'wreck_isc_double_entry', programSlot: 'D14', name: 'ISC Double-Entry', victimLabel: 'ISC Double-Entry',
    wreckChainId: 'witness_run',
    wreckClass: 'military', sectorId: 'sector_tethys_junction', factionId: 'faction_scn',
    scanLabel: 'ISC DOUBLE-ENTRY · DUAL-REGISTRY CUSTOMS WRECK',
    uniqueDropId: 'unique_double_entry_mask',
    uniqueDrops: [{ id: 'unique_double_entry_mask', kind: 'module', baseId: 'mod_sensor_scrambler_m' }],
    bearingSourceRef: 'mission.sp1.witness_run.double_entry',
    rumorSources: [{ id: 'sp1_double_entry_assignment', sourceRef: 'mission.sp1.witness_run.double_entry', channelId: 'mission' }],
    provenance: { lossId: 'loss_isc_double_entry', incidentId: 'incident_double_entry_alias_wreck', sourceRef: 'mission.sp1.witness_run.double_entry', recordType: 'dual_registry_loss' },
    hazardContext: { label: 'Driftmark survey anomaly', anchorType: 'zone', anchorId: null, zoneId: 'zone_tethys_driftmark', hazardTypes: ['anomaly_deep'], placementRule: 'near_driftmark_anomaly', approachGate: null },
    complications: [{ id: 'double_entry_alias_interference', kind: 'ambient_zone', trigger: 'approach', zoneId: 'zone_tethys_driftmark' }],
    salvageLaw: CONCORD_RESTRICTED_SALVAGE,
    salvagePool: { cmdty_scrap_metal: 1 },
    placement: { anchorLocal: { x: -2050, z: -1370 }, minRadius: 220, maxRadius: 560, bearingRadiusMin: 280, bearingRadiusMax: 500 },
    decision: salvageDecision({
      headline: 'DOUBLE-ENTRY REGISTRY CLAIM', prompt: 'Choose whether the second registry stays on your hull or returns to the file.',
      claimLabel: 'KEEP THE ALIAS MASK', claimConsequence: 'Keep the scrambler that held one hull under two names.',
      claimTitle: 'DOUBLE-ENTRY MASK CLAIMED', claimDetail: 'The dual-registry mask entered your module inventory.',
      claimStamp: 'CLAIMED UNDER YOUR NAME',
      handoverLabel: 'RETURN THE REGISTRY', handoverConsequence: 'File both registries with Concord for the honest finder award.',
      handoverTitle: 'DOUBLE-ENTRY FILED', handoverDetail: 'Concord reconciled the second registry over your signature.',
      handoverStamp: 'FILED AS CONCORD EVIDENCE',
      handoverCredits: 5800, claimRepDelta: -6, handoverRepDelta: 10,
    }),
    followup: { id: 'double_entry_recovered', text: 'DOUBLE-ENTRY REGISTRY RECONCILED; THE ALIAS HULL NOW FILES UNDER ONE NAME.' },
  }),
  wreck({
    id: 'wreck_dmc_first_notch', programSlot: 'D15', name: 'DMC First-Notch', victimLabel: 'DMC First-Notch',
    wreckChainId: 'hearing',
    wreckClass: 'fresh', sectorId: 'sector_vesta_forge', factionId: 'faction_dmc',
    scanLabel: 'DMC FIRST-NOTCH · SIEGE EVIDENCE WRECK',
    uniqueDropId: 'unique_first_notch_marker',
    uniqueDrops: [{ id: 'unique_first_notch_marker', kind: 'module', baseId: 'mod_triangulation_suite_s' }],
    bearingSourceRef: 'mission.sp1.hearing.first_notch',
    rumorSources: [{ id: 'sp1_first_notch_assignment', sourceRef: 'mission.sp1.hearing.first_notch', channelId: 'mission' }],
    provenance: { lossId: 'loss_dmc_first_notch', incidentId: 'incident_first_notch_siege_evidence', sourceRef: 'mission.sp1.hearing.first_notch', recordType: 'siege_evidence_loss' },
    hazardContext: { label: 'Vesta siege approach', anchorType: 'zone', anchorId: null, zoneId: 'zone_vesta_forge', hazardTypes: [], placementRule: 'inside_siege_approach', approachGate: null },
    complications: [{ id: 'first_notch_reactor_leak', kind: 'reactor', trigger: 'wreck_fixed', gentle: true }],
    reactor: { timerS: 60, damage: 10 },
    salvagePool: { cmdty_scrap_metal: 1 },
    placement: { anchorLocal: { x: 400, z: -900 }, minRadius: 160, maxRadius: 440, bearingRadiusMin: 260, bearingRadiusMax: 460 },
    decision: salvageDecision({
      headline: 'FIRST-NOTCH EVIDENCE CLAIM', prompt: 'Choose whether the siege’s first kill testifies or goes quietly to the torch.',
      claimLabel: 'KEEP THE MARKER SUITE', claimConsequence: 'Keep the rangefinders that held the first notch on the hull.',
      claimTitle: 'FIRST-NOTCH MARKER CLAIMED', claimDetail: 'The siege-evidence rangefinders entered your inventory.',
      claimStamp: 'TAKEN FROM THE EVIDENCE',
      handoverLabel: 'ENTER IT INTO EVIDENCE', handoverConsequence: 'File the hull with the hearing for the finder’s award.',
      handoverTitle: 'FIRST-NOTCH FILED', handoverDetail: 'The hearing accepted the First-Notch as its opening exhibit.',
      handoverStamp: 'FILED AS HEARING EVIDENCE',
      handoverCredits: 6800, claimRepDelta: -6, handoverRepDelta: 12,
    }),
    followup: { id: 'first_notch_recovered', text: 'FIRST-NOTCH RECOVERED; THE SIEGE’S FIRST KILL NOW HAS A NAMED READER.' },
  }),
  wreck({
    id: 'wreck_mts_regular', programSlot: 'D16', name: 'Liner MTS Regular', victimLabel: 'MTS Regular',
    wreckChainId: 'blockade_run',
    wreckClass: 'battlefield', sectorId: 'sector_pallas_drift', factionId: 'faction_mts',
    scanLabel: 'MTS REGULAR · BLOCKADE GRAVEYARD WRECK',
    uniqueDropId: 'unique_regular_mass_shifter',
    uniqueDrops: [{ id: 'unique_regular_mass_shifter', kind: 'module', baseId: 'mod_cargo_compactor_l' }],
    bearingSourceRef: 'mission.sp1.blockade_run.regular',
    rumorSources: [{ id: 'sp1_regular_assignment', sourceRef: 'mission.sp1.blockade_run.regular', channelId: 'mission' }],
    provenance: { lossId: 'loss_mts_regular', incidentId: 'incident_regular_cordon_run', sourceRef: 'mission.sp1.blockade_run.regular', recordType: 'blockade_loss' },
    hazardContext: { label: 'Drift approach graveyard', anchorType: 'sector', anchorId: 'sector_pallas_drift', zoneId: null, hazardTypes: ['debris'], placementRule: 'drift_approach_graveyard', approachGate: null },
    salvagePool: { cmdty_scrap_metal: 2 },
    placement: { anchorLocal: { x: -600, z: -400 }, minRadius: 180, maxRadius: 480, bearingRadiusMin: 280, bearingRadiusMax: 500 },
    decision: salvageDecision({
      headline: 'REGULAR GRAVEYARD CLAIM', prompt: 'Choose whether the liner’s mass-shifter finishes the run she started.',
      claimLabel: 'FINISH THE RUN', claimConsequence: 'Keep the compactor hold that once shifted mass past a cordon.',
      claimTitle: 'REGULAR HOLD CLAIMED', claimDetail: 'The liner’s mass-shifter entered your inventory mid-run.',
      claimStamp: 'FINISHED UNDER YOUR NAME',
      handoverLabel: 'LET DRIFT TOW HER', handoverConsequence: 'Leave the hull to Drift’s recovery crews for a salvage award.',
      handoverTitle: 'REGULAR TOWED', handoverDetail: 'Drift recovery took the Regular’s hull under your finding name.',
      handoverStamp: 'FILED WITH DRIFT RECOVERY',
      handoverCredits: 7200, claimRepDelta: -4, handoverRepDelta: 10,
    }),
    followup: { id: 'regular_recovered', text: 'REGULAR GRAVEYARD OPENED; THE CORDON’S LATEST KILL FINISHED HER RUN UNDER A NEW FLAG.' },
  }),
];

// FB-038 — the Ceres seam tender. It is not a D1–D16 reservation slot. The closed program stays
// sixteen; this wreck is still findable by id and by its bar source, and the salvage system pays
// exactly one choice.
const CERES_REFINERY_TENDER = wreck({
    id: 'wreck_dmc_refinery_tender', programSlot: 'D17', name: 'Ceres Refinery Tender', victimLabel: 'Refinery Tender',
    wreckChainId: 'refinery_shift',
    wreckClass: 'fresh', sectorId: 'sector_ceres_belt', factionId: 'faction_dmc',
    scanLabel: 'CERES REFINERY TENDER · MANIFEST STILL ABOARD',
    bearingSourceRef: 'bar.station_ceres.refinery_tender',
    rumorSources: [{ id: 'ceres_dock_tender_rumour', sourceRef: 'bar.station_ceres.refinery_tender', channelId: 'bar', stationId: 'station_ceres' }],
    bearings: [
      { id: 'bearing_refinery_seam_a', zoneId: 'zone_ceres_belt' },
      { id: 'bearing_refinery_seam_b', zoneId: 'zone_ceres_refinery' },
    ],
    provenance: { lossId: 'loss_dmc_refinery_tender', incidentId: 'incident_ceres_tender_dark', sourceRef: 'bar.station_ceres.refinery_tender', recordType: 'shift_loss' },
    hazardContext: { label: 'Ceres refinery seam', anchorType: 'zone', anchorId: 'zone_ceres_belt', zoneId: 'zone_ceres_belt', hazardTypes: [], placementRule: 'inside_working_seam', approachGate: null },
    salvagePool: { cmdty_scrap_metal: 1 },
    placement: { anchorLocal: { x: 180, z: -40 }, minRadius: 140, maxRadius: 360, bearingRadiusMin: 200, bearingRadiusMax: 420 },
    decision: {
      headline: 'REFINERY TENDER MANIFEST',
      prompt: 'The tender is dark on the seam. Return the manifest, or strip the hull.',
      choices: [
        {
          id: 'return_manifest',
          label: 'RETURN THE MANIFEST',
          consequence: 'File the manifest. The tender job resumes. The yard pays nothing.',
          outcome: 'returned',
          uniqueDrop: false,
          bonusCargo: false,
          credits: 0,
          repDelta: 8,
          receiptTitle: 'MANIFEST RETURNED',
          receiptDetail: 'Drift logged the tender manifest. The shift goes back to work.',
          siteStamp: 'MANIFEST FILED WITH DRIFT',
        },
        {
          id: 'strip',
          label: 'STRIP THE TENDER',
          consequence: 'Take the credits. The salvor pocket goes quiet for a day.',
          outcome: 'stripped',
          uniqueDrop: false,
          bonusCargo: false,
          credits: 4200,
          repDelta: 0,
          receiptTitle: 'TENDER STRIPPED',
          receiptDetail: 'The tender paid out in credits. The seam salvors stay quiet until tomorrow.',
          siteStamp: 'STRIPPED ON THE SEAM',
        },
      ],
    },
    followup: { id: 'refinery_tender_settled', text: 'REFINERY TENDER SETTLED; THE SEAM EITHER WORKS AGAIN OR STAYS QUIET FOR A DAY.' },
});

export const UNIQUE_WRECKS = deepFreeze(RAW_UNIQUE_WRECKS);

// The bearing phases the system's _materialize gate accepts — a unique wreck only mounts
// once its bearing is minted into one of these. Kept beside the registry so non-system
// enumerators (the sector decode warms) can grade the same gate without importing the
// system module.
export const UNIQUE_WRECK_MATERIALIZE_PHASES = Object.freeze(new Set([
  'rumored',
  'fixed',
  'decision',
  'salvaged',
]));
export const CERES_ACTIVITY_WRECKS = Object.freeze([deepFreeze(CERES_REFINERY_TENDER)]);

// EXP-09 / EXP-10 — activity wrecks. They are not D1–D16 slots. Each copies placement,
// scan-gate, and salvage-law from a same-sector donor (or the nearest neighbor) and
// pays only the named bonus cargo. A fresh bar source keeps the donor's rumor.
function activityFromDonor(donor, spec) {
  const sourceRef = `bar.expansion.${spec.id}`;
  return wreck({
    wreckClass: donor.wreckClass,
    scanRequirement: donor.scanRequirement ?? null,
    scanGate: donor.scanGate ?? null,
    salvageLaw: donor.salvageLaw ?? null,
    placement: donor.placement,
    salvagePool: donor.salvagePool || { cmdty_scrap_metal: 1 },
    hazardContext: {
      label: spec.scanLabel,
      anchorType: 'sector',
      anchorId: spec.sectorId,
      zoneId: null,
      hazardTypes: Array.isArray(donor.hazardContext && donor.hazardContext.hazardTypes)
        ? [...donor.hazardContext.hazardTypes]
        : [],
      placementRule: donor.hazardContext && donor.hazardContext.placementRule,
      approachGate: donor.scanGate ? donor.hazardContext.approachGate : null,
    },
    bearingSourceRef: sourceRef,
    rumorSources: [{ id: `${spec.id}_dock`, sourceRef, channelId: 'bar' }],
    provenance: {
      lossId: `loss_${spec.id}`,
      incidentId: `incident_${spec.id}`,
      sourceRef,
      recordType: 'activity_loss',
    },
    decision: {
      headline: spec.scanLabel,
      prompt: 'The hull is quiet. Take the hold, or leave it for the next reader.',
      choices: [
        {
          id: 'claim_hold',
          label: 'TAKE THE HOLD',
          consequence: 'The bonus cargo comes aboard. Nothing unique leaves with it.',
          outcome: 'claimed',
          uniqueDrop: false,
          bonusCargo: true,
          credits: 0,
          repDelta: 0,
          receiptTitle: 'HOLD TAKEN',
          receiptDetail: `${spec.name} paid its cargo and nothing else.`,
          siteStamp: 'HOLD TAKEN',
        },
        {
          id: 'leave_hull',
          label: 'LEAVE THE HULL',
          consequence: 'Leave the cargo where it sits.',
          outcome: 'left',
          uniqueDrop: false,
          bonusCargo: false,
          credits: 0,
          repDelta: 0,
          receiptTitle: 'HULL LEFT',
          receiptDetail: `${spec.name} stays for the next reader.`,
          siteStamp: 'LEFT IN PLACE',
        },
      ],
    },
    followup: { id: `${spec.id}_settled`, text: `${spec.scanLabel} SETTLED.` },
    ...spec,
  });
}

const activityDonor = (id) => UNIQUE_WRECKS.find((row) => row.id === id);

export const EXPANSION_ACTIVITY_WRECKS = Object.freeze([
  activityFromDonor(activityDonor('wreck_isc_lighthouse'), {
    id: 'wreck_understory_what_the_wreck_became',
    programSlot: 'E1',
    name: '*What-the-Wreck-Became*',
    victimLabel: '*What-the-Wreck-Became*',
    factionId: 'faction_understory',
    sectorId: 'sector_charon_expanse',
    scanLabel: 'GARDEN HULL · STILL GROWING',
    bonusCargo: [{ commodityId: 'cmdty_spore_catalyst', qty: 1 }],
  }),
  activityFromDonor(activityDonor('wreck_nestbreaker'), {
    id: 'wreck_pitborn_everything_else',
    programSlot: 'E2',
    name: '*Everything Else*',
    victimLabel: '*Everything Else*',
    factionId: 'faction_pitborn',
    sectorId: 'sector_sker_haven',
    scanLabel: 'BALLAST BARGE · TALLY STILL PAINTED',
    bonusCargo: [{ commodityId: 'cmdty_scrap_metal', qty: 4 }],
  }),
  activityFromDonor(activityDonor('wreck_isc_double_entry'), {
    id: 'wreck_fulfillment_route_88',
    programSlot: 'E3',
    name: 'Re-router Route 88',
    victimLabel: 'Re-router Route 88',
    factionId: 'faction_fulfillment',
    sectorId: 'sector_tethys_junction',
    scanLabel: 'RE-ROUTER · ORDER 0003-PIT STILL ABOARD',
    bonusCargo: [{ commodityId: 'cmdty_consumer_goods', qty: 2 }],
  }),
  activityFromDonor(activityDonor('wreck_mts_regular'), {
    id: 'wreck_archive_codex_ix',
    programSlot: 'E4',
    name: '*Severed Codex, vol. IX*',
    victimLabel: '*Severed Codex, vol. IX*',
    factionId: 'faction_archive',
    sectorId: 'sector_pallas_drift',
    scanLabel: 'CENSOR FRIGATE · PAGES LOOSE',
    bonusCargo: [{ commodityId: 'cmdty_classified_salvage', qty: 1 }],
  }),
  activityFromDonor(activityDonor('wreck_isc_vigilant'), {
    id: 'wreck_vael_page_nine',
    programSlot: 'E5',
    name: '*Page Nine*',
    victimLabel: '*Page Nine*',
    factionId: 'faction_vael',
    sectorId: 'sector_veil_nebula',
    scanLabel: 'OVERRIDE TENDER · ADDENDUM ATTACHED',
    bonusCargo: [{ commodityId: 'cmdty_salvage_electronics', qty: 2 }],
  }),
  activityFromDonor(activityDonor('wreck_isc_double_entry'), {
    id: 'wreck_helix_due_diligence',
    programSlot: 'E6',
    name: 'Adjudicator *Due Diligence*',
    victimLabel: 'Adjudicator *Due Diligence*',
    factionId: 'faction_helix',
    sectorId: 'sector_dione_lane',
    scanLabel: 'ADJUDICATOR · TRANSPONDER READS MTS',
    bonusCargo: [{ commodityId: 'cmdty_classified_salvage', qty: 1 }],
  }),
].map((row) => deepFreeze(row)));

// PQ-133.11 — reserved uniques that never ride a wreck: artifacts recovered at authored sites.
// The Mirrorjaw Pulse is the Forge's own salvage relic (zone_vesta_forge): the ricochet room's
// bank-and-relay trick baked into one pulse gun. The three Kinetic Catalyst relics are issued
// at Vesta's Dead Freighter Drift fitting bench (zone_vesta_derelict, kinetic_catalysts_trial).
// The loot audit folds these into its non-wreck reservation set alongside the ace trophy
// lineage, so a unique cannot leak into normal loot or station stock merely because no wreck
// carries it.
export const SITE_RECOVERED_UNIQUE_IDS = Object.freeze([
  'unique_mirrorjaw_pulse',
  ...CATALYST_MODULES.map((entry) => entry.id),
]);

const UNIQUE_WRECK_BY_ID = new Map(UNIQUE_WRECKS.map((entry) => [entry.id, entry]));
const UNIQUE_WRECK_BY_SOURCE = new Map();
const UNIQUE_WRECK_BY_DROP = new Map();
for (const def of UNIQUE_WRECKS) {
  for (const source of def.rumorSources) UNIQUE_WRECK_BY_SOURCE.set(source.sourceRef, def);
  for (const drop of def.uniqueDrops) UNIQUE_WRECK_BY_DROP.set(drop.id, def);
}
for (const def of CERES_ACTIVITY_WRECKS) {
  UNIQUE_WRECK_BY_ID.set(def.id, def);
  for (const source of def.rumorSources) UNIQUE_WRECK_BY_SOURCE.set(source.sourceRef, def);
}
for (const def of EXPANSION_ACTIVITY_WRECKS) {
  UNIQUE_WRECK_BY_ID.set(def.id, def);
  for (const source of def.rumorSources) UNIQUE_WRECK_BY_SOURCE.set(source.sourceRef, def);
}

export function uniqueWreckById(id) {
  return UNIQUE_WRECK_BY_ID.get(id) || null;
}

export function uniqueWreckForSource(sourceRef) {
  return UNIQUE_WRECK_BY_SOURCE.get(sourceRef) || null;
}

export function uniqueWreckForDrop(dropId) {
  return UNIQUE_WRECK_BY_DROP.get(dropId) || null;
}

export function programSeedFor(metaSeed) {
  return hash32((Number(metaSeed) >>> 0) || 1, PROGRAM_SEED_LABEL) || 1;
}

function rounded(value) {
  return Math.round(Number(value) * 1000) / 1000;
}

function point(x, z) {
  return Object.freeze({ x: rounded(x), z: rounded(z) });
}

/** Pure deterministic placement and non-exact bearing geometry for one authored wreck. */
export function placementForUniqueWreck(programSeed, wreckId, sectorId) {
  const def = uniqueWreckById(wreckId);
  if (!def) throw new RangeError(`Unknown unique wreck: ${wreckId}`);
  if (sectorId !== def.sectorId) throw new RangeError(`${wreckId} belongs to ${def.sectorId}, not ${sectorId}`);
  const seed = hash32((Number(programSeed) >>> 0) || 1, wreckId, sectorId) || 1;
  const rng = mulberry32(seed);
  const profile = def.placement;
  const anchor = profile.anchorLocal || { x: 0, z: 0 };
  const angle = rng() * Math.PI * 2;
  const distance = profile.minRadius + rng() * (profile.maxRadius - profile.minRadius);
  const exactLocal = point(anchor.x + Math.cos(angle) * distance, anchor.z + Math.sin(angle) * distance);
  const radius = rounded(profile.bearingRadiusMin + rng() * (profile.bearingRadiusMax - profile.bearingRadiusMin));
  const offsetAngle = angle + (0.35 + rng() * 0.75) * (rng() < 0.5 ? -1 : 1);
  const offsetDistance = radius * (0.38 + rng() * 0.28);
  const bearingCenterLocal = point(
    exactLocal.x + Math.cos(offsetAngle) * offsetDistance,
    exactLocal.z + Math.sin(offsetAngle) * offsetDistance,
  );
  const exactGlobalRaw = sectorLocalToGlobalForSector(exactLocal, sectorId);
  const centerGlobalRaw = sectorLocalToGlobalForSector(bearingCenterLocal, sectorId);
  return deepFreeze({
    coordSpace: 'global_v1', seed, sectorId, exactLocal,
    exactGlobal: point(exactGlobalRaw.x, exactGlobalRaw.z),
    bearingCenterLocal,
    bearingCenterGlobal: point(centerGlobalRaw.x, centerGlobalRaw.z),
    radius,
  });
}

/** Normalize an authored loss into the class/provenance shape consumed by T4c readers. */
export function promoteToAuthored(lossLike) {
  const input = lossLike && typeof lossLike === 'object' ? lossLike : {};
  const def = uniqueWreckById(input.authoredWreckId || input.wreckId || null);
  if (!def) return null;
  const cls = wreckClassById(def.wreckClass) || {};
  return deepFreeze({
    markerId: `authored:${def.id}`,
    authoredRef: def.id,
    parentType: def.wreckClass === 'military' ? 'military' : 'ship',
    wreckClass: def.wreckClass,
    wreckClassLabel: cls.label || def.wreckClass,
    wreckClassBlurb: cls.blurb || '',
    scanLabel: def.scanLabel || cls.scanLabel || def.name,
    victimLabel: def.victimLabel,
    quiet: true,
    provenance: {
      source: 'authored-unique',
      authoredWreckId: def.id,
      lossId: input.lossId || def.provenance.lossId,
      incidentId: input.incidentId || def.provenance.incidentId,
      sectorId: input.sectorId || def.sectorId,
      factionId: input.factionId || def.factionId || null,
      sourceRef: input.sourceRef || def.provenance.sourceRef || def.bearingSourceRef,
      recordType: def.provenance.recordType,
    },
  });
}

export function validateUniqueWreckRegistry() {
  const errors = [];
  const ids = new Set();
  const slots = new Set();
  const sources = new Set();
  const drops = new Set();
  const channels = new Set();
  for (const def of UNIQUE_WRECKS) {
    if (!def.id || ids.has(def.id)) errors.push(`duplicate/missing wreck id ${def.id || '<empty>'}`);
    if (!/^D(?:[1-9]|1[0-6])$/.test(def.programSlot || '') || slots.has(def.programSlot)) errors.push(`duplicate/invalid program slot ${def.programSlot || '<empty>'}`);
    ids.add(def.id);
    slots.add(def.programSlot);
    if (!def.sectorId || !def.wreckClass || !def.uniqueDropId) errors.push(`${def.id}: incomplete authored identity`);
    if (!def.hazardContext || !def.hazardContext.placementRule) errors.push(`${def.id}: missing hazard context`);
    if (!def.provenance || !def.provenance.lossId || !def.provenance.sourceRef) errors.push(`${def.id}: incomplete provenance`);
    if (!Array.isArray(def.uniqueDrops) || !def.uniqueDrops.length) errors.push(`${def.id}: no unique drops`);
    for (const drop of def.uniqueDrops || []) {
      if (!drop.id || drops.has(drop.id)) errors.push(`${def.id}: duplicate/missing unique drop ${drop.id || '<empty>'}`);
      drops.add(drop.id);
      if (['weapon', 'module'].includes(drop.kind) && !drop.baseId) errors.push(`${def.id}.${drop.id}: missing base item`);
      if (drop.kind.startsWith('story_') && !drop.flagKey) errors.push(`${def.id}.${drop.id}: missing durable story flag`);
    }
    if (!(def.uniqueDrops || []).some((drop) => drop.id === def.uniqueDropId)) errors.push(`${def.id}: primary drop is not in uniqueDrops`);
    if (!def.decision || !Array.isArray(def.decision.choices) || def.decision.choices.length < 2) {
      errors.push(`${def.id}: missing salvage decision`);
    } else {
      const choiceIds = new Set();
      for (const choice of def.decision.choices) {
        if (!choice.id || choiceIds.has(choice.id)) errors.push(`${def.id}: duplicate/missing decision id ${choice.id || '<empty>'}`);
        choiceIds.add(choice.id);
        if (!choice.label || !choice.consequence || !choice.outcome || !choice.receiptTitle || !choice.receiptDetail || !choice.siteStamp) errors.push(`${def.id}.${choice.id}: incomplete decision language`);
      }
    }
    if (!Array.isArray(def.rumorSources) || !def.rumorSources.length) errors.push(`${def.id}: no rumor sources`);
    for (const source of def.rumorSources || []) {
      // A public report may ride several carriers (SF-149: the Helios loss news reprints
      // through the vigil chain's mission:accepted). Uniqueness is per source+channel pair —
      // the same ref through a second channel is one source, not a duplicate provenance.
      const sourceKey = `${source.sourceRef || '<empty>'}|${source.channelId || '<none>'}`;
      if (!source.sourceRef || sources.has(sourceKey)) {
        errors.push(`${def.id}: duplicate/missing source ${source.sourceRef || '<empty>'} (${source.channelId || 'no channel'})`);
      }
      sources.add(sourceKey);
      channels.add(source.channelId);
    }
    if (!(def.rumorSources || []).some((source) => source.sourceRef === def.bearingSourceRef)) errors.push(`${def.id}: bearing source is not authored`);
    const placement = def.placement || {};
    if (!(placement.minRadius > 0 && placement.maxRadius > placement.minRadius)) errors.push(`${def.id}: invalid placement radius`);
    if (!(placement.bearingRadiusMin > 0 && placement.bearingRadiusMax > placement.bearingRadiusMin)) errors.push(`${def.id}: invalid bearing radius`);
    if (!placement.anchorLocal || !Number.isFinite(placement.anchorLocal.x) || !Number.isFinite(placement.anchorLocal.z)) errors.push(`${def.id}: invalid placement anchor`);
    if (!def.followup || !def.followup.id || !def.followup.text) errors.push(`${def.id}: missing recovery followup`);
  }
  if (slots.size !== 16) errors.push(`expected D1-D16, found ${slots.size} slots`);
  for (const channel of REQUIRED_RUMOR_CHANNELS) if (!channels.has(channel)) errors.push(`missing rumor channel ${channel}`);
  return { ok: errors.length === 0, errors };
}

export default UNIQUE_WRECKS;
