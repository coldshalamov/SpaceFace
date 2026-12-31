import assert from 'node:assert/strict';
import test from 'node:test';
import { Scene } from 'three';
import { createBus } from '../src/core/eventBus.js';
import { impulseCharges } from '../src/systems/impulseCharges.js';
import { NEW_GAME_STARTERS } from '../src/data/newGameDefaults.js';
import { foundryGatehouseBay } from '../src/data/foundryHall.js';
import { FOUNDRY_ARENA_ID } from '../src/data/swarmArenaLayout.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import { foundryLift, liftContact, noteLiftArrival, stepFoundryLift } from '../src/systems/foundryGateCover.js';
import { activeFoundryHall, ensureFoundryHall } from '../src/systems/foundryHallRuntime.js';
import { createFoundrySet } from '../src/render/arenaSets/foundrySet.js';
import { swarmDoorFittings } from '../src/ui/swarmDoorTraits.js';
import { bootHeadlessGame, BotInputBridge, swarmLaunchConfig } from '../src/testing/bots/harness.js';

const dt = 1 / 60;

function gate() {
  const pilot = { id: 1, type: 'ship', alive: true, pos: { x: 1000, z: -500 }, radius: 14, data: {} };
  const state = {
    run: { kind: 'survival', phase: 'active', wave: 2, arenaId: FOUNDRY_ARENA_ID,
      ruleset: SWARM_RULESET, retireToken: 1, seed: 73311 },
    entities: new Map([[1, pilot]]), entityList: [pilot], playerId: 1, simTime: 0, tick: 0,
  };
  const { pos } = ensureFoundryHall(state).gateDoor;
  const at = (x, z = 0) => ({ x: pos.x + x, z: pos.z + z });
  const add = (id, x, z) => {
    const body = { id, type: 'ship', pos: at(x, z), vel: { x: 0, z: 0 }, alive: true, radius: 8, mass: 16,
      data: { runCohort: 'survival', swarmGateGroup: 'rear' } };
    state.entities.set(id, body);
    state.entityList.push(body);
    noteLiftArrival(state, body);
    return body;
  };
  function step(n) {
    for (let i = 0; i < n; i++) {
      state.simTime = ++state.tick * dt;
      stepFoundryLift(state, dt);
    }
  }
  return { state, pilot, at, add, step, lift: foundryLift(state) };
}

test('late rear arrivals use their actual lift, gaps expose only the cleared line and re-closing steel protects both ways', () => {
  const { state, pilot, at, add, step, lift } = gate();
  const fire = (z, a = 20, b = -20, radius = 1) => liftContact(lift, at(a, z), at(b, z), radius);
  step(180);
  const escort = add(2, -50, 60);
  assert.ok(fire(0));
  assert.ok(fire(0, 30, -30, 0), 'a centreline shockwave cannot pass through the sealed seam');
  assert.ok(fire(70));
  assert.equal(fire(0, -12, -78), null, 'a shot already through the shutter keeps travelling');
  assert.equal(fire(90), null);
  step(60);
  assert.equal(lift.aperture, 0);
  step(10);
  assert.equal(fire(0), null);
  assert.ok(fire(60));
  assert.ok(fire(-60, -22, 10));
  assert.ok(fire(23, 30, -40, 3), 'the edge of a wide shot still clips an open leaf');
  step(60);
  assert.equal(fire(65), null);
  escort.alive = false;
  step(250);
  assert.ok(fire(0));
  pilot.pos = at(20);
  step(1);
  assert.equal(fire(0), null, 'a rushing pilot can open the lift immediately');
  state.run.retireToken++;
  assert.equal(foundryLift(state), null, 'a later launch cannot inherit the open lift');
});

async function volley(wave, frames, bomb = null) {
  const hullId = 'ship_kestrel', seed = 73311;
  const starter = NEW_GAME_STARTERS.find(row => row.shipId === hullId);
  const loadout = swarmDoorFittings(starter).map((defId, slotIndex) => ({ defId, slotIndex })).filter(row => row.defId);
  const rt = await bootHeadlessGame({ seed, swarm: true, config: swarmLaunchConfig({ seed, wave, hullId, loadout }) });
  const bridge = new BotInputBridge(rt);
  const set = createFoundrySet(new Scene()), roof = set.root.getObjectByName('Foundry gatehouse roof');
  try {
    const { state, bus } = rt, hall = activeFoundryHall(state);
    const player = state.entities.get(state.playerId);
    const inside = e => foundryGatehouseBay(hall, e.pos.x, e.pos.z, 0);
    const crew = e => e?.alive && e.type === 'ship' && e.data?.runCohort === 'survival';
    const steel = [], hits = [], contacts = [], framesSeen = [], detonations = [], cookoffs = [];
    const rock = bomb && rt.spawn({ type: 'asteroid', collides: true, mass: 250, radius: 10, hull: 300,
      pos: { x: player.pos.x - 194, z: player.pos.z - 69 } });
    let stuck = false;
    bus.on('charge:stuck', p => { if (p.hostId === rock?.id) stuck = true; });
    bus.on('charge:detonated', p => {
      if (p.trigger === 'light_cookoff' || p.trigger === 'sympathetic') cookoffs.push({ host: p.hostId, trigger: p.trigger });
      if (p.trigger === 'manual') detonations.push({ tick: state.tick, aperture: foundryLift(state).aperture,
        host: p.hostId, hits: p.hits, x: p.pos.x - hall.gateDoor.pos.x });
    });
    bus.on('projectile:hit', p => {
      if (p.ownerId !== player.id) return;
      const hit = { tick: state.tick, id: p.projectileId, life: p.bolt.life,
        material: p.receipt?.material, z: p.pos.z - hall.gateDoor.pos.z };
      contacts.push(hit);
      if (p.targetId === hall.gateDoor.id) steel.push(hit);
    }, { committedPresentation: true });
    bus.on('combat:damage', p => {
      const body = state.entities.get(p.targetId);
      if (body?.data?.runCohort !== 'survival' || p.attackerId !== player.id) return;
      hits.push({ tick: state.tick, id: p.targetId, z: body.pos.z - hall.gateDoor.pos.z, inside: inside(body), kind: body.data.lootTableId,
        aperture: foundryLift(state).aperture, hidden: roof.visible });
    });
    for (let i = 0; i < frames; i++) {
      const pack = state.entityList.filter(crew).filter(inside);
      pack.sort((a, b) => Math.abs(a.pos.z - player.pos.z) - Math.abs(b.pos.z - player.pos.z));
      const aim = pack[0]?.pos ?? { x: player.pos.x - 320, z: player.pos.z };
      bridge.apply({ keys: new Set(), aim: rock?.pos ?? aim, fire: !rock });
      if (rock && (!i || (stuck && !detonations.length && (bomb === 'early' || foundryLift(state).aperture === 1)))) {
        bridge.pressOneShot('Digit4');
      }
      rt.step(dt);
      bridge.drainActionReceipts();
      set.installBanks(state.entityList, wave);
      set.frame(dt, null, { simTime: state.simTime });
      const lift = foundryLift(state);
      assert.ok(Math.abs(set.gateOpen - lift.open) < 1e-7, 'the drawing and collision agree on the stroke');
      framesSeen.push({ tick: state.tick, aperture: lift.aperture, roof: roof.visible });
      const last = steel.at(-1);
      if (last?.tick === state.tick) {
        const bolt = state.entities.get(last.id);
        assert.ok(!bolt?.alive || bolt.occupantGeneration !== last.life, 'no projectile stranded on steel');
      }
    }
    for (const hit of steel) {
      assert.equal(hit.material, 'station');
      assert.equal(contacts.filter(p => p.id === hit.id && p.life === hit.life).length, 1, 'no second hit on a hull beyond');
    }
    return { steel, hits, framesSeen, rockId: rock?.id, detonations, cookoffs };
  } finally {
    bridge.releaseAll();
    set.dispose();
    await rt.dispose();
  }
}

test('Kestrel fire lands on steel until a gap exposes a live crew, without breaking the lead Dart lesson', async () => {
  const r2 = await volley(2, 100);
  const opening = r2.framesSeen.find(frame => frame.aperture > 0);
  assert.ok(opening && !opening.roof);
  assert.ok(r2.framesSeen.filter(frame => frame.tick < opening.tick).every(frame => frame.roof));
  assert.ok(r2.steel.filter(hit => hit.tick < opening.tick).length >= 2);
  const first = r2.hits.find(hit => hit.inside);
  assert.ok(first && first.aperture > 0 && first.aperture < 1 && !first.hidden);
  assert.ok(first.tick > opening.tick && first.tick > r2.steel[0].tick);
  const r3 = await volley(3, 110);
  const lead = r3.hits.find(hit => !hit.inside);
  assert.ok(lead?.kind === 'detonator_dart' && lead.aperture === 0);
  const edge = r3.steel.filter(hit => Math.abs(hit.z) > 50);
  assert.ok(edge.length && edge.every(hit => hit.tick > lead.tick));
  const follower = r3.hits.find(hit => hit.inside);
  assert.ok(follower && !follower.hidden && follower.tick > edge.at(-1).tick);
});

test('a Bomb stuck outside strikes through the open lane while the outer leaf still shelters its Wasp', async () => {
  const early = await volley(2, 104, 'early');
  const late = await volley(2, 119, 'late');
  for (const route of [early, late]) {
    assert.equal(route.detonations.length, 1);
    const blast = route.detonations[0];
    assert.equal(blast.host, route.rockId);
    assert.ok(blast.x > 0, 'both explosions are outside the lift');
    const inGap = route.hits.find(hit => hit.tick === blast.tick && hit.inside && Math.abs(hit.z) < 40);
    assert.ok(inGap && blast.hits.includes(inGap.id), 'the open line admits the blast');
  }
  assert.ok(early.detonations[0].aperture < 1);
  assert.equal(late.detonations[0].aperture, 1);
  const exposed = late.hits.find(hit => hit.tick === late.detonations[0].tick && hit.inside && hit.z < -50);
  assert.ok(exposed && late.detonations[0].hits.includes(exposed.id));
  assert.deepEqual(late.cookoffs.filter(p => p.host === exposed.id).map(p => p.trigger), ['sympathetic'],
    'a primed Wasp has one death blast and keeps its chain');
  assert.ok(!early.detonations[0].hits.includes(exposed.id), 'no shove, no hit and no early cookoff behind the leaf');
  assert.ok(!early.hits.some(hit => hit.inside && hit.z < -50));
});

test('the short death blast of an ordinary ship reaches only its own side of a shut door', () => {
  const { state, add } = gate();
  state.mode = 'flight';
  state.input = { actions: {} };
  state.player = { cargo: { items: {}, capVolume: 0, usedVolume: 0, usedMass: 0 } };
  const origin = add(2, 18, 0), neighbor = add(3, 40, 0), behind = add(4, -20, 0);
  const events = [], damage = [], shoves = [], bus = createBus();
  const owner = Object.create(impulseCharges);
  owner.init({ state, bus, registry: { get() {} }, helpers: {
    combatPhysics: { applyImpulse(body) { shoves.push(body.entityId); return true; } },
    routeCombatDamage(p) { damage.push(p.targetId); return { ok: true }; },
  } });
  bus.on('charge:detonated', p => { if (p.trigger === 'light_cookoff') events.push(p.hits); });
  origin.alive = false;
  bus.emit('entity:killed', { id: origin.id, killerId: state.playerId, pos: { ...origin.pos } });
  owner.update(dt, state);
  assert.deepEqual(damage, [neighbor.id]);
  assert.deepEqual(events, [[neighbor.id]]);
  assert.ok(shoves.includes(neighbor.id) && !shoves.includes(behind.id));
  owner.destroy();
});
