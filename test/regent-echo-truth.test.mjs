// Regent feed_pull counter and Mirrorjaw echo must only promise what their real producers do.
// Every path here is production source: the authored Regent score through stepCapitalBossFight,
// the real feedRegentNozzle, and the real capital boss listener fed by the real damage router.
// No hand-emitted combat:damage stands in for the producer.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createBus } from '../src/core/eventBus.js';
import { createCombatCatalog } from '../src/combat/runtime.js';
import { createDamageRouter, scalarHitToDamagePacket } from '../src/combat/damage.js';
import { createProductionCapitalBossEncounters } from '../src/systems/capitalBossRuntime.js';
import { createCapitalBossFight, feedRegentNozzle, stepCapitalBossFight } from '../src/combat/capitalBossScore.js';
import { CAPITAL_BOSS_FOREMAN_ENCOUNTER_ID, requireCapitalBossEncounter } from '../src/data/encounters/capital-boss.js';
import { weaponBurst } from '../src/data/swarmBossTricks.js';

const REGENT = 'capital_boss_regent';

// Runs the authored Regent score to its first feed_pull cast. `feed` is what a contact owner
// would do on the first feed_pull warning: it is the real score entry point, called by the
// Swarm trick system and by nothing outside Swarm.
function firstFeedPull(mode, feed) {
  const encounter = requireCapitalBossEncounter(REGENT);
  const authored = encounter.score.beats.find(b => b.id === 'feed_pull');
  assert.ok(authored, 'the Regent score authors feed_pull');
  const r = createCapitalBossFight({ encounterId: encounter.id, fightId: `regent:${mode}`, bossId: 'boss', targetId: 'player' });
  // capitalBossEncounters.start stamps the mode after createCapitalBossFight.
  r.mode = mode;
  const boss = { id: 'boss', pos: { x: 0, z: 0 }, rot: 0, hull: 1000, hullMax: 1000, alive: true };
  const player = { id: 'player', pos: { x: 180, z: 0 }, hull: 900, alive: true };
  const events = [];
  let feedResult = 'not-called';
  for (let tick = 0; tick < 20000; tick++) {
    for (const c of stepCapitalBossFight(r, { tick, simTime: tick / 60, boss, target: player })) {
      if (c.beatId !== 'feed_pull') continue;
      events.push(c);
      if (feed && feedResult === 'not-called' && c.type === 'telegraph') feedResult = feed(r);
    }
    // Stop once this cast is over: it fired, or the score cancelled it.
    if (events.some(c => c.type === 'attack') || events.some(c => c.type === 'countered')) break;
  }
  return { r, authored, events, feedResult };
}

test('Adventure Regent: the feed_pull tell only promises leaving the locked lanes, because nothing arms a nozzle', () => {
  // The feed runs on the live tell, exactly where the Swarm contact owner calls it.
  const { authored, events, feedResult } = firstFeedPull('adventure',
    fight => [feedRegentNozzle(fight, 0, false), feedRegentNozzle(fight, 1, true)]);
  const warnings = events.filter(c => c.type === 'telegraph');
  assert.ok(warnings.length > 0, 'the feed_pull tell was emitted');
  for (const w of warnings) {
    assert.equal(w.counter, 'Jets locked. Dodge sideways.');
    assert.doesNotMatch(w.counter, /cross/i, 'no instruction to cross jets that then fire');
    assert.doesNotMatch(w.counter, /jam|scrap|escort/i, 'no Swarm-only nozzle action is promised');
  }
  assert.notEqual(authored.counter, warnings[0].counter, 'the authored Swarm counter is replaced outside Swarm');
  // The authored blast is what fires: both jets, never narrowed, never cancelled as an empty intake.
  const attack = events.find(c => c.type === 'attack');
  assert.ok(attack, 'the feed_pull cast fires in Adventure');
  assert.equal(attack.shapes.length, 2);
  assert.ok(attack.shapes.every((shape, i) => JSON.stringify(shape) === JSON.stringify(warnings.at(-1).shapes[i])),
    'the fired lanes are exactly the warned, locked lanes');
  assert.equal(events.some(c => c.type === 'countered'), false);
  // The contact owner's entry point refuses outside Swarm on a live tell, for a feed and for
  // a jam alike, so a crossing player changes nothing the warning promised.
  assert.deepEqual(feedResult, [null, null]);
});

test('Swarm Regent: the same tell keeps its authored counter and the real nozzle feed narrows the blast', () => {
  const { r, authored, events, feedResult } = firstFeedPull('swarm', fight => feedRegentNozzle(fight, 1, true));
  const warnings = events.filter(c => c.type === 'telegraph');
  assert.ok(warnings.length > 0);
  assert.ok(warnings.every(w => w.counter === authored.counter), 'Swarm shows the authored counter');
  assert.equal(warnings[0].shapes.length, 2, 'the Swarm tell starts with both jets');
  assert.ok(feedResult && typeof feedResult === 'object', 'the real feed accepted the contact');
  assert.equal(feedResult.shapes.length, 1, 'a jammed nozzle is spliced out of the warning');
  assert.equal(r.cast.armed, true);
  const attack = events.find(c => c.type === 'attack');
  assert.ok(attack, 'an armed Swarm intake fires');
  assert.equal(attack.shapes.length, 1, 'the attack spends the same single lane it warned');
  assert.equal(events.some(c => c.type === 'countered'), false, 'an armed intake is not an empty one');
});

test('Swarm Regent: an unfed intake is the score\'s own dry-intake cancel, a producer Adventure never has', () => {
  const { events } = firstFeedPull('swarm', null);
  const cancelled = events.find(c => c.type === 'countered');
  assert.ok(cancelled, 'an unfed Swarm intake is cancelled');
  assert.equal(cancelled.reason, 'empty_intake');
  assert.equal(events.some(c => c.type === 'attack'), false, 'a dry intake never fires');
});

test('Mirrorjaw echo: only a gun hit that reached the hull is copied, through the real damage producer', () => {
  const bus = createBus();
  const boss = { id: 'boss', type: 'ship', pos: { x: 400, z: 0 }, radius: 20, hull: 5000, hullMax: 5000, shield: 1000, alive: true };
  const player = { id: 'player', type: 'ship', pos: { x: 0, z: 0 }, radius: 8, hull: 900, hullMax: 900, shield: 0, alive: true };
  const state = { tick: 0, simTime: 0, playerId: 'player', player,
    entities: new Map([['boss', boss], ['player', player]]), entityList: [boss, player],
    combat: { attachments: { byId: {} } }, world: { currentSectorId: null } };
  state.capitalBossEncounters = { version: 1, fights: {}, orders: {} };
  const route = createDamageRouter({ state, bus, catalog: createCombatCatalog(), helpers: {} }, { schedule() {} });
  const system = createProductionCapitalBossEncounters();
  test.after(() => system.destroy());
  system.init({ state, bus, helpers: { routeCombatDamage: route } });
  const fight = system.start({ encounterId: CAPITAL_BOSS_FOREMAN_ENCOUNTER_ID,
    fightId: 'swarm:w15', bossId: 'boss', targetId: 'player', mode: 'swarm', wave: 15 });
  assert.equal(fight.mode, 'swarm');
  assert.equal(state.capitalBossEncounters.fights['swarm:w15'], fight, 'the listener iterates this record');

  const weaponId = 'wpn_pulse_laser_s';
  const burst = weaponBurst(weaponId);
  assert.ok(burst && burst.damage > 0, 'the gun has an authored burst');
  let produced = null;
  bus.on('combat:damage', p => { if (p.targetId === 'boss') produced = p; });
  const fire = () => route({ attackerId: 'player', targetId: 'boss',
    origin: { kind: 'weapon', id: weaponId, weaponId },
    packet: scalarHitToDamagePacket({ damage: burst.damage, damageType: burst.damageType }) });

  // Shields up: the real producer reports a weapon hit with no hull loss. Nothing is copied.
  fire();
  assert.ok(produced, 'the router produced combat:damage');
  assert.equal(produced.origin?.kind, 'weapon');
  assert.equal(produced.hullDamage, 0, 'the shield ate the whole hit');
  assert.equal(fight.mirrorEcho, undefined, 'a shield-only gun hit is not "the last gun that hit the hull"');

  // Shield gone: the same gun reaches the hull and becomes the copy.
  boss.shield = 0;
  fire();
  assert.ok(produced.hullDamage > 0, 'the same gun now reaches the hull');
  assert.equal(fight.mirrorEcho?.weaponId, weaponId);
  assert.ok(fight.mirrorEcho.packet.channels.thermal > 0);

  // Shields back: a later shield-only hit must not replace the hull copy.
  const copied = fight.mirrorEcho;
  boss.shield = 1000;
  fire();
  assert.equal(produced.hullDamage, 0);
  assert.equal(fight.mirrorEcho, copied, 'the hull copy survives a shield-only hit');
});
