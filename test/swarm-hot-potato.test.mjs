import assert from 'node:assert/strict';
import test from 'node:test';
import { flightKeyDownDescriptor, flightKeyUpDescriptor } from '../src/core/inputCapture.js';
import { NEW_GAME_STARTERS } from '../src/data/newGameDefaults.js';
import { swarmDoorFittings } from '../src/ui/swarmDoorTraits.js';
import { swarmLessonSubject } from '../src/ui/swarmTeaching.js';
import { createSimTestHost } from '../src/testing/simTestHost.js';
import { swarmLaunchConfig } from '../src/testing/bots/harness.js';

const dom = d => ({ kind: 'domEvent', d });

// Use the production command ring. Let the real gates, clock, crew and kills
// run without moving a body, writing an input flag or injecting a damage event.
async function hotPotato({ seed = 73311, shoveAt = Infinity, fireAt = Infinity, until = 165 } = {}) {
  const hullId = 'ship_kestrel';
  const loadout = swarmDoorFittings(NEW_GAME_STARTERS.find(row => row.shipId === hullId))
    .map((defId, slotIndex) => ({ defId, slotIndex })).filter(row => row.defId);
  const setup = swarmLaunchConfig({ seed, wave: 3, hullId, loadout });
  const host = await createSimTestHost({ seed, boot: { kind: 'swarm', opts: {
    seed, crucibleLaunch: true, crucibleSetup: setup,
  } } });
  try {
    await host.send(0, { kind: 'mode', mode: 'flight' });
    const { state, bus } = host;
    const playerId = state.playerId, pilot = state.entities.get(playerId);
    const dart = state.entityList.find(e => e.alive && e.data?.dartLessonUntilTick > state.tick);
    assert.ok(dart?.data.detonator);
    const lead = dart.id;
    const kills = [], awards = [], events = [], blasts = [];
    const note = (name, p) => {
      const entry = { ...p, tick: state.tick, order: events.length, name };
      events.push(entry);
      return entry;
    };
    bus.on('fields:deployed', p => { if (p.kind === 'repulsor') note('shove', p); });
    bus.on('physics:impact', p => {
      if (p.aId === lead || p.bId === lead) note('impact', p);
    });
    bus.on('combat:damage', p => {
      if (p.origin?.chargeId === 'detonator_dart') note('damage', { targetId: p.targetId, sourceId: p.origin.id });
    });
    bus.on('entity:killed', p => { if (p.lootTableId) kills.push(note('kill', p)); });
    bus.on('run:awardRequested', p => { if (p.killReward) awards.push(note('award', p)); });
    bus.on('detonator:detonated', p => { if (p.entityId === lead) blasts.push(note('Dart', p)); });
    bus.on('charge:detonated', p => {
      if (p.trigger === 'detonator_dart' && p.hostId === lead) note('blast', p);
    });
    let reversed = false;
    for (let t = 0; t < until;) {
      const distance = e => Math.hypot(e.pos.x - pilot.pos.x, e.pos.z - pilot.pos.z);
      const target = t < fireAt ? dart : state.entityList.filter(e => e.alive && e.type === 'ship' && e.data?.runCohort === 'survival')
        .sort((a, b) => distance(a) - distance(b))[0];
      const cmds = [], aim = target && { x: target.pos.x, z: target.pos.z };
      if (t === shoveAt) {
        assert.deepEqual(swarmLessonSubject(state, { subject: 'dart' }), [lead]);
        cmds.push(dom({ type: 'cursorProjection', ...aim }),
          dom(flightKeyDownDescriptor(state, { type: 'keydown', code: 'Digit2' }, () => aim)));
      }
      if (t === shoveAt + 2) cmds.push(dom(flightKeyUpDescriptor({ type: 'keyup', code: 'Digit2' })));
      if (t >= fireAt && aim) {
        cmds.push(dom({ type: 'cursorProjection', ...aim }));
        if (t === fireAt) cmds.push(dom({ type: 'mousedown', button: 0, cursorWorld: aim }));
      }
      const boundaries = [shoveAt, shoveAt + 2, fireAt, until].filter(tick => tick > t);
      const n = Math.min(5, Math.min(...boundaries) - t);
      await host.send(n, ...cmds);
      t += n;
      if (dart.alive && dart.vel.x < -50) reversed = true;
    }
    return { lead, playerId, kills, awards, blasts, events, reversed };
  } finally {
    host.dispose();
  }
}

function checkReturn(route, kill) {
  const charge = route.events.find(e => e.name === 'damage' && e.targetId === kill.id
    && e.tick === kill.tick && e.sourceId === route.lead);
  const paid = route.awards.filter(e => e.tick === kill.tick && e.killReward.victimId === kill.id);
  assert.equal(paid.length, 1);
  assert.ok(charge && charge.order < paid[0].order, 'the real Dart hit earns its award on the lethal tick');
  assert.equal(paid[0].causePhrase, 'Returned Dart');
  assert.equal(paid[0].roomPay, 2.5);
}

function dartKills(route) {
  return route.kills.filter(p => p.provenance?.kind === 'impulse_charge' && p.provenance.chargeId === 'detonator_dart');
}

test('a starter Kestrel sends the lead Dart into the file and gets the next Wasp from that same Shove', async () => {
  const route = await hotPotato({ shoveAt: 90 });
  const { events, playerId, lead, kills, blasts } = route;
  assert.ok(route.reversed);
  assert.equal(events.filter(e => e.name === 'shove').length, 1);
  const dart = kills.find(e => e.id === lead);
  const struck = kills.find(e => e.lootTableId === 'wasp_swarmer' && e.impactorId === lead);
  assert.ok(struck && dart.impactorId === struck.id);
  for (const ship of [dart, struck]) {
    assert.equal(ship.provenance.kind, 'collision');
    assert.equal(ship.presentation.impactLink.tag, 'field_repulsor');
    assert.equal(ship.killerId, playerId);
  }
  const [next] = dartKills(route);
  assert.equal(next.lootTableId, 'wasp_swarmer');
  assert.notEqual(next.id, struck.id);
  assert.equal(next.killerId, playerId);
  assert.equal(next.provenance.id, lead);
  assert.equal(next.provenance.rootVerb, 'power_field');
  checkReturn(route, next);
  assert.equal(blasts.length, 1);
  assert.ok(blasts[0].trigger === 'death' && blasts[0].hits.includes(next.id));
  assert.ok(next.tick > dart.tick && next.order < blasts[0].order);
  assert.ok(events.find(e => e.name === 'blast').order > blasts[0].order);
});

test('a later Shove reverses a second seed’s Dart and earns the collision as well as both blast kills', async () => {
  const route = await hotPotato({ seed: 1229, shoveAt: 116, until: 192 });
  const struck = route.kills.find(e => e.lootTableId === 'wasp_swarmer' && e.impactorId === route.lead);
  assert.ok(route.reversed && struck);
  assert.equal(struck.presentation.impactLink.actorId, route.playerId);
  assert.equal(struck.presentation.impactLink.tag, 'field_repulsor');
  const direct = route.awards.filter(p => p.tick === struck.tick && p.killReward.victimId === struck.id);
  assert.equal(direct.length, 1);
  assert.equal(direct[0].roomPay, 2.5);
  const blast = dartKills(route);
  assert.equal(blast.length, 2);
  for (const kill of blast) checkReturn(route, kill);
});

test('a Wasp death blast cannot overwrite the returning Dart’s direct Shove with a new weapon hit', async () => {
  const route = await hotPotato({ shoveAt: 118, until: 196 });
  assert.ok(route.reversed);
  assert.equal(route.kills.find(e => e.id === route.lead).provenance.kind, 'light_cookoff');
  const [next] = dartKills(route);
  assert.equal(next.provenance.id, route.lead);
  assert.equal(next.provenance.rootVerb, 'power_field');
  checkReturn(route, next);
});

test('tracking each nearest ship with the starter gun does not claim a return', async () => {
  const route = await hotPotato({ fireAt: 0, until: 175 });
  assert.equal(route.events.some(e => e.name === 'shove'), false);
  assert.equal(route.kills.find(e => e.id === route.lead).provenance.kind, 'weapon');
  const collateral = dartKills(route);
  assert.ok(collateral.length > 0, 'a shot Dart actually took a wingman with it');
  assert.ok(collateral.every(p => p.provenance.rootVerb === 'weapon_hit'));
  assert.ok(route.awards.every(p => p.causePhrase !== 'Returned Dart'));
  for (const kill of collateral) {
    const sameLife = route.awards.find(p => p.tick === kill.tick && p.killReward.victimId === kill.id);
    assert.equal(sameLife?.roomPay, 1);
  }
});
