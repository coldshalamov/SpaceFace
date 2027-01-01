import test from 'node:test';
import assert from 'node:assert/strict';
import { traffic } from '../src/systems/traffic.js';
import { SECTOR_ANCHORS } from '../src/data/sectorAnchors.js';
import { VX_FREE_DRIVE_STRUCTURES } from '../src/data/vxFreeDriveRing.js';
import { TRAFFIC_ROLES } from '../src/data/trafficRoles.js';
import { SHIP_BY_ID } from '../src/data/ships.js';
import { stampSolidDressing } from '../src/world/solidDressing.js';
import { insertDressingRow } from '../src/world/dressingTable.js';
import { distanceToProxy, proxyWorldPrimitives, resolveCollisionProxyManifest } from '../src/data/collisionProxyManifests.js';

function route() {
  const sector = 'sector_helios_prime', owner = Object.create(traffic);
  const refinery = { id: 1, type: 'station', radius: 90, alive: true, data: { stationId: 'station_helios' },
    pos: SECTOR_ANCHORS[sector].stations.find(s => s.id === 'station_helios').pos };
  const role = TRAFFIC_ROLES.ore_carrier, hull = SHIP_BY_ID.get(role.ship);
  const barge = { type: 'ship', id: 2, alive: true, collides: true, radius: hull.collisionRadius,
    data: { defId: hull.id, trafficRole: 'ore_carrier' }, pos: { ...owner._heliosTallyPoint() }, vel: { x: 0, z: 0 } };
  const rec = { manifest: { manifestId: 'lot', totalQty: 1 }, tallyManifestId: 'lot' };
  const state = owner.state = { world: { currentSectorId: sector }, nextEntityId: 3,
    entities: new Map([[1, refinery], [2, barge]]), entityList: [refinery, barge] };
  const turn = VX_FREE_DRIVE_STRUCTURES.find(s => s.id === 'vx_ring_the_turn');
  const data = { placeId: turn.placeId, worldDressing: true };
  stampSolidDressing(data, { radius: turn.radius });
  const hulk = insertDressingRow(state, { homeSectorId: sector, pos: { ...turn.localPos },
    rot: turn.rot, radius: turn.radius, collides: true, physicsBody: { dynamic: false, material: 'prop' }, data });
  let angle;
  owner._routeIntent = (entity, x, z, boost, aim) => { angle = aim; };
  function steer() {
    angle = undefined;
    owner._stepHeliosOreCarrier(barge, rec, [refinery], state);
    assert.ok(Number.isFinite(angle));
    return angle;
  }
  return { state, barge, hulk, refinery, steer };
}

test('the loaded barge steers around the solid yard hulk on its tally-to-refinery course', () => {
  const { barge, hulk, refinery, steer } = route();
  const skin = proxyWorldPrimitives(hulk, resolveCollisionProxyManifest(hulk));
  assert.ok(skin.length);
  const speed = TRAFFIC_ROLES.ore_carrier.speed;
  // Sample the intended course every quarter second. The runtime test owns actual thrust and arrival.
  for (let i = 0; i < 90; i++) {
    const aim = steer();
    barge.vel.x = Math.cos(aim) * speed; barge.vel.z = Math.sin(aim) * speed;
    barge.pos.x += barge.vel.x / 4; barge.pos.z += barge.vel.z / 4;
    const gap = Math.min(...skin.map(p => distanceToProxy(barge.pos, p)));
    assert.ok(gap > barge.radius, `the barge hull would hit solid dressing at step ${i}`);
  }
  assert.ok(barge.pos.x > hulk.pos.x + hulk.radius, 'the detour makes forward progress');
  assert.equal(steer(), Math.atan2(refinery.pos.z - barge.pos.z, refinery.pos.x - barge.pos.x));
});

test('a ghost, dead prop or foreign sector leaves the direct freight course open', () => {
  const { state, barge, hulk, refinery, steer } = route();
  barge.pos = { x: 260.6082, z: 73.0854 }; // Seed 8008 stalled here at 300 seconds.
  const direct = Math.atan2(refinery.pos.z - barge.pos.z, refinery.pos.x - barge.pos.x);
  assert.notEqual(steer(), direct);
  state.world.currentSectorId = 'sector_ceres_belt'; assert.equal(steer(), direct);
  state.world.currentSectorId = 'sector_helios_prime';
  hulk.collides = false; assert.equal(steer(), direct);
  hulk.collides = true; hulk.alive = false; assert.equal(steer(), direct);
  hulk.alive = true; hulk.physicsBody = false; assert.equal(steer(), direct);
  state.entityList.push({ id: 42, type: 'ship', alive: true, collides: true, pos: hulk.pos, radius: hulk.radius });
  assert.notEqual(steer(), direct, 'the parked-ship detour remains active');
});

test('a ship asleep outside the solver leaves the loaded barge its direct course', () => {
  const { state, barge, hulk, refinery, steer } = route();
  barge.pos = { x: 260.6082, z: 73.0854 };
  hulk.alive = false;
  const direct = Math.atan2(refinery.pos.z - barge.pos.z, refinery.pos.x - barge.pos.x);
  const ship = { id: 42, type: 'ship', alive: true, collides: true, pos: { ...hulk.pos }, vel: { x: 0, z: 0 },
    radius: hulk.radius, activity: { simTier: 'S4_AGGREGATE' } };
  state.entityList.push(ship);
  assert.equal(steer(), direct, 'nothing is there to hit, and waiting for it to move jams the barge');
  ship.activity.simTier = 'S0_EXACT';
  assert.notEqual(steer(), direct, 'an awake ship in the same spot is steered round');
});
