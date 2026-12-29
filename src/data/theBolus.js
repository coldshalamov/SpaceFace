// The Bolus — interior sector data. Pure. No sectors.js import. No Math.random.
// Layout, cone, iris, and latch rules are the single source for the spawner and the test.

import { hash32, mulberry32 } from '../core/rng.js';

export const BOLUS_SECTOR_ID = 'sector_the_bolus';
export const BOLUS_STATION_ID = 'station_bolus_rib';
export const BOLUS_MAP = Object.freeze({ x: 2, y: 10 });
export const BOLUS_WORLD_RADIUS = 3200;

export const BOLUS_PALETTE = Object.freeze({
  key: 0xffc4b0,
  rim: 0x7a3040,
  fill: 0xc49890,
  ambient: 0x684844,
  fog: 0x14060a,
  fogDensity: 0.0022,
  nebulaTint: 0x2a0810,
  dust: 0x8a4038,
});

export const BOLUS_CONE_RANGE = 280;
export const BOLUS_CONE_COS = Math.cos((18 * Math.PI) / 180);
export const BOLUS_IRIS_PERIOD = 20;
export const BOLUS_IRIS_OPEN_AT = 2;
export const BOLUS_IRIS_WINDOW = 6;
export const BOLUS_ACID_X0 = 200;
export const BOLUS_ACID_X1 = 700;
export const BOLUS_WALL_X = -700;
export const BOLUS_WALL_START_Z = -2000;
export const BOLUS_WALL_END_Z = 1400;

export const BOLUS_CHARON_GATE_POS = Object.freeze({ x: -40, z: 2970 });
export const BOLUS_ASHFALL_GATE_POS = Object.freeze({ x: -4034, z: -2017 });
export const BOLUS_MOUTH_POS = Object.freeze({ x: 0, z: -2624 });
export const BOLUS_COUGH_POS = Object.freeze({ x: 2347, z: 1173 });

// The middle pair brings the pilot past the hauler, then through the open
// iris. The crossing beyond it skirts the Hold, with room to stop and mend
// at either end of the acid strip without sitting in the acid.
export const BOLUS_ROPE_KNOTS = Object.freeze([
  { x: 0, z: -1980 }, { x: -32, z: -1030 },
  { x: 125, z: -456 }, { x: -86, z: 532 },
  { x: 845, z: 1374 }, { x: 1730, z: 1320 },
].map(Object.freeze));

export const BOLUS_LATCHES = Object.freeze({
  nerve: Object.freeze({ seconds: 3, flag: 'bolus:sampled', cargo: 'cmdty_live_specimen', qty: 1, exposure: 0.08, toast: 'The cord gives. Concord will call it a specimen.' }),
  valve: Object.freeze({ seconds: 1.2, flagPrefix: 'bolus:valve:', event: 'suture', toast: 'The lip keeps the stitch.' }),
  bezoar: Object.freeze({ seconds: 1, flagPrefix: 'bolus:bezoar:', cargo: 'cmdty_crystal_lumin', qty: 1, toast: 'Grit. The gut would not keep it.' }),
  blister: Object.freeze({ seconds: 2, flag: 'bolus:blister', cargo: 'cmdty_medical', qty: 1, toast: 'The blister drinks clean. A dressing, still warm.' }),
  cyst: Object.freeze({ seconds: 1.2, flag: 'bolus:cyst', cargo: 'cmdty_crystal_lumin', qty: 1, toast: 'The cyst gives up a stone and stays on the line.' }),
  polyp: Object.freeze({ seconds: 3, flag: 'bolus:polyp', cargo: 'cmdty_medical', qty: 1, exposure: 0.05, toast: 'The polyp pays a dressing. The hull keeps a little of it.' }),
  concretion: Object.freeze({ seconds: 1, flag: 'bolus:concretion', cargo: 'cmdty_crystal_lumin', qty: 1, toast: 'A pebble comes off the scrap. The heap stays.' }),
  papilla: Object.freeze({ seconds: 1, flag: 'bolus:papilla', toast: 'The tooth goes sour. It still lies.' }),
  hush: Object.freeze({ seconds: 2, until: 'bolus:hushUntil', dur: 12, toast: 'The slab holds. Twelve seconds of quiet.' }),
  spur: Object.freeze({ seconds: 0.8, until: 'bolus:spurUntil', dur: 6, toast: 'The nearby drums go deaf to thrust.' }),
  frenum: Object.freeze({ seconds: 1, until: 'bolus:frenumUntil', dur: 12, toast: 'The mouth only points. It does not snatch.' }),
  comb: Object.freeze({ seconds: 1.5, until: 'bolus:acidQuietUntil', dur: 8, toast: 'The trench stops biting. It does not stop watching.' }),
  pleat: Object.freeze({ seconds: 0.5, until: 'bolus:pleatUntil', dur: 9, event: 'pleat', toast: 'The pleat coughs you up-tract.' }),
  scale: Object.freeze({ seconds: 1.5, flag: 'bolus:haulerRead', toast: 'A hauler. It is not done digesting.' }),
  pearl: Object.freeze({ seconds: 2.5, flag: 'bolus:pearl', cargo: 'cmdty_medical', qty: 1, toast: 'A clean hull. The pearl opens.' }),
});

const LABELS = Object.freeze({
  bolus_knob: 'Cartilage Knob',
  bolus_tendon: 'Tract Tendon',
  bolus_tooth: 'False Tooth',
  bolus_tendril: 'Filament Curtain',
  bolus_lantern: 'Gall Lantern',
  bolus_fingerling: 'Fingerling',
  bolus_louse: 'Coin-Louse',
  bolus_drum: 'Blind Drum',
  bolus_valve: 'Valve Lip',
  bolus_suture: 'White Suture',
  bolus_glove: 'Glove-Tick',
  bolus_hauler: 'Digesting Hauler',
  bolus_rib: 'Loose Rib',
  bolus_bezoar: 'Bezoar',
  bolus_mite: 'Line Mite',
  bolus_nerve: 'Nerve Cord',
  bolus_ring: 'Stitch-Ring',
  bolus_hairball: 'Hairball',
  bolus_baleen: 'Baleen Toll',
  bolus_floater: 'Gall Sac',
  bolus_blister: 'Gall Blister',
  bolus_cyst: 'Milk Cyst',
  bolus_polyp: 'Polyp',
  bolus_concretion: 'Cough Concretion',
  bolus_papilla: 'Sour Papilla',
  bolus_hush: 'Iris Pin',
  bolus_spur: 'Drum Spur',
  bolus_frenum: 'Mouth Frenum',
  bolus_comb: 'Filter Comb',
  bolus_uvula: 'Road Uvula',
  bolus_crook: 'Louse Crook',
  bolus_pleat: 'Tract Pleat',
  bolus_lip: 'Cough Lip',
  bolus_scale: 'Hull Scale',
  bolus_pearl: 'Gall Pearl',
  bolus_mote: 'Lumen Mote',
});

export function bolusInCone(px, pz, rot, tx, tz, range = BOLUS_CONE_RANGE, cosMin = BOLUS_CONE_COS) {
  const dx = tx - px;
  const dz = tz - pz;
  const dist = Math.hypot(dx, dz);
  if (!(dist > 0) || dist > range) return false;
  const fx = Math.cos(rot);
  const fz = Math.sin(rot);
  return (dx * fx + dz * fz) / dist >= cosMin;
}

export function bolusIrisOpen(simTime, period = BOLUS_IRIS_PERIOD, openAt = BOLUS_IRIS_OPEN_AT, window = BOLUS_IRIS_WINDOW) {
  const t = Number(simTime) || 0;
  const span = period > 0 ? period : 20;
  const m = ((t % span) + span) % span;
  return m >= openAt && m < openAt + window;
}

/** 0 shut, 1 open. Samples stay 0 / 1 / 0 at t = 0 / 3 / 8. */
export function bolusIrisOpenAmount(simTime) {
  return bolusIrisOpen(simTime) ? 1 : 0;
}

export function bolusResolvedSpec(spec, flags) {
  if (spec && spec.role === 'valve' && flags && flags[`bolus:valve:${spec.key}`]) {
    return {
      ...spec,
      role: 'suture',
      speciesId: 'bolus_suture',
      name: LABELS.bolus_suture,
      dynamic: false,
      mass: 2400,
    };
  }
  return spec;
}

/** One-shot latch commit. Mutates flags. Returns null when the hold is short or already spent. */
export function commitBolusLatch(flags, role, key, held, simTime) {
  const rule = BOLUS_LATCHES[role];
  if (!rule || !(held >= rule.seconds)) return null;
  const flag = rule.flag || (rule.flagPrefix ? `${rule.flagPrefix}${key}` : null);
  if (flag && flags[flag]) return null;
  if (rule.until) {
    const until = Number(flags[rule.until]) || 0;
    if (until > simTime) return null;
  }
  if (flag) flags[flag] = true;
  if (rule.until) flags[rule.until] = simTime + rule.dur;
  return {
    cargo: rule.cargo || null,
    qty: rule.qty || 0,
    exposure: rule.exposure || 0,
    toast: rule.toast || null,
    event: rule.event || null,
  };
}

function body(role, speciesId, x, z, extra) {
  const dynamic = !!(extra && extra.dynamic);
  return {
    key: (extra && extra.key) || role,
    role,
    speciesId,
    name: (extra && extra.name) || LABELS[speciesId] || role,
    x,
    z,
    dynamic,
    mass: extra && extra.mass != null ? extra.mass : (dynamic ? 140 : 2400),
    radius: extra && extra.radius != null ? extra.radius : (dynamic ? 12 : 22),
    rot: extra && extra.rot ? extra.rot : 0,
    phase: extra && extra.phase ? extra.phase : 0,
  };
}

export function planBolusLayout(seed) {
  const rng = mulberry32(hash32(seed == null ? 1 : seed, BOLUS_SECTOR_ID, 'bolus-layout'));
  const bezoarMass = [0, 1, 2, 3].map(() => 80 + Math.floor(rng() * 161));
  const drumRot = [0, 1, 2, 3].map(() => rng() * Math.PI * 2);
  // Two shoals leave a central run for the pilot. Preserve both seed draws
  // per fish so the timing of the other moving inhabitants stays the same.
  const fingerOff = Array.from({ length: 8 }, (_, i) => {
    const row = Math.floor(i / 2) - 1.5;
    const side = i % 2 ? 1 : -1;
    return { x: side * (58 + Math.abs(row) * 6) + (rng() - 0.5) * 7,
      z: row * 37 + (rng() - 0.5) * 7 };
  });
  const floaterPhase = [0, 1, 2, 3, 4, 5].map(() => rng() * Math.PI * 2);
  const lousePhase = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map(() => rng() * Math.PI * 2);
  const out = [];

  for (let i = 0; i < 14; i++) {
    const z = BOLUS_WALL_START_Z + i * ((BOLUS_WALL_END_Z - BOLUS_WALL_START_Z) / 13);
    out.push(body('knob', 'bolus_knob', BOLUS_WALL_X, Math.round(z), { key: `bolus_knob_${i}`, radius: 22 }));
  }
  out.push(body('tendon', 'bolus_tendon', BOLUS_WALL_X, -40, { key: 'bolus_tendon', radius: 24 }));
  out.push(body('tooth', 'bolus_tooth', -180, -220, { key: 'bolus_tooth', radius: 22 }));
  out.push(body('baleen', 'bolus_baleen', BOLUS_WALL_X, -1600, { key: 'bolus_baleen', radius: 28 }));
  out.push(body('nerve', 'bolus_nerve', BOLUS_WALL_X, 1050, { key: 'bolus_nerve', radius: 20 }));
  out.push(body('ring', 'bolus_ring', BOLUS_WALL_X, 260, { key: 'bolus_ring', radius: 26 }));
  out.push(body('hairball', 'bolus_hairball', 1900, 860, { key: 'bolus_hairball', radius: 36 }));
  out.push(body('hauler', 'bolus_hauler', -80, -500, { key: 'bolus_hauler', radius: 48, mass: 4000 }));
  out.push(body('rib', 'bolus_rib', -20, -460, { key: 'bolus_rib', dynamic: true, mass: 200, radius: 16 }));

  const valves = [[-480, -1100], [-480, 20], [-480, 780]];
  for (let i = 0; i < valves.length; i++) {
    out.push(body('valve', 'bolus_valve', valves[i][0], valves[i][1], { key: `bolus_valve_${i}`, radius: 24 }));
  }
  const lanterns = [-1800, -1200, -600, 0, 600];
  for (let i = 0; i < lanterns.length; i++) {
    out.push(body('lantern', 'bolus_lantern', -560, lanterns[i], { key: `bolus_lantern_${i}`, radius: 14 }));
  }
  const tendrils = [[-360, -1700], [-280, -1300], [-200, -900], [-320, -500], [-240, -100], [-300, 300], [-220, 700], [-340, 1100]];
  for (let i = 0; i < tendrils.length; i++) {
    out.push(body('tendril', 'bolus_tendril', tendrils[i][0], tendrils[i][1], { key: `bolus_tendril_${i}`, radius: 26 }));
  }
  const drums = [[300, -800], [500, -200], [400, 300], [600, 900]];
  for (let i = 0; i < drums.length; i++) {
    out.push(body('drum', 'bolus_drum', drums[i][0], drums[i][1], {
      key: `bolus_drum_${i}`, dynamic: true, mass: 140, radius: 16, rot: drumRot[i],
    }));
  }
  const bezoars = [[250, -1400], [550, 100], [350, 700], [450, -400]];
  for (let i = 0; i < bezoars.length; i++) {
    out.push(body('bezoar', 'bolus_bezoar', bezoars[i][0], bezoars[i][1], {
      key: `bolus_bezoar_${i}`, dynamic: true, mass: bezoarMass[i], radius: 14,
    }));
  }
  for (let i = 0; i < fingerOff.length; i++) {
    out.push(body('fingerling', 'bolus_fingerling', Math.round(-560 + fingerOff[i].x), Math.round(-400 + fingerOff[i].z), {
      key: `bolus_fingerling_${i}`, dynamic: true, mass: 40, radius: 8,
    }));
  }
  // One louse starts in reach of the Crook. Leave the Uvula crossing open.
  const lice = [[-200, -1500], [80, -1100], [520, -900], [-100, -600], [300, -300], [120, 200], [640, 500], [-104, 713], [400, 1200], [344, -1730]];
  for (let i = 0; i < lice.length; i++) {
    out.push(body('louse', 'bolus_louse', lice[i][0], lice[i][1], {
      key: `bolus_louse_${i}`, dynamic: true, mass: 30, radius: 8, phase: lousePhase[i], rot: lousePhase[i],
    }));
  }
  const mites = [[280, -1000], [420, -500], [610, -100], [330, 200], [540, 600], [250, 1000]];
  for (let i = 0; i < mites.length; i++) {
    out.push(body('mite', 'bolus_mite', mites[i][0], mites[i][1], {
      key: `bolus_mite_${i}`, dynamic: true, mass: 20, radius: 6,
    }));
  }
  const floaters = [[-120, -1400], [136, -834], [-60, -200], [80, 400], [-140, 800], [20, 1300]];
  for (let i = 0; i < floaters.length; i++) {
    out.push(body('floater', 'bolus_floater', floaters[i][0], floaters[i][1], {
      key: `bolus_floater_${i}`, dynamic: true, mass: 60, radius: 18, phase: floaterPhase[i],
    }));
  }
  out.push(body('glove', 'bolus_glove', -200, -2400, { key: 'bolus_glove', dynamic: true, mass: 800, radius: 20 }));

  out.push(body('blister', 'bolus_blister', -840, -1280, { key: 'bolus_blister' }));
  out.push(body('cyst', 'bolus_cyst', -860, -240, { key: 'bolus_cyst', dynamic: true, mass: 100, radius: 14 }));
  out.push(body('polyp', 'bolus_polyp', -300, 160, { key: 'bolus_polyp' }));
  out.push(body('concretion', 'bolus_concretion', 1800, 722, { key: 'bolus_concretion', dynamic: true, mass: 120, radius: 12 }));
  out.push(body('papilla', 'bolus_papilla', 40, 520, { key: 'bolus_papilla' }));
  out.push(body('hush', 'bolus_hush', -560, 400, { key: 'bolus_hush', mass: 2600 }));
  out.push(body('spur', 'bolus_spur', 640, 80, { key: 'bolus_spur' }));
  out.push(body('frenum', 'bolus_frenum', -240, -2300, { key: 'bolus_frenum' }));
  out.push(body('comb', 'bolus_comb', 980, 640, { key: 'bolus_comb' }));
  // The Line can stay attached all the way to the gap below the nerve.
  out.push(body('uvula', 'bolus_uvula', -370, 896, { key: 'bolus_uvula' }));
  out.push(body('crook', 'bolus_crook', 480, -1680, { key: 'bolus_crook' }));
  out.push(body('pleat', 'bolus_pleat', -240, 1280, { key: 'bolus_pleat', mass: 2800 }));
  out.push(body('lantern', 'bolus_lantern', -180, -2460, { key: 'bolus_lantern_mouth_0', radius: 14 }));
  out.push(body('lantern', 'bolus_lantern', -96, -2510, { key: 'bolus_lantern_mouth_1', radius: 16 }));
  out.push(body('lantern', 'bolus_lantern', 160, -2420, { key: 'bolus_lantern_mouth_2', radius: 14 }));
  // A loaded swing off the far edge of the trench protects a pilot from
  // acid, then releases toward either the Hold or the last two rope knots.
  out.push(body('lip', 'bolus_lip', 748, 1120, { key: 'bolus_lip', radius: 26, mass: 2600 }));
  out.push(body('scale', 'bolus_scale', -140, -540, { key: 'bolus_scale', radius: 18 }));
  out.push(body('pearl', 'bolus_pearl', -554, 1268, { key: 'bolus_pearl', radius: 16 }));
  const motes = [[260, -200], [480, 80], [360, 420], [620, -480]];
  for (let i = 0; i < motes.length; i++) {
    out.push(body('mote', 'bolus_mote', motes[i][0], motes[i][1], {
      key: `bolus_mote_${i}`, dynamic: true, mass: 15, radius: 5,
    }));
  }
  return out;
}

export function bolusSectorCard() {
  return {
    id: BOLUS_SECTOR_ID,
    name: 'The Bolus',
    tier: 4,
    security: 0.08,
    charted: false,
    factionId: 'faction_free',
    industries: { research: true },
    position: { x: BOLUS_MAP.x, y: BOLUS_MAP.y },
    worldRadius: BOLUS_WORLD_RADIUS,
    interiorHost: true,
    trafficPerMin: 0,
    enemyDensity: 0,
    enemyLevel: [1, 1],
    neighbors: ['sector_charon_expanse', 'sector_ashfall_reach'],
    stations: [
      {
        id: BOLUS_STATION_ID,
        name: 'The Swallowed Rib',
        type: 'research',
        factionId: 'faction_free',
        size: 'S',
        archetypeGlb: 'place_station_research',
        services: ['repair', 'refuel'],
        chartNote: 'Concord files this volume as Lane Contamination. Pilots who come back say Gullet. The machine still sells a patch.',
      },
    ],
    fields: [
      { id: 'f_bolus_grit', type: 'ast_rare_exotic', countWeight: 0, count: 0, center: { x: 420, z: -40 } },
    ],
    hazards: [],
    pois: [
      {
        id: 'poi_bolus_charon_buoy',
        type: 'beacon',
        name: 'Swallowed Charon Buoy',
        pos: { x: -1100, z: -1700 },
        scannerSignalKind: 'anomaly',
        // ATTENTION S-15 — the gut's only signpost gets its provenance on the record.
        discoveryPlate: {
          title: 'Swallowed Charon Buoy',
          body: 'A Charon customs buoy swallowed with the last intake convoy — the casing is acid-etched, the beacon cell still answers on schedule. It reports a lane position inside nothing the chart admits exists. The Rib reads it as proof the gut keeps what it takes.',
        },
      },
      // ATTENTION S-15 — what the Cough keeps: a swallowed hauler whose manifest outlived
      // its crew, and the watch buoy the Rib keeps lit off its own berth.
      {
        id: 'poi_bolus_manifest',
        type: 'derelict',
        name: 'The Last Manifest',
        pos: { x: 1700, z: 820 },
        landmarkGlb: 'place_dead_hulk',
        visualRadius: 22,
        discoveryPlate: {
          title: 'The Last Manifest',
          body: 'A Meridian hauler swallowed whole and coughed up against the far lip — holds intact, manifest sealed. It lists foreman Ila Vess and crew of six, cargo: seed stock and surgical steel. The Rib\u2019s log says the gut kept it eleven years and decided against digestion. The crew are filed as the manifest\u2019s last entry.',
        },
      },
      {
        id: 'poi_bolus_rib_watch',
        type: 'beacon',
        name: 'Rib Watch Buoy',
        pos: { x: -880, z: -780 },
        landmarkGlb: 'place_nav_buoy',
        visualRadius: 10,
        discoveryPlate: {
          title: 'Rib Watch Buoy',
          body: 'The Swallowed Rib\u2019s watch buoy, moored off the berth so the throat can\u2019t close between the station and its own lamp. Station log, shift three: WATCH LIVE. THROAT QUIET. The buoy\u2019s keeper initials it every watch — the only signature in the gut the station insists on.',
        },
      },
    ],
  };
}

export const BOLUS_ANCHORS = Object.freeze({
  [BOLUS_SECTOR_ID]: Object.freeze({
    stations: Object.freeze([
      Object.freeze({ id: BOLUS_STATION_ID, pos: Object.freeze({ x: -980, z: -900 }), archetypeGlb: 'place_station_research' }),
    ]),
    gates: Object.freeze([
      Object.freeze({ to: 'sector_charon_expanse', pos: Object.freeze({ x: BOLUS_MOUTH_POS.x, z: BOLUS_MOUTH_POS.z }) }),
      Object.freeze({ to: 'sector_ashfall_reach', pos: Object.freeze({ x: BOLUS_COUGH_POS.x, z: BOLUS_COUGH_POS.z }) }),
    ]),
    fields: Object.freeze([
      Object.freeze({ id: 'f_bolus_grit', center: Object.freeze({ x: 420, z: -40 }), clusterRadius: 40 }),
    ]),
    pois: Object.freeze([
      Object.freeze({ id: 'poi_bolus_charon_buoy', pos: Object.freeze({ x: -1100, z: -1700 }) }),
      Object.freeze({ id: 'poi_bolus_manifest', pos: Object.freeze({ x: 1700, z: 820 }) }),
      Object.freeze({ id: 'poi_bolus_rib_watch', pos: Object.freeze({ x: -880, z: -780 }) }),
    ]),
  }),
});

export const BOLUS_ZONES = Object.freeze({
  [BOLUS_SECTOR_ID]: Object.freeze([
    Object.freeze({
      id: 'zone_bolus_wall',
      name: 'Cartilage Road',
      type: 'anomaly_deep',
      factionId: 'faction_free',
      reason: 'Ride the cilia. Turn between the last two wall knobs with a clean hull to open the Gall Pearl.',
      center: Object.freeze({ x: -700, z: -300 }),
      radius: 980,
    }),
    Object.freeze({
      id: 'zone_bolus_lumen',
      name: 'The Lumen',
      type: 'radiation_field',
      factionId: 'faction_free',
      reason: 'Swing from the Cough Lip to cross the acid. Stitch three valves to halve its bite.',
      center: Object.freeze({ x: 450, z: 0 }),
      radius: 1100,
    }),
    Object.freeze({
      id: 'zone_bolus_cough',
      name: 'The Cough',
      type: 'derelict_field',
      factionId: 'faction_free',
      reason: 'Find crystal behind the Last Manifest or tow the Loose Rib to the Ashfall gate.',
      center: Object.freeze({ x: 1800, z: 900 }),
      radius: 700,
    }),
    // ATTENTION S-15 — the fingerling nursery the play code already simulates
    // (bolusPlay nurseryX/-560, nurseryZ/-400); the chart just never named it.
    Object.freeze({
      id: 'zone_bolus_nursery',
      name: 'The Nursery',
      type: 'anomaly_deep',
      factionId: 'faction_free',
      reason: 'Coast between the schools. Hold one fingerling on the Line to draw them in, or boost to scatter them.',
      center: Object.freeze({ x: -560, z: -400 }),
      radius: 300,
    }),
  ]),
});

// The original Loose Rib, not a second actor. Coordinates are Bolus-local; native
// observation and legacy migration are deliberately distinct provenance values.
export const BOLUS_RIB_STATE = 'bolus:originalRib';
export function readBolusRibState(flags) {
  const r = flags?.[BOLUS_RIB_STATE];
  if (!r || r.version !== 1 || r.key !== 'bolus_rib') return null;
  if (r.status === 'lost') return { version: 1, key: 'bolus_rib', status: 'lost' };
  if (r.status !== 'present' || !['native', 'scalar', 'legacy-lodged'].includes(r.source)) return null;
  if (!['x', 'z', 'vx', 'vz', 'rot', 'spin', 'hull'].every(k => Number.isFinite(r[k]))
    || Math.abs(r.x) > 1e7 || Math.abs(r.z) > 1e7
    || Math.abs(r.vx) > 1e5 || Math.abs(r.vz) > 1e5
    || Math.abs(r.rot) > Math.PI + 1e-6 || Math.abs(r.spin) > 1e4
    || r.hull <= 0 || r.hull > 48) return null;
  return { version: 1, key: 'bolus_rib', status: 'present', source: r.source,
    x: r.x, z: r.z, vx: r.vx, vz: r.vz, rot: r.rot, spin: r.spin, hull: r.hull };
}

export function migrateBolusRibState(flags) {
  const saved = readBolusRibState(flags);
  if (saved || Object.hasOwn(flags, BOLUS_RIB_STATE)) return saved;
  if (flags['bolus:ribLodged'] !== true) return null;
  // Old saves retained only the historical stop-once flag. No observed pose can
  // be recovered. This deterministic authored fallback is migration, not evidence.
  return flags[BOLUS_RIB_STATE] = { version: 1, key: 'bolus_rib', status: 'present',
    source: 'legacy-lodged', x: BOLUS_COUGH_POS.x, z: BOLUS_COUGH_POS.z,
    vx: 0, vz: 0, rot: 0, spin: 0, hull: 48 };
}

// Only the five authored, non-driven loose specimens. Missing rows are old saves;
// invalid rows are quarantined individually, never treated as permission to mint.
export const BOLUS_SPECIMEN_KEYS = Object.freeze([
  'bolus_bezoar_0', 'bolus_bezoar_1', 'bolus_bezoar_2', 'bolus_bezoar_3', 'bolus_cyst',
]);
export const bolusSpecimenStateKey = key => `bolus:specimen:${key}`;
export function readBolusSpecimenState(flags, key) {
  if (!BOLUS_SPECIMEN_KEYS.includes(key) || !flags || !Object.hasOwn(flags, bolusSpecimenStateKey(key))) return null;
  const r = flags[bolusSpecimenStateKey(key)];
  if (!r || typeof r !== 'object' || Array.isArray(r)
    || !['version', 'key', 'status'].every(k => Object.hasOwn(r, k))
    || r.version !== 1 || r.key !== key) return null;
  if (r.status === 'lost' || r.status === 'unavailable') return { version: 1, key, status: r.status };
  if (r.status !== 'present' || !['source', 'x', 'z', 'vx', 'vz', 'rot', 'spin', 'hull'].every(k => Object.hasOwn(r, k))
    || !['native', 'scalar', 'authored'].includes(r.source)) return null;
  // Same finite pose envelope as the rib, without granting its legacy-lodged provenance.
  const pose = readBolusRibState({ [BOLUS_RIB_STATE]: { ...r, key: 'bolus_rib', source: r.source === 'authored' ? 'scalar' : r.source } });
  return pose ? { ...pose, key, source: r.source } : null;
}
