import assert from 'node:assert/strict';
import test from 'node:test';
import { hotPotato } from './helpers/swarmHotPotato.mjs';

async function shove(play) {
  const route = await hotPotato(play);
  assert.deepEqual(route.cue, [route.lead]);
  assert.equal(route.events.filter(e => e.name === 'shove').length, 1);
  return route;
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
  const route = await shove('direct');
  const { events, playerId, lead, kills, blasts } = route;
  assert.ok(route.reversed);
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
  const route = await shove('double');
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
  const route = await shove('cookoff');
  assert.ok(route.reversed);
  assert.equal(route.kills.find(e => e.id === route.lead).provenance.kind, 'light_cookoff');
  const [next] = dartKills(route);
  assert.equal(next.provenance.id, route.lead);
  assert.equal(next.provenance.rootVerb, 'power_field');
  checkReturn(route, next);
});

test('tracking each nearest ship with the starter gun does not claim a return', async () => {
  const route = await hotPotato('gun');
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
