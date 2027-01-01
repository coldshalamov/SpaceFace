import { fittingsFromDefaultModules, makeShipEntitySpec } from '../../systems/shipSpec.js';
import { CombatDoctrineId } from '../aiPhaseTable.js';

export const SCENARIO_47A_CONTRACT_PATH = 'src/data/scenarios/47a.scenario.json';

// PQ-193.04 — packaged bodies for the 47-A story props. Each is the authored upgrade of that prop's
// code-built stand-in (tools/blender/build_pq193_04_47a_bodies.py), or an already-reviewed body.
export const SCENARIO_47A_PACKAGED_PROPS = Object.freeze({
  'asset.slice.47a_spindle': Object.freeze({
    // The ordinary tow can's ISO body under custody — seal straps, evidence chevrons, a bolted
    // cover, a ledger case with a status lamp, a padlocked door — so the can the mission is about
    // no longer looks like any other freight (GENERIC_TOW_PACKAGED_PROP below).
    file: 'pods/pod_47a_evidence_spindle.glb',
    slot: 'pod',
  }),
  'asset.slice.civilian_pod': Object.freeze({
    // A civilian lifeboat with a distress band and beacon, replacing the crew-habitat pill.
    file: 'places/place_47a_rescue_capsule.glb',
    slot: 'place',
  }),
  'asset.slice.kessler_handoff_beacon': Object.freeze({
    // NOT place_sensor_mast. That body is one of the sixteen OCCUPATIONAL_YARD_PLACE_IDS the
    // 2026-08-18 still panel checkpointed as toy / open-cage / LEGO, and
    // src/data/occupationalYardDressing.js keeps it out of PLACE_FILES for exactly that reason —
    // at the chase camera it is a lattice tower on a flat mustard slab with flat navy boxes.
    // Naming a file here bypasses `resolvePlaceFileForEntity`, so the checkpoint could not stop it;
    // test/unused-model-live-wire.test.mjs now guards this table against the same list.
    // The lane beacon is admitted, live in Helios today, and was chase-reviewed in PQ-193.03.
    file: 'places/place_lane_beacon.glb',
    slot: 'place',
    // Entity radius is the covert zone disc, not the marker envelope.
    visualRadius: 22,
  }),
  'asset.slice.bourse_carrier_wreck': Object.freeze({
    // The remastered commercial carrier hulk (PQ-193.10): rooted rupture, semantic PBR, authored
    // LODs, chase-reviewed. The liner bow it replaces was a 724-triangle flat-colour blockout that
    // this 92 WU arena radius blew up about 8x into a grey cone, a brown band and a black drum.
    file: 'places/place_dead_hulk.glb',
    slot: 'place',
  }),
});

export const GENERIC_TOW_PACKAGED_PROP = Object.freeze({
  file: 'pods/pod_cargo_container.glb',
  slot: 'pod',
});

function stampPackagedProp(data) {
  const spec = data && SCENARIO_47A_PACKAGED_PROPS[data.assetRef];
  if (!spec) return data;
  data.packagedPropFile = spec.file;
  data.packagedPropSlot = spec.slot;
  if (Number.isFinite(spec.visualRadius)) data.packagedPropRadius = spec.visualRadius;
  return data;
}

export function mark47aPlayerActor(player) {
  if (!player) return null;
  player.data = Object.assign({}, player.data, {
    scenarioActorId: 'player_kestrel',
    scenarioRole: 'player_ship',
  });
  return player;
}

// The live can's seat: beside the nearest authored Helios boulder (the "marked rock" the opening
// drifts toward and the objective names), on the side facing the player, outside the rock's body.
function liveSpindleSeat(state) {
  const player = state && state.entities && state.entities.get ? state.entities.get(state.playerId) : null;
  const origin = player && player.pos ? player.pos : { x: 0, z: 0 };
  const rows = [];
  const field = state && state.world && state.world.asteroidField;
  if (field && field.byId) for (const row of field.byId.values()) rows.push(row);
  for (const e of (state && state.entityList) || []) if (e && e.type === 'asteroid') rows.push(e);
  let best = null; let bestD2 = Infinity;
  for (const row of rows) {
    if (!row || row.alive === false || !row.pos) continue;
    if (!String((row.data && row.data.authoredBoulderId) || '').startsWith('helios_boulder_')) continue;
    const dx = row.pos.x - origin.x; const dz = row.pos.z - origin.z;
    const d2 = dx * dx + dz * dz;
    if (d2 < bestD2) { bestD2 = d2; best = row; }
  }
  if (!best || !(bestD2 > 1)) return null;
  const d = Math.sqrt(bestD2);
  const standoff = (Number(best.radius) || 40) + 40;
  if (d <= standoff + 60) return null;
  return {
    x: best.pos.x - ((best.pos.x - origin.x) / d) * standoff,
    z: best.pos.z - ((best.pos.z - origin.z) / d) * standoff,
  };
}

export function makeEvidenceSpindleSpec({ pos, rot = 0 } = {}) {
  return {
    type: 'payload',
    alive: true,
    collides: false,
    radius: 10,
    mass: 960,
    flightModel: { inertia: 1200 },
    pos: pos || { x: 92, z: 0 },
    vel: { x: 0, z: 0 },
    rot,
    angVel: 0,
    team: 0,
    factionId: 'faction_free',
    hull: 180,
    hullMax: 180,
    armorHp: 120,
    armorMax: 120,
    // armorFlat 6 was legal when the starter Pulse hit for 8; since ROCK-GUN (row 482) it
    // hits for 5 and 6 ≥ 5 made the payload literally unkillable by the starter gun — the
    // defect `enemy-armor-flat-contract` exists to ban. 3 matches Iron Maw's heavy plate:
    // Pulse still chews through, slowly.
    armorFlat: 3,
    shield: 0,
    shieldMax: 0,
    cap: 0,
    capMax: 0,
    capRegen: 0,
    flags: { persistent: true },
    data: stampPackagedProp({
      scenarioActorId: 'evidence_spindle_47a',
      scenarioRole: 'tether_payload',
      assetRef: 'asset.slice.47a_spindle',
      tetherPayload: true,
      objectiveValue: 1,
      falseMassKg: 960,
      manifestMassKg: 480,
      // The evidence spindle is the isolated exception: its authored false-mass anomaly preserves
      // 47-A's overload telemetry without making ordinary action_attach targets breakable.
      masslineBreakPolicy: 'extreme_overload',
      derived: { damageReductionMult: 1 },
      combatProfileId: 'combat_profile_tether_payload',
    }),
    physicsBody: {
      schemaVersion: 1,
      radius: 10,
      mass: 960,
      // A field moves loose freight by its size, as if it weighed nothing, so two scavengers' plows threw these
      // 960 tons at 220 a second. This leaves the share a 960-ton ship feels. It drifts, and a tug can hold it.
      fieldResponseMult: 0.04,
      inertiaY: 1200,
      dynamic: true,
      ccd: true,
      material: 'sensor',
      attachmentPoints: { massline: { x: 0, y: 0, z: 0 } },
      revision: 0,
    },
  };
}

// The replay's first burst crosses this point before the starter belt.
// A distant target can be occluded by the seeded field. Only fixtures
// request a dummy. The ordinary Cold Start uses the scenario cast below.
export function spawn47aTargetDummy(spawn) {
  const target = spawn(makeShipEntitySpec('ship_wasp', {
    team: 1, factionId: 'faction_reavers', pos: { x: 270, z: -58 },
    rot: Math.PI, ai: { role: 'target_dummy' },
  }));
  target.radius = Math.max(target.radius || 0, 44);
  target.flags = { ...target.flags, persistent: true };
  return target;
}

export function spawn47aOpeningScene({ state, helpers, spawn = null, includeTargetDummy = false, liveColdStartSafe = false } = {}) {
  const spawnEntity = spawn || (helpers && helpers.spawnEntity);
  if (typeof spawnEntity !== 'function') {
    throw new Error('47-A opening scene requires a spawnEntity helper');
  }
  const spawned = {};
  // The deterministic 47-A harness keeps the can at (92, 0). The live new game must not: there the
  // ship drifts toward the marked rock at the first frame, and a 960 t can 92 WU ahead on that line
  // rode the nose for ~12 s (~390 contacts; owner 2026-11-19 "objects stuck to my ship"). Live, the
  // can sits at the marked rock it is recovered from, on the near side, clear of the rock's body.
  const spindlePos = liveColdStartSafe ? (liveSpindleSeat(state) || { x: 92, z: 0 }) : { x: 92, z: 0 };
  spawned.spindle = spawnEntity(makeEvidenceSpindleSpec({ pos: spindlePos, rot: 0 }));
  if (includeTargetDummy) spawned.targetDummy = spawn47aTargetDummy(spawnEntity);
  Object.assign(spawned, spawn47aScenarioCast({ state, spawn: spawnEntity, liveColdStartSafe }));
  return spawned;
}

export function spawn47aScenarioCast(simOrOptions) {
  const state = simOrOptions && simOrOptions.state;
  const spawnEntity = resolveSpawnEntity(simOrOptions);
  const liveColdStartSafe = !!(simOrOptions && simOrOptions.liveColdStartSafe);
  if (typeof spawnEntity !== 'function') {
    throw new Error('47-A scenario cast requires a spawn function');
  }
  const result = {};

  const carrier = spawnEntity(makePassiveScenarioSpec({
    type: 'wreck',
    actorId: 'carrier_wreck_bourse',
    role: 'arena_landmark',
    assetRef: 'asset.slice.bourse_carrier_wreck',
    pos: { x: 340, z: 220 },
    rot: -0.22,
    radius: 92,
    mass: 9000,
    hull: 2200,
    // radius 92 exceeds the FIXED_BODY_RADIUS_THRESHOLD default — the hulk's authored mass and
    // majorDebris drift are the authored intent, so the dynamic override rides the body spec
    // rather than fighting the size heuristic.
    physicsBody: { dynamic: true, mass: 9000 },
    data: {
      majorDebris: true,
      cameraAnchor: true,
      hazardState: 'stable',
    },
  }));
  carrier.flags = Object.assign({}, carrier.flags, { persistent: true });
  result.carrier = carrier;

  const interceptor = spawnEntity(makeShipEntitySpec('ship_wasp', {
    team: 1,
    factionId: 'faction_reavers',
    fittings: fittingsFromDefaultModules('ship_wasp', ['wpn_pulse_laser_s']),
    // Keep the deterministic harness interceptor clear of the harasser-to-player firing lane.
    // The public live route replaces this with the authored cold-start holding position below.
    pos: { x: 560, z: 260 },
    rot: Math.PI,
    ai: { role: '47a_interceptor', dormantUntilBeat: 'scavenger_arrival' },
  }));
  markScenarioActor(interceptor, {
    actorId: 'scavenger_interceptor',
    role: 'enemy_light_intercept',
    assetRef: 'enemy_reaver_interceptor',
    extraData: { tacticRole: 'interceptor_flyby' },
  });
  configure47aTacticalAI(interceptor, {
    squadId: '47a_scavenger_wing',
    doctrine: 'scavenger',
    preferredRole: 'interceptor',
    capabilities: ['drive', 'sensor', 'weapon', 'ranged', 'screen', 'counter_tether_overload'],
    combatDoctrineId: CombatDoctrineId.INTERCEPTOR_FLYBY,
  });
  if (state && state.playerId && !liveColdStartSafe) {
    interceptor.data.combat = Object.assign({}, interceptor.data.combat, { targetId: state.playerId });
  }
  if (liveColdStartSafe) markLiveColdStartDormant(interceptor, {
    activationBeat: 'scavenger_arrival',
    holdingPos: { x: 1760, z: 260 },
  });
  result.interceptor = interceptor;

  const harasser = spawnEntity(makeShipEntitySpec('ship_wasp', {
    team: 1,
    factionId: 'faction_reavers',
    fittings: fittingsFromDefaultModules('ship_wasp', ['wpn_pulse_laser_s']),
    // The deterministic harness keeps this angle clear of its large target dummy so proof shots
    // exercise real hostile damage instead of being swallowed as rejected friendly fire.
    pos: { x: 650, z: 300 },
    rot: Math.PI,
    ai: { role: '47a_harasser', dormantUntilBeat: 'scavenger_arrival' },
  }));
  markScenarioActor(harasser, {
    actorId: 'scavenger_harasser',
    role: 'enemy_light_harass',
    assetRef: 'enemy_reaver_skirmisher',
    extraData: { tacticRole: 'standoff_focus' },
  });
  configure47aTacticalAI(harasser, {
    squadId: '47a_scavenger_wing',
    doctrine: 'scavenger',
    preferredRole: 'support',
    capabilities: ['drive', 'sensor', 'weapon', 'ranged', 'screen', 'counter_tether_cut'],
  });
  if (state && state.playerId && !liveColdStartSafe) {
    harasser.data.combat = Object.assign({}, harasser.data.combat, { targetId: state.playerId });
  }
  if (liveColdStartSafe) markLiveColdStartDormant(harasser, { activationBeat: 'scavenger_arrival', holdingPos: { x: 1900, z: 760 } });
  result.harasser = harasser;

  const thief = spawnEntity(makeShipEntitySpec('ship_mule', {
    team: 1,
    factionId: 'faction_reavers',
    fittings: fittingsFromDefaultModules('ship_mule', ['wpn_pulse_laser_s']),
    pos: { x: 780, z: -145 },
    rot: Math.PI,
    ai: { role: '47a_thief', dormantUntilBeat: 'scavenger_arrival' },
  }));
  markScenarioActor(thief, {
    actorId: 'scavenger_thief',
    role: 'enemy_light_steal',
    assetRef: 'enemy_reaver_tug',
    extraData: { tacticRole: 'screen_tug_steal' },
  });
  configure47aTacticalAI(thief, {
    squadId: '47a_scavenger_wing',
    doctrine: 'scavenger',
    preferredRole: 'tug',
    capabilities: ['drive', 'sensor', 'weapon', 'tether', 'tug', 'steal', 'screen', 'counter_tether_overload'],
  });
  if (liveColdStartSafe) markLiveColdStartDormant(thief, { activationBeat: 'scavenger_arrival', holdingPos: { x: 2040, z: 520 } });
  result.thief = thief;

  const recoveryTug = spawnEntity(makeShipEntitySpec('ship_mule', {
    team: 2,
    factionId: 'faction_scn',
    fittings: fittingsFromDefaultModules('ship_mule', ['wpn_pulse_laser_s']),
    pos: { x: 500, z: -100 },
    rot: -0.35,
    ai: { role: '47a_recovery_tug', dormantUntilBeat: 'recovery_tug' },
  }));
  markScenarioActor(recoveryTug, {
    actorId: 'official_recovery_tug',
    role: 'faction_pressure_tug',
    assetRef: 'asset.slice.meridian_recovery_tug',
    extraData: { tacticRole: 'contain_and_disable' },
  });
  configure47aTacticalAI(recoveryTug, {
    squadId: '47a_recovery_tug',
    doctrine: 'official',
    preferredRole: 'tug',
    capabilities: ['drive', 'sensor', 'weapon', 'tether', 'tug', 'ranged', 'disable', 'counter_tether_cut'],
  });
  if (liveColdStartSafe) markLiveColdStartDormant(recoveryTug, { activationBeat: 'recovery_tug', holdingPos: { x: 2140, z: -640 } });
  result.recoveryTug = recoveryTug;

  result.civilianPod = spawnEntity(makePassiveScenarioSpec({
    type: 'payload',
    actorId: 'civilian_pod',
    role: 'narrative_priority_conflict',
    assetRef: 'asset.slice.civilian_pod',
    pos: { x: -180, z: 160 },
    radius: 8,
    mass: 120,
    hull: 80,
    data: {
      tetherPayload: true,
      distressBeacon: true,
      rescuePriority: true,
    },
  }));

  result.handoffBeacon = spawnEntity(makePassiveScenarioSpec({
    type: 'beacon',
    actorId: 'kessler_handoff_beacon',
    role: 'covert_handoff_zone',
    assetRef: 'asset.slice.kessler_handoff_beacon',
    pos: { x: 282, z: -198 },
    radius: 80,
    mass: 1,
    hull: 1,
    // The handoff zone is a scripted marker, not a physical body (D186): an unowned body spec
    // defaults to a dynamic ball with real contacts, and the 1-mass zone was shoved to double
    // digit WU/s before the player's first input. physicsBody: false keeps its pose authored.
    physicsBody: false,
    data: {
      handoffZone: true,
      contactActorId: 'contact_kessler',
    },
  }));

  return result;
}

export function configure47aTacticalAI(entity, {
  squadId,
  doctrine,
  preferredRole,
  capabilities,
  combatDoctrineId: authoredCombatDoctrineId = null,
}) {
  const combatDoctrineId = authoredCombatDoctrineId || (preferredRole === 'tug'
    ? CombatDoctrineId.TETHER_CONTROL_RAIDER
    : preferredRole === 'interceptor'
      ? CombatDoctrineId.INTERCEPTOR_FLYBY
      : CombatDoctrineId.RANGED_DISENGAGER);
  entity.data = entity.data || {};
  entity.data.ai = Object.assign({}, entity.data.ai, {
    passive: true,
    squadId,
    doctrine,
    preferredRole,
    capabilities,
    sensorRange: 1800,
    formation: doctrine === 'official' ? 'line' : 'wedge',
    combatDoctrineId,
    motive: preferredRole === 'tug' ? 'recover_evidence_spindle'
      : preferredRole === 'interceptor' ? 'break_claim_screen'
        : 'screen_recovery_claim',
    engagementTrigger: 'scenario_gate_pending',
    zoneId: 'zone_47a_wreck_field',
    approachTelegraph: combatDoctrineId === CombatDoctrineId.TETHER_CONTROL_RAIDER ? 'attach_spool' : 'weapon_charge',
    noFireResponseWindowS: 1,
  });
}

function makePassiveScenarioSpec({ type, actorId, role, assetRef, pos, rot = 0, radius, mass, hull, data = {}, physicsBody = null }) {
  return {
    type,
    alive: true,
    collides: false,
    radius,
    mass,
    physicsBody,
    pos,
    rot,
    vel: { x: 0, z: 0 },
    angVel: 0,
    team: 0,
    factionId: type === 'wreck' ? null : 'faction_free',
    hull,
    hullMax: hull,
    armorHp: 0,
    armorMax: 0,
    armorFlat: 0,
    shield: 0,
    shieldMax: 0,
    cap: 0,
    capMax: 0,
    capRegen: 0,
    flags: { persistent: true },
    data: stampPackagedProp(Object.assign({
      scenarioActorId: actorId,
      scenarioRole: role,
      assetRef,
    }, data)),
  };
}

function markScenarioActor(entity, { actorId, role, assetRef, extraData = {} }) {
  entity.flags = Object.assign({}, entity.flags, { persistent: true });
  entity.data = Object.assign({}, entity.data, extraData, {
    scenarioActorId: actorId,
    scenarioRole: role,
    assetRef,
  });
}

function markLiveColdStartDormant(entity, { activationBeat, holdingPos }) {
  if (!entity) return entity;
  const data = entity.data || (entity.data = {});
  const ai = data.ai || (data.ai = {});
  ai.liveColdStartSafe = true;
  ai.dormantUntilBeat = activationBeat || ai.dormantUntilBeat || null;
  ai.activationTeam = entity.team;
  ai.activationFactionId = entity.factionId || null;
  ai.passive = true;
  data.combat = Object.assign({}, data.combat, { targetId: null, lockTarget: null, lockProgress: 0 });
  data.intent = null;
  entity.team = 0;
  entity.factionId = 'faction_free';
  if (holdingPos && Number.isFinite(holdingPos.x) && Number.isFinite(holdingPos.z)) {
    entity.pos.x = holdingPos.x;
    entity.pos.z = holdingPos.z;
    if (entity.prevPos && typeof entity.prevPos.copy === 'function') {
      entity.prevPos.copy(entity.pos);
    } else if (entity.prevPos) {
      entity.prevPos.x = holdingPos.x;
      entity.prevPos.z = holdingPos.z;
    }
  }
  return entity;
}

function resolveSpawnEntity(source) {
  if (!source) return null;
  if (typeof source.spawn === 'function') return (spec) => source.spawn(spec);
  if (typeof source.spawnEntity === 'function') return (spec) => source.spawnEntity(spec);
  if (source.helpers && typeof source.helpers.spawnEntity === 'function') {
    return (spec) => source.helpers.spawnEntity(spec);
  }
  return null;
}
