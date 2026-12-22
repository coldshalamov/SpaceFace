// One timetable for flight, chart and trade. All times are simulation seconds.
import { CAL_DAY_S, stationFirstWatchOffsetS } from './worldCalendar.js';

export const WORLD_EVENT_DAY_S = CAL_DAY_S;
export const WORLD_EVENT_SOON_S = 120;
export const WORLD_EVENT_BODY_CAP = 24;
export const WORLD_EVENT_SECTORS = Object.freeze([
  'sector_helios_prime', 'sector_ceres_belt', 'sector_vesta_forge', 'sector_io_reach',
]);

function freezeEvent(row) {
  if (row.anchor) Object.freeze(row.anchor);
  if (row.path) {
    row.path.forEach(Object.freeze);
    Object.freeze(row.path);
  }
  Object.freeze(row.chart);
  Object.freeze(row.shop);
  return Object.freeze(row);
}

export const WORLD_EVENTS = Object.freeze([
  {
    id: 'helios_candle_barge', sectorId: 'sector_helios_prime', name: 'Candle barge', view: 'behind',
    firstDay: 2, everyDays: 1, offsetS: 120,
    liveS: 215, announceS: 20, afterS: 300,
    anchor: null, path: [{ x: -820, z: 1000 }, { x: 1700, z: -100 }, { x: 1560, z: -740 }], speedWuS: 16,
    sender: 'Helios traffic', cue: 'world.toll',
    announce: 'Candle barge out of Coalition for the Array. All lanes hold still till it\'s by.',
    after: 'Barge is at the Array. Lanes are open.',
    chart: {
      soon: 'Candle barge · leaving Coalition', live: 'Candle barge · give way',
      after: 'Memorial Array · candles lit',
    },
    shop: { type: 'shortage', stationId: 'station_helios', commodityId: 'cmdty_textiles', durationS: 240 },
  },
  {
    id: 'helios_customs_comb', sectorId: 'sector_helios_prime', name: 'Customs comb', view: 'overhead',
    firstDay: 2, everyDays: 2, offsetS: 360,
    liveS: 150, announceS: 15, afterS: 300,
    anchor: null, path: [{ x: -2000, z: 1700 }, { x: 2000, z: 1700 }], speedWuS: 30,
    sender: 'Concord customs', cue: 'world.toll',
    announce: 'Customs line forming off the Ceres gate. Hold your course, open your hold.',
    after: 'Corridor\'s swept. Carry on.',
    chart: {
      soon: 'Customs line · forming', live: 'Customs line · sweeping',
      after: 'Customs Corridor · swept',
    },
    shop: { type: 'blockade', stationId: 'station_coalition', commodityId: 'cmdty_refined_metals', durationS: 480 },
  },
  {
    id: 'helios_spine_grab', sectorId: 'sector_helios_prime', name: 'Spine grab', view: 'behind',
    firstDay: 5, everyDays: 2, offsetS: 360,
    liveS: 150, announceS: 0, afterS: 300,
    anchor: { x: 180, z: 330 }, path: null, speedWuS: null,
    sender: 'Meridian hauler', cue: 'world.toll',
    announce: 'Reach on the spine. They cut my pods loose.',
    after: 'Spine\'s clear. Freight\'s short.',
    chart: {
      soon: null, live: 'Freight spine · Reach raid',
      after: 'Freight spine · freight short',
    },
    shop: { type: 'convoy_lost', stationId: 'station_coalition', commodityId: 'cmdty_food', durationS: 900 },
  },
  {
    id: 'ceres_long_change', sectorId: 'sector_ceres_belt', name: 'Long change', view: 'overhead',
    firstDay: 2, everyDays: 1, offsetS: stationFirstWatchOffsetS('station_ceres') - 45,
    liveS: 120, announceS: 15, afterS: 300,
    anchor: { x: 300, z: 2150 }, path: null, speedWuS: null,
    sender: 'Ceres refinery', cue: 'world.hooter',
    announce: 'Long change. Watch off the Mill, fresh watch at the turn.',
    after: 'Fresh watch on the Mill.',
    chart: {
      soon: 'The Mill · watch changing', live: 'The Mill · unwatched',
      after: 'The Mill · watched',
    },
    shop: { type: 'boom', stationId: 'station_ceres', commodityId: 'cmdty_ore_iron', durationS: 240 },
  },
  {
    id: 'ceres_rock_rain', sectorId: 'sector_ceres_belt', name: 'Rock rain', view: 'overhead',
    firstDay: 2, everyDays: 2, offsetS: 420,
    liveS: 120, announceS: 20, afterS: 300,
    anchor: null, path: [{ x: 3100, z: -1900 }, { x: 3100, z: 600 }], speedWuS: 50,
    sender: 'Ceres traffic', cue: 'world.hooter',
    announce: 'Rock rain over the Throughline. Loose stone, north to south.',
    after: 'Rain\'s past. Throughline\'s open.',
    chart: {
      soon: 'Throughline · rock rain coming', live: 'Throughline · rock rain',
      after: 'Throughline · stone loose',
    },
    shop: { type: 'convoy_lost', stationId: 'station_beltout', commodityId: 'cmdty_food', durationS: 600 },
  },
  {
    id: 'ceres_walkout', sectorId: 'sector_ceres_belt', name: 'Walkout', view: 'overhead',
    firstDay: 3, everyDays: 2, offsetS: 30,
    liveS: 180, announceS: 20, afterS: 300,
    anchor: { x: -1100, z: 620 }, path: null, speedWuS: null,
    sender: 'Ceres refinery', cue: 'world.hooter',
    announce: 'Refinery hands are walking. Cranes stop at the bell.',
    after: 'Hands are back. Cranes are turning.',
    chart: {
      soon: 'Ceres refinery · walkout called', live: 'Ceres refinery · picket',
      after: 'Ceres refinery · short of metal',
    },
    shop: { type: 'shortage', stationId: 'station_ceres', commodityId: 'cmdty_refined_metals', durationS: 900 },
  },
  {
    id: 'vesta_ingot_train', sectorId: 'sector_vesta_forge', name: 'Ingot train', view: 'behind',
    firstDay: 2, everyDays: 1, offsetS: 120,
    liveS: 220, announceS: 20, afterS: 300,
    anchor: null, path: [{ x: -480, z: 500 }, { x: 100, z: -200 }, { x: 0, z: -3300 }], speedWuS: 22,
    sender: 'Forge yard', cue: 'world.forgeBell',
    announce: 'Ingot train for Helios. Five sleds on the line. Give it room.',
    after: 'Train\'s through to Helios.',
    chart: {
      soon: 'Ingot train · forming', live: 'Ingot train · to Helios gate',
      after: 'Ingot train · through',
    },
    shop: { type: 'boom', stationId: 'station_coalition', commodityId: 'cmdty_refined_metals', durationS: 240 },
  },
  {
    id: 'vesta_blow_down', sectorId: 'sector_vesta_forge', name: 'Blow-down', view: 'overhead',
    firstDay: 2, everyDays: 2, offsetS: 370,
    liveS: 60, announceS: 0, afterS: 300,
    anchor: { x: -480, z: 720 }, path: null, speedWuS: null,
    sender: 'Forge yard', cue: 'world.forgeBell',
    announce: 'Blow-down at the bell. Clear the stacks or ride it.',
    after: 'Stacks are clear.',
    chart: {
      soon: 'Forge stacks · blow-down', live: 'Forge stacks · venting',
      after: 'Forge stacks · clear',
    },
    shop: { type: 'boom', stationId: 'station_forge', commodityId: 'cmdty_munitions', durationS: 480 },
  },
  {
    id: 'vesta_scrap_bell', sectorId: 'sector_vesta_forge', name: 'Scrap bell', view: 'overhead',
    firstDay: 3, everyDays: 2, offsetS: 400,
    liveS: 160, announceS: 20, afterS: 300,
    anchor: { x: 860, z: -1240 }, path: null, speedWuS: null,
    sender: 'Forge yard', cue: 'world.forgeBell',
    announce: 'Bell on the dead freighter. Plate\'s free to whoever tows it.',
    after: 'Bell\'s closed. Freighter\'s picked.',
    chart: {
      soon: 'Dead freighter · scrap bell', live: 'Dead freighter · salvage rush',
      after: 'Dead freighter · picked',
    },
    shop: { type: 'boom', stationId: 'station_forge', commodityId: 'cmdty_scrap_metal', durationS: 600 },
  },
  {
    id: 'io_the_wake', sectorId: 'sector_io_reach', name: 'The wake', view: 'overhead',
    firstDay: 2, everyDays: 1, offsetS: 180,
    liveS: 90, announceS: 30, afterS: 300,
    anchor: null, path: [{ x: -1300, z: -700 }, { x: 1700, z: 700 }], speedWuS: 40,
    sender: 'Io traffic', cue: 'world.toll',
    announce: 'Concord capital through the lane. Stand off its stern.',
    after: 'Capital\'s out. Whatever followed it is gone.',
    chart: {
      soon: 'Contested Lane · capital due', live: 'Concord capital · wake',
      after: 'Contested Lane · quiet',
    },
    shop: { type: 'war_front', stationId: 'station_io_merc', commodityId: 'cmdty_munitions', durationS: 240 },
  },
].map(freezeEvent));

export const WORLD_EVENT_BY_ID = Object.freeze(Object.fromEntries(WORLD_EVENTS.map(row => [row.id, row])));

const EMPTY = Object.freeze([]);
const bySector = new Map(WORLD_EVENT_SECTORS.map(id => [
  id, Object.freeze(WORLD_EVENTS.filter(row => row.sectorId === id)),
]));

export function worldEventsForSector(sectorId) {
  return bySector.get(sectorId) ?? EMPTY;
}

function occursOn(row, day) {
  return day >= row.firstDay && (day - row.firstDay) % row.everyDays === 0;
}

export function worldEventOccurrence(row, t) {
  const base = Math.floor((t - row.offsetS) / WORLD_EVENT_DAY_S);
  const leadS = Math.max(WORLD_EVENT_SOON_S, row.announceS);
  let best = null;
  for (let delta = 1; delta >= -1; delta--) {
    const day = base + delta;
    if (!occursOn(row, day)) continue;
    const liveStartT = day * WORLD_EVENT_DAY_S + row.offsetS;
    const liveEndT = liveStartT + row.liveS;
    if (t < liveStartT - leadS || t >= liveEndT + row.afterS) continue;

    // Tomorrow's preview can overlap today's aftermath. A live event always wins.
    const phase = t < liveStartT ? 'soon' : t < liveEndT ? 'live' : 'after';
    if (best && phase === 'after') continue;
    best = { day, key: row.id + ':' + day, phase, liveStartT, liveEndT, elapsedS: t - liveStartT };
    if (phase === 'live') break;
  }
  return best;
}

// Walk the same distance for the lead and its escorts' bearing, including at a bend.
function samplePath(row, t, heading) {
  const { path, speedWuS } = row;
  const occ = worldEventOccurrence(row, t);
  let distance = occ?.phase === 'live' ? speedWuS * occ.elapsedS : occ?.phase === 'after' ? Infinity : 0;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1];
    const b = path[i];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const length = Math.hypot(dx, dz);
    if (distance < length || i === path.length - 1) {
      if (heading) return { x: dx / length, z: dz / length };
      const f = Math.min(1, distance / length);
      return { x: a.x + dx * f, z: a.z + dz * f };
    }
    distance -= length;
  }
}

export function worldEventLeadPos(row, t) {
  return row.path ? samplePath(row, t, false) : row.anchor;
}

export function worldEventPathHeading(row, t) {
  return row.path ? samplePath(row, t, true) : null;
}

const shopCache = new Map();

// A whole world day shares one immutable lookback. The market filters at quote time.
export function worldEventShopRowsForStation(stationId, t) {
  const today = Math.floor(t / WORLD_EVENT_DAY_S);
  const key = stationId + '|' + today;
  const cached = shopCache.get(key);
  if (cached) return cached;

  const rows = [];
  for (const row of WORLD_EVENTS) {
    const { shop } = row;
    if (shop.stationId !== stationId) continue;
    for (let back = 0; back <= 7; back++) {
      const day = today - back;
      if (!occursOn(row, day)) continue;
      const tStart = day * WORLD_EVENT_DAY_S + row.offsetS + row.liveS;
      rows.push(Object.freeze({
        id: 'we_' + row.id + '_d' + day, type: shop.type, stationId,
        goods: Object.freeze([shop.commodityId]), commodityId: shop.commodityId,
        tStart, tEnd: tStart + shop.durationS, cause: 'world_event:' + row.id,
        scheduled: true, regime: null,
      }));
    }
  }
  shopCache.set(key, Object.freeze(rows));
  if (shopCache.size > 64) shopCache.clear();
  return rows;
}
