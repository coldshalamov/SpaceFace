import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { physics } from '../src/core/physics.js';
import { flightKeyDownDescriptor, flightKeyUpDescriptor } from '../src/core/inputCapture.js';
import { world } from '../src/systems/world.js';
import { input } from '../src/systems/input.js';
import { flightV3 } from '../src/systems/flightV3.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { missions } from '../src/systems/missions.js';
import { scanner } from '../src/systems/scanner.js';
import { DEN_TOLL_REGISTER, DEN_SPLIT_MANIFEST } from '../src/data/landmarkMissions.js';
import { SECTOR_ANCHORS } from '../src/data/sectorAnchors.js';
import { sectorLocalToGlobalForSector } from '../src/data/sectorCoordinates.js';
import { hullEnvelopeWu } from '../src/data/collisionProxyManifests.js';
import { segmentDistanceSquared } from '../src/world/arranger.js';
import { pitchedVolleyLineOfSight, witnessLineOfSight } from '../src/combat/lineOfSight.js';

const sector = 'sector_pallas_drift';
const gate = SECTOR_ANCHORS[sector].gates.find(g => g.to === 'sector_sker_haven');
const site = (sim, id) => sim.registry.get('missions')._livePoiEntity(sector, id);

test('the route west of the collier and around the stern stays clear through the ice field', () => {
  const route = [
    [-1170, 591], [-1490, 750], [-1580, 920], [-1436, 1240], [-1436, 1400],
    [-1260, 1730], [-1220, 1850], [-820, 2055], [-625, 2095], [-275, 2130], [-55, 2090],
  ].map(([x, z]) => sectorLocalToGlobalForSector({ x, z }, sector));
  for (const seed of [47, 741, 1337, 4242]) {
    const sim = createSimulation({ seed, systems: [world], updateOrder: [] });
    try {
      const { state, registry } = sim;
      state.mode = 'flight';
      registry.get('world').enterSector(sector);
      const bodies = [...state.entityList, ...state.world.asteroidField.rocks, ...state.world.dressing.rows]
        .filter(body => body?.alive !== false && body?.pos && body.collides !== false);
      const radius = body => Math.max(hullEnvelopeWu(body), body.radius || 0);
      const wrecks = bodies.filter(body => body.data?.poiId?.startsWith('poi_den_arch_'));
      assert.equal(wrecks.length, 4);
      for (const body of bodies) {
        const r = radius(body);
        for (const wreck of wrecks) {
          if (body === wreck) continue;
          const gap = Math.hypot(body.pos.x - wreck.pos.x, body.pos.z - wreck.pos.z) - r - radius(wreck);
          assert.ok(gap > 0, seed + ' overlap at ' + wreck.data.name + ' with ' + body.id);
        }
        for (let i = 1; i < route.length; i++) {
          const gap = Math.sqrt(segmentDistanceSquared(body.pos, route[i - 1], route[i])) - r;
          assert.ok(gap > 35, seed + ' approach ' + i + ' obstructed by ' + body.id);
        }
      }
    } finally { sim.dispose(); }
  }
});

async function flight(t, { seed, mark, chase, offset = 0, start = 310 }) {
  const sim = createSimulation({ seed, systems: [input, physics, world, scanner, flightV3, missions] });
  t.after(() => {
    sim.registry.get('physics')._disableSg02DynamicAuthority();
    sim.dispose();
  });
  const { state, bus, registry } = sim, space = registry.get('world');
  state.mode = 'flight';
  state.simTime = 20;
  state.ui.screenStack = [];
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  if (chase) state.settings.gameplay.steeringView = 'racing';
  assert.ok(await registry.get('physics').prepareBackend(state));
  const player = sim.spawn(makeShipEntitySpec('ship_kestrel', {
    isPlayer: true, player: state.player, team: 0, pos: { x: 0, z: 0 },
  }));
  state.playerId = player.id;
  space.enterSector(sector);

  const target = site(sim, mark.poiId);
  const prior = mark === DEN_SPLIT_MANIFEST ? site(sim, 'poi_den_arch_b').pos
    : sectorLocalToGlobalForSector(gate.pos, sector);
  const heading = Math.atan2(target.pos.z - prior.z, target.pos.x - prior.x);
  const c = Math.cos(heading), s = Math.sin(heading);
  const along = () => (player.pos.x - target.pos.x) * c + (player.pos.z - target.pos.z) * s;
  space.relocatePlayerInSector({
    x: target.pos.x - start * c - offset * s, z: target.pos.z - start * s + offset * c,
    heading,
  }, { reason: 'approach-archipelago' });
  const send = event => registry.get('input').ingestLaneDomEvent(event);
  const down = code => send(flightKeyDownDescriptor(state, { code }));
  const step = (n = 1) => { for (let i = 0; i < n; i++) sim.step(SIM_DT); };
  const scan = () => { down('KeyC'); step(); send(flightKeyUpDescriptor({ code: 'KeyC' })); step(); };
  const hits = [];
  bus.on('physics:impact', event => { if (event.playerInvolved) hits.push({ ...event }); });
  send({ type: 'viewport', width: 1280, height: 720 });
  step(20);
  const across = { x: player.pos.x + (start + 95) * c, z: player.pos.z + (start + 95) * s };
  return { sim, player, target, across, along, down, step, hits, scan };
}

for (const [label, chase, offset] of [
  ['level approach meets the stern', false, 0],
  ['outside turn clears the stern', false, 108],
  ['Chase dive slips under the stern', true, 0],
]) test('Pallas from the Gutted Lighter · ' + label, async t => {
  const { sim, player, target, across, along, down, step, hits } =
    await flight(t, { seed: 47, mark: DEN_SPLIT_MANIFEST, chase, offset });
  for (const letter of 'abcd') {
    const wreck = site(sim, 'poi_den_arch_' + letter);
    assert.equal(wreck.collides, true);
    assert.equal(wreck.physicsBody.dynamic, false);
    assert.equal(wreck.data.collisionProxy, 'skin:' + wreck.data.placeId);
    assert.equal(wreck.data.sensorBlocking, true);
  }
  assert.equal(witnessLineOfSight(sim.state, player, across), offset !== 0);
  assert.ok(witnessLineOfSight(sim.state, player, across, [target.id]), 'only the stern screens this firing line');
  const clearShot = (startY, endY) => pitchedVolleyLineOfSight(sim.state, player, across, [], [{
    from: { ...player.pos, y: startY }, to: { ...across, y: endY }, radius: 1,
  }]);
  assert.equal(clearShot(0, 0), offset !== 0);
  assert.ok(clearShot(0, -41), 'a shot diving early clears the underside');
  assert.equal(clearShot(-41, 0), offset !== 0, 'a rising shot catches the stern');
  down('KeyW');
  if (chase) down('ShiftLeft');
  let dipped = false;
  for (let i = 0; i < 340 && !hits.length && along() < 85; i++) {
    step();
    if (Math.abs(along()) < 10 && player.pos.y < -35) dipped = true;
  }
  if (!chase && !offset) {
    assert.ok(hits.length && [hits[0].aId, hits[0].bId].includes(target.id));
  } else {
    assert.equal(hits.length, 0);
    assert.ok(along() >= 85);
    assert.equal(dipped, chase);
  }
  const record = sim.state.world.discovery[sector].pois[DEN_SPLIT_MANIFEST.poiId];
  assert.ok(!record.investigated && !record.landmarkArtifact, 'a flyby alone earns no scan');
});

for (const [mark, old, seed] of [
  [DEN_TOLL_REGISTER, { x: -1700, z: 2140 }, 4242],
  [DEN_SPLIT_MANIFEST, { x: -1520, z: 1720 }, 741],
]) test(mark.poiLabel + ' accepts a saved commission and pays only at the live shoal', async t => {
  const { sim, target, step, scan, hits } = await flight(t, { seed, mark, start: 110 });
  const { state, registry, bus } = sim, jobs = registry.get('missions');
  const grants = [];
  bus.on('economy:grantCredits', e => grants.push(e.amount));
  scan();
  bus.emit('signal:investigate', { signalId: 'signal:poi:' + mark.poiId });
  step(2);
  jobs._reconcileLandmarkQuestOffers({ sectorId: sector });
  bus.flush();
  const record = state.world.discovery[sector].pois[mark.poiId];
  assert.ok(record.investigated);
  assert.equal(jobs.acceptMission(mark.id), true);
  const accepted = state.missions.active.find(m => m.sourceOfferId === mark.id);
  accepted.params.landmarkProbe.targetLocalPos = old;
  jobs.deserialize(JSON.parse(JSON.stringify(jobs.serialize())));
  bus.emit('save:loaded', { slot: 'test' });
  bus.flush();
  const job = state.missions.active.find(m => m.sourceOfferId === mark.id);
  assert.equal(jobs._missionWaypoint(job).presentationEntityId, target.id);
  assert.deepEqual(jobs._missionWaypoint(job).pos, { x: target.pos.x, z: target.pos.z });
  assert.deepEqual(grants, []);
  step(610);
  scan();
  assert.equal(record.landmarkArtifact?.id, mark.artifact.id);
  assert.deepEqual(grants, [mark.rewardCr]);
  assert.equal(hits.length, 0);
});
