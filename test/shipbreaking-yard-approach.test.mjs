import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture, DT, okay } from './helpers/shipbreakingYardFixture.mjs';
import { createShipbreakingYardPresentation } from '../src/features/shipbreakingYard/presentation.js';
import { SHIPBREAKING_YARD_SITE as SITE } from '../src/features/shipbreakingYard/layouts.js';
import * as encounter from '../src/data/encounters/8201-pro-yard.js';

function hail(h) {
  const resolved = [];
  encounter.runtime.fire({ registry: h.sim.registry, resolve: (_, outcome) => resolved.push(outcome),
    abort: (_, reason) => assert.fail(reason) }, { id: 'fly-by' }, h.s);
  assert.deepEqual(resolved, ['discovered']);
}

function bindDeck(h) {
  let prompt = null;
  const deck = {
    hasDecision: id => prompt?.id === id,
    offerDecision: spec => { prompt = spec; return true; },
    updateDecision: (id, spec) => { assert.equal(prompt.id, id); prompt = spec; return true; },
    resolveDecision: id => { if (prompt?.id === id) prompt = null; },
  };
  const adapter = createShipbreakingYardPresentation({ deckProvider: () => deck });
  adapter.init(h.sim.registry.ctx);
  return { current: () => prompt, dispose: () => adapter.destroy() };
}

function scan(h, entity) {
  h.s.player.targetId = entity.id;
  h.s.input.actions.scanPulse = true;
  h.sim.registry.get('scanner').update(DT, h.s);
  assert.equal(h.s.input.actions.scanPulse, false);
}

test('the Pallas charge point discovers Ceres work without opening a purchase decision on the gate', async () => {
  const h = await fixture({ discover: false, seed: 1, worldOwner: true });
  const deck = bindDeck(h);
  try {
    // Recorded Ceres to Pallas drive interruption. The ship has stopped
    // inside discovery range, outside all three slips and the scale.
    h.player.pos.set(-14345.0576171875, 0, 9152.87744140625);
    h.sim.registry.get('world').enterSector(SITE.sectorId, { continuous: true, noTeleport: true, placePlayer: false });
    const credits = h.s.player.credits;
    h.s.nav.executor = { engaged: true, status: 'transiting' };
    h.s.jump.state = 'CHARGING';
    h.owner.update(DT, h.s);
    const row = h.s.shipbreakingYard;
    assert.ok(row.discovered);
    assert.ok(Math.hypot(row.anchor.x - h.player.pos.x, row.anchor.z - h.player.pos.z) < SITE.discoveryRange);
    const scale = h.owner.receiver();
    assert.ok(Math.hypot(scale.x - h.player.pos.x, scale.z - h.player.pos.z) > 350);
    const ids = Object.keys(row.jobs);
    assert.equal(ids.length, 3);
    assert.equal(h.offers.length, 0, 'a through route can cross the discovery ring');
    hail(h);
    h.s.nav.executor = { engaged: false, status: 'interrupted', interruptReason: 'gate-combat_lock' };
    h.s.jump.state = 'IDLE';
    h.sim.bus.emit('combat:lockChanged', { targetId: h.player.id, locked: true });
    h.owner.update(DT, h.s);
    hail(h);
    h.sim.bus.emit('combat:lockChanged', { targetId: h.player.id, locked: false });
    h.owner.update(DT, h.s);
    hail(h);
    assert.equal(h.offers.length, 0, 'waiting or retrying in the gate is not an inspection');
    assert.equal(deck.current(), null);
    assert.equal(h.s.player.credits, credits);
    assert.deepEqual(Object.keys(row.jobs), ids);
    assert.ok(h.receipts.some(r => /scan/i.test(r.text)), 'a passing pilot learns how to return');
  } finally { deck.dispose(); h.close(); }
});

test('brake by a slip to browse, lose only the automatic offer to a lock, then scan and buy once', async () => {
  const h = await fixture({ discover: false });
  const deck = bindDeck(h);
  try {
    okay(h.owner.discover({ anchor: { x: 500, z: 500 } }));
    h.player.vel.set(0, 0, 90);
    h.owner.update(DT, h.s);
    assert.equal(h.offers.length, 0, 'a fast manual crossing does not invite');
    h.player.vel.set(0, 0, 0);
    h.s.nav.autopilot.active = true;
    await h.admit();
    assert.equal(h.offers.length, 0, 'the pilot has not taken manual control yet');
    h.s.nav.autopilot.active = false;
    h.s.nav.executor = { engaged: true, status: 'transiting' };
    h.tick();
    hail(h);
    assert.equal(h.offers.length, 0, 'a live route through a slip is not a request');
    h.s.nav.executor = null;
    h.s.jump.state = 'CHARGING';
    h.tick();
    assert.equal(h.offers.length, 0, 'charging a manual jump keeps the view clear');
    h.s.jump.state = 'IDLE';
    h.tick(3);
    assert.equal(h.offers.length, 1, 'manual braking inside the slips earns one catalog');
    assert.match(deck.current().headline, /SHIPBREAKING YARD/);
    const credits = h.s.player.credits;
    h.sim.bus.emit('combat:lockChanged', { targetId: h.player.id, locked: true });
    h.tick();
    assert.equal(deck.current(), null, 'an unsolicited decision lets go of the controls');
    assert.equal(h.s.player.credits, credits);
    h.sim.bus.emit('combat:lockChanged', { targetId: h.player.id, locked: false });
    h.tick(3);
    assert.equal(deck.current(), null);
    const scale = h.s.entityList.find(e => e.data?.identityKey === SITE.id + ':scale');
    scan(h, scale);
    assert.match(deck.current().headline, /SHIPBREAKING YARD/);
    deck.current().onChoose(deck.current().choices.find(c => c.label.startsWith('LARK')).id);
    assert.ok(deck.current().choices.some(c => c.id === 'accept'));
    h.sim.bus.emit('combat:lockChanged', { targetId: h.player.id, locked: true });
    h.tick();
    hail(h);
    assert.ok(deck.current().choices.some(c => c.id === 'accept'), 'a voluntary inspection survives the lock');
    deck.current().onChoose('accept');
    assert.equal(h.job().status, 'working');
    assert.equal(h.s.player.credits, credits - 80);
    const motor = h.body();
    h.s.simTime += 9;
    scan(h, scale);
    assert.match(deck.current().headline, /SHIPBREAKING YARD/, 'the scale still answers a paid skipper');
    assert.ok(deck.current().choices.some(c => /LARK.*WORKING/.test(c.label)));
    assert.equal(h.body().id, motor.id);
    assert.equal(h.s.player.credits, credits - 80);
  } finally { deck.dispose(); h.close(); }
});

test('a remote encounter can still give directions until flight resumes, and a station scan can ask again', async () => {
  const h = await fixture({ discover: false });
  const deck = bindDeck(h);
  try {
    const station = h.sim.spawn({ type: 'station', pos: { x: 400, z: 500 }, radius: 40,
      hull: 10000, mass: 1e9, data: { stationId: SITE.stationId } });
    okay(h.owner.discover({ anchor: { x: 1700, z: 800 } }));
    const courses = [];
    h.sim.bus.on('ui:setCourse', p => courses.push(p));
    hail(h);
    assert.ok(deck.current().choices.some(c => c.id === 'course'));
    assert.equal(courses.length, 0);
    h.s.nav.executor = { engaged: true, status: 'approaching' };
    h.owner.update(DT, h.s);
    assert.equal(deck.current(), null, 'engaging a route clears the ambient invitation');
    hail(h);
    assert.equal(deck.current(), null);
    scan(h, station);
    h.owner.update(DT, h.s);
    assert.ok(deck.current().choices.some(c => c.id === 'course'), 'a voluntary request stays readable');
    deck.current().onChoose('course');
    assert.equal(courses.length, 1);
    assert.equal(courses[0].autopilot, false);
    assert.deepEqual(courses[0].pos, h.owner.receiver().pos);
    assert.equal(deck.current(), null);
    assert.equal(h.s.shipbreakingYard.stats.spentCr, 0);
  } finally { deck.dispose(); h.close(); }
});
