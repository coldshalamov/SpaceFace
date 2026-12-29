import test from 'node:test';
import assert from 'node:assert/strict';
import { ensureAlienEcologyState } from '../src/data/alienEcologyState.js';
import { BOLUS_FORCES } from '../src/data/bolusForces.js';
import { bolusThreadZ } from '../src/data/bolusPlay.js';
import { ATTACHMENT_DEFS } from '../src/data/combatDefs.js';
import { PASSAGE_BY_SECTOR, PASSAGE_APPROACH, passagePoint } from '../src/data/flightPassages.js';
import {
  globalToSectorLocalForSector, sectorGlobalOrigin, sectorLocalToGlobalForSector,
} from '../src/data/sectorCoordinates.js';
import {
  BOLUS_ACID_X0, BOLUS_ACID_X1, BOLUS_COUGH_POS, BOLUS_MOUTH_POS, BOLUS_SECTOR_ID as id,
  bolusSectorCard, planBolusLayout,
} from '../src/data/theBolus.js';
import { FIXED_ROPE_TUNING, knotPositions } from '../src/systems/plants/pl346FixedRope.js';
import { segmentProjection } from '../src/systems/racingGeometry.js';
import { materializeBolus, tickBolus } from '../src/systems/theBolus.js';

const globalPoint = p => sectorLocalToGlobalForSector(p, id);
const distance = (p, q) => Math.hypot(p.x - q.x, p.z - q.z);
const reach = ATTACHMENT_DEFS.find(row => row.id === 'tether_standard').maxLength;
const hold = PASSAGE_BY_SECTOR[id];
const knots = knotPositions().map(p => globalToSectorLocalForSector(p, id));

function clearRoute(points, bodies, width) {
  for (let i = 1; i < points.length; i++) {
    for (const body of bodies) {
      const { distance } = segmentProjection(body, points[i - 1], points[i]);
      assert.ok(distance - body.radius >= width, body.key + ' crowds leg ' + i);
    }
  }
}

test('Bolus spawn has separate targets and keeps the Charon and Ashfall approaches clear', () => {
  for (const seed of [4242, 1, 2, 3, 7, 8, 17, 33, 59, 110, 583]) {
    const cast = planBolusLayout(seed);
    assert.equal(cast.length, 99);
    for (const [i, a] of cast.entries()) {
      for (const b of cast.slice(i + 1)) {
        assert.ok(distance(a, b) > a.radius + b.radius, a.key + ' overlaps ' + b.key);
      }
      for (const poi of bolusSectorCard().pois) {
        assert.ok(distance(a, poi.pos) > a.radius + (poi.visualRadius || 10), a.key + ' crowds ' + poi.id);
      }
    }
    // world._entryPointFor places the player 240 WU inwards on a 0.6-radian fan.
    for (const gate of [BOLUS_MOUTH_POS, BOLUS_COUGH_POS]) {
      for (let n = -6; n <= 6; n++) {
        const yaw = Math.atan2(-gate.z, -gate.x) + n * 0.05;
        const arrival = { x: gate.x + Math.cos(yaw) * 240, z: gate.z + Math.sin(yaw) * 240 };
        clearRoute([gate, arrival], cast, 34);
      }
    }
  }
});

test('the fixed rope threads the iris, clears the Hold and offers six safe places to mend', () => {
  const cast = planBolusLayout(4242);
  const hulls = hold.bars.map(([key, x, z, length]) => ({
    key, ...passagePoint(hold, x, z), radius: length * 0.6,
  }));
  const load = { key: 'medical canister', ...passagePoint(hold, hold.load[1], hold.load[2]), radius: 12 };
  const route = [BOLUS_MOUTH_POS, ...knots, BOLUS_COUGH_POS];
  assert.equal(knots.length, 6);
  clearRoute(route, [...cast, ...hulls, load], FIXED_ROPE_TUNING.frayRadiusWu);
  for (const knot of knots) {
    assert.ok(knot.x + FIXED_ROPE_TUNING.frayRadiusWu < BOLUS_ACID_X0
      || knot.x - FIXED_ROPE_TUNING.frayRadiusWu > BOLUS_ACID_X1);
    assert.ok(Math.abs(knot.z - BOLUS_FORCES.irisAt) > BOLUS_FORCES.irisHalfWidth);
  }
  const [a, b] = knots.slice(2, 4);
  const t = (BOLUS_FORCES.irisAt - a.z) / (b.z - a.z);
  assert.ok(t > 0 && t < 1);
  assert.ok(bolusThreadZ(3, 32, a.x + t * (b.x - a.x), BOLUS_FORCES.irisAt) > 0);
  const approach = passagePoint(hold, 0, -PASSAGE_APPROACH);
  const departure = passagePoint(hold, 0, PASSAGE_APPROACH);
  const hazards = [...cast, ...knots.map(k => ({ ...k, key: 'rope', radius: FIXED_ROPE_TUNING.cutRadiusWu }))];
  clearRoute([approach, departure], hazards, 50);
  clearRoute([approach, hold.entry, ...hold.flank.map(([x, z]) => passagePoint(hold, x, z)), hold.exit, departure], hazards, 50);
  for (const body of hazards) assert.ok(distance(body, load) > body.radius + load.radius + 55);
});

function visit() {
  const player = { id: 1, pos: globalPoint(BOLUS_MOUTH_POS), vel: { x: 0, z: 0 }, alive: true, flags: {} };
  const state = { playerId: 1, player: { tether: { phase: 'loaded' },
    cargo: { items: {}, capVolume: 100, capMass: 100, usedVolume: 0, usedMass: 0 } },
    meta: { seed: 4242 }, simTime: 0, world: { currentSectorId: id },
    entities: new Map([[1, player]]), entityList: [], combat: { attachments: { byId: {} } } };
  const events = [], cast = new Map();
  const world = { state, _sectorOrigin: sectorGlobalOrigin, _toGlobal: sectorLocalToGlobalForSector,
    bus: { emit(name) { events.push(name); } }, helpers: { spawnEntity(spec) {
      const e = { ...spec, id: state.entities.size + 1, alive: true, vel: { x: 0, z: 0 } };
      state.entities.set(e.id, e);
      state.entityList.push(e);
      cast.set(e.data.bolus.key, e);
      return e;
    } } };
  materializeBolus(world, { id }, { dressing: [] });
  function latch(key, x, z, steps) {
    const e = cast.get(key);
    player.pos = globalPoint({ x, z });
    assert.ok(distance(player.pos, e.pos) <= reach, key + ' beyond starter Line reach');
    state.combat.attachments.byId.line = { state: 'active', ownerId: player.id, targetId: e.id };
    for (let i = 0; i < steps; i++) {
      state.simTime += 0.1;
      tickBolus(world, 0.1);
    }
  }
  return { state, cast, latch, events, ecology: ensureAlienEcologyState(state) };
}

test('the Uvula can carry a standard Line to the wall, and a loaded Lip swing protects the acid crossing', () => {
  const { latch, ecology, events } = visit();
  latch('bolus_uvula', -40, 970, 5);
  assert.equal(ecology.sectorFlags['bolus:uvulaSeek'], true);
  latch('bolus_uvula', BOLUS_FORCES.uvulaX, 970, 1);
  clearRoute([{ x: -40, z: 970 }, { x: BOLUS_FORCES.uvulaX, z: 970 }], planBolusLayout(4242), 38);
  latch('bolus_lip', 500, 1120, 2);
  assert.equal(ecology.sectorFlags['bolus:lipHonest'], true);
  assert.equal(events.includes('combat:routeDamage'), false);
});

test('a clean hull can take the Pearl and crystal once, while a filmed hull must come back', () => {
  const { state, latch, ecology } = visit();
  latch('bolus_pearl', -700, 1268, 26);
  assert.equal(ecology.sectorFlags['bolus:pearl'], true);
  latch('bolus_concretion', 1640, 722, 11);
  latch('bolus_pearl', -700, 1268, 26);
  assert.equal(state.player.cargo.items.cmdty_medical, 1);
  assert.equal(state.player.cargo.items.cmdty_crystal_lumin, 1);
  const filmed = visit();
  filmed.ecology.exposure = 0.31;
  filmed.latch('bolus_pearl', -700, 1268, 26);
  assert.equal(filmed.ecology.sectorFlags['bolus:pearl'], undefined);
  assert.equal(filmed.state.player.cargo.items.cmdty_medical, undefined);
});
