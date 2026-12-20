// INF-8 (WF-03): a hazard-flagged zone label must sit on the hazard it names. Entering the label
// triggers the hazard language ("shields and cargo cook inside"); a label parked on ore while the
// real burn sits elsewhere says it where nothing burns and stays silent where something does.
import assert from 'node:assert/strict';
import test from 'node:test';

import { SECTORS } from '../src/data/sectors.js';
import { SECTOR_ZONES, ZONE_TYPES } from '../src/data/sectorZones.js';
import { ADVENTURE_ARENA_SITE_BY_ARENA } from '../src/data/adventureArenaSites.js';

// zone type -> the sector hazard kind it labels. planetary_mass labels an atmosphere band that is
// not a sector hazard disc, so it is not part of this contract.
const HAZARD_KIND_BY_ZONE_TYPE = Object.freeze({ radiation_field: 'radiation', nebula_fog: 'nebula' });
const RADIUS_RATIO_MAX = 2.5;
// Authored on purpose: the chart's own words say it is not radiation ("The chart calls it
// radiation. It is not."), and the Bolus has no hazard disc to move onto.
const AUTHORED_MISLABELS = Object.freeze(new Set(['zone_bolus_lumen']));

const sectorById = new Map(SECTORS.map((sector) => [sector.id, sector]));

function overlapProblems() {
  const problems = [];
  let checked = 0;
  for (const [sectorId, zones] of Object.entries(SECTOR_ZONES)) {
    const sector = sectorById.get(sectorId);
    if (!sector) continue;
    for (const zone of zones) {
      const kind = HAZARD_KIND_BY_ZONE_TYPE[zone.type];
      if (!kind || !(ZONE_TYPES[zone.type] || {}).hazard || AUTHORED_MISLABELS.has(zone.id)) continue;
      checked += 1;
      const hazards = (sector.hazards || []).filter((hazard) => hazard.type === kind);
      const ok = hazards.some((hazard) => {
        const d = Math.hypot(zone.center.x - hazard.center.x, zone.center.z - hazard.center.z);
        const ratio = Math.max(zone.radius, hazard.radius) / Math.max(1, Math.min(zone.radius, hazard.radius));
        // A label may be a dense part of a larger hazard (fully inside it); one that sticks out of
        // the hazard must be comparable in size to it.
        const inside = d + zone.radius <= hazard.radius;
        return d <= hazard.radius && (inside || ratio <= RADIUS_RATIO_MAX);
      });
      if (!ok) problems.push(`${sectorId}/${zone.id}`);
    }
  }
  return { problems, checked };
}

test('the check is not vacuous: hazard zones exist and are compared with real hazards', () => {
  assert.ok(overlapProblems().checked >= 3, `checked ${overlapProblems().checked} hazard zones`);
});

test('every hazard-flagged zone has its centre on a same-kind hazard of comparable size', () => {
  assert.deepEqual(overlapProblems().problems, [], 'a hazard label must sit on the hazard it names');
});

test('the Slag Radiation Field sits on Vesta\'s real radiation, not on its ore field', () => {
  const zone = SECTOR_ZONES.sector_vesta_forge.find((z) => z.id === 'zone_vesta_slag');
  const hazard = sectorById.get('sector_vesta_forge').hazards.find((h) => h.type === 'radiation');
  assert.ok(Math.hypot(zone.center.x - hazard.center.x, zone.center.z - hazard.center.z) <= hazard.radius);
});

test('the Cryo Drift arena still sits on the zone it is named for', () => {
  const zone = SECTOR_ZONES.sector_vesta_forge.find((z) => z.id === 'zone_vesta_slag');
  assert.deepEqual(ADVENTURE_ARENA_SITE_BY_ARENA.cryo_drift.center, zone.center);
});

import { world } from '../src/systems/world.js';
import { createBus } from '../src/core/eventBus.js';
import { resolveStormCrossingBeat, stormStaticTickPlan } from '../src/render/hazardStormRead.js';

import { createStormZoneGeometry, resolveStormZonePlans, writeStormZoneGeometry } from '../src/render/stormZoneField.js';

test('live sector crossings own the perimeter and static through exit and re-entry', () => {
  const zone = sectorById.get('sector_vesta_forge').hazards.find(h => h.type === 'radiation');
  const player = { id: 8, alive: true, pos: { ...zone.center } };
  const state = { playerId: 8, entities: new Map([[8, player]]), simTime: 2,
    world: { activeSector: { hazards: [zone] } } };
  const bus = createBus(), owner = Object.assign(Object.create(world), { state, bus });
  let enter = null, exits = 0, changes = 0;
  bus.on('hazard:enter', e => { enter = e; changes++; });
  bus.on('hazard:exit', () => { enter = null; exits++; });
  // The zone must be visible on approach too. Only the hull static needs a crossing.
  const read = (time, reduced = false) => {
    const plans = resolveStormZonePlans([zone], player.pos, time);
    const geo = writeStormZoneGeometry(createStormZoneGeometry(), plans, time, reduced);
    const seats = [];
    for (let i = 0; i < plans[0].ring1Arcs * 12; i += 6) {
      const p = geo.positions;
      const radius = o => Math.hypot(p[o] - zone.center.x, p[o + 2] - zone.center.z);
      assert.ok(Math.abs(radius(i) - zone.radius) < 0.01);
      assert.ok(radius(i + 3) < zone.radius);
      seats.push(p[i], p[i + 2]);
    }
    assert.ok(seats.length > 0);
    return seats;
  };
  const staticRead = () => stormStaticTickPlan(state.simTime,
    Object.keys(state.world.hazardPresence).filter(k => state.world.hazardPresence[k]));
  read(2);
  owner._tickHazards(0, state);
  assert.ok(resolveStormCrossingBeat(enter, 2));
  assert.ok(staticRead());
  const first = read(2);
  assert.notDeepEqual(read(3), first);
  read(2, true);
  player.pos.x += zone.radius + 1;
  owner._tickHazards(0, state);
  assert.equal(exits, 1);
  assert.equal(resolveStormCrossingBeat(enter, 2), null);
  read(2);
  assert.equal(staticRead(), null);
  state.world.frameOrigin = { x: 4096, z: -8192 };
  player.pos = { ...zone.center };
  owner._tickHazards(0, state);
  assert.equal(changes, 2);
  assert.deepEqual(read(2), first, 'perimeter stays in sim coordinates');
});
