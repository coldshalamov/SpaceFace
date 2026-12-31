import assert from 'node:assert/strict';
import { test } from 'node:test';
import { flightV3 } from '../src/systems/flightV3.js';
import { actions } from '../src/systems/actions.js';
import { physics } from '../src/core/physics.js';
import { weapons } from '../src/systems/weapons.js';
import { tumbleStates } from '../src/systems/tumbleStates.js';
import { collisionConsequences } from '../src/systems/collisionConsequences.js';
import { massSeed } from '../src/systems/massSeed.js';
import { bombs as bombBay } from '../src/systems/bombs.js';
import { impulseCharges } from '../src/systems/impulseCharges.js';
import { SWARM_RANK_PIN_ID as PIN, SWARM_RANK_BOMB_ID as BOMB } from '../src/data/swarmRanks.js';
import * as L from '../src/core/battle/battleLayout.js';
import { createLightRowView } from '../src/render/lightCrowd.js';
import { powerPreviewPlan } from '../src/data/powerPreview.js';
import { fight } from './helpers/swarmPowerFight.mjs';

const BASE_PIN = 'bruiser_stagger', BASE_BOMB = 'rigger_long_reel_rank';

async function room(t, card) {
  const h = fight(t, [card], { seed: card === PIN || card === BASE_PIN ? 2 : 20, beforeArena: [actions, flightV3,
    tumbleStates, collisionConsequences, weapons, bombBay, impulseCharges, massSeed], beforeBattle: [physics] });
  const { state, sim } = h;
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  assert.ok(await sim.registry.get('physics').prepareBackend(state, { reset: true }));
  const outcomes = [], charges = [], bombs = [], damage = [];
  sim.bus.on('presentation:powerOutcome', p => outcomes.push(p.result));
  sim.bus.on('charge:detonated', p => charges.push({ tick: state.tick, trigger: p.trigger, ...p.pos }));
  sim.bus.on('bombs:detonated', p => bombs.push({ tick: state.tick, trigger: p.trigger }));
  sim.bus.on('combat:damage', p => damage.push({ id: p.targetId, kind: p.origin?.kind, hull: p.hullDamage }));
  const daisy = () => charges.filter(e => e.trigger === 'daisy_chain');
  return Object.assign(h, { outcomes, charges, bombs, damage, daisy });
}

function fire(h, target) {
  const input = h.sim.registry.get('input');
  input.ingestLaneDomEvent({ type: 'cursorProjection', x: target.pos.x, z: target.pos.z, active: true });
  input.ingestLaneDomEvent({ type: 'mousedown', button: 0 });
  h.sim.step();
  input.ingestLaneDomEvent({ type: 'mouseup', button: 0 });
  h.sim.runTicks(32);
  const direct = h.damage.filter(e => e.id === target.id && e.kind === 'weapon');
  assert.equal(direct.length, 1);
  assert.ok(direct[0].hull > 0);
  return direct[0].hull;
}

function picture(table) {
  const { world: w, origin } = table;
  w.call.publish();
  const lightCount = w.h[L.H_PN];
  return { light: w.p.slice(0, lightCount * L.P_W), lightCount, lightOriginX: origin.x, lightOriginZ: origin.z };
}

function asDrawn(state, slotA, slotB) {
  // The page has no battle table. Its only source of velocity is the two published frames.
  const view = createLightRowView(() => ({ slotA, slotB, alpha: 1, spanS: 1 / 60 }));
  return { ...state, render: { rowBody: view.body, rowsNear: view.near } };
}

const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 0.001, `${actual} should be ${expected}`);

for (const style of ['light', 'full', 'unranked']) {
  test(`Pin holds a Wasp in place and only ranked gunfire arcs (${style})`, async t => {
    const h = await room(t, style === 'unranked' ? BASE_PIN : PIN);
    const full = style === 'full' ? h.fullWasp(160, 0) : null;
    if (!full) h.spawn(160, 0);
    h.spawn(160, 48);
    h.spawn(160, -65);
    h.sim.step();
    const table = h.sim.helpers.lightTable(), { body, mark } = table.world;
    const gen = mark.GEN[0];
    h.state.input.aimWorld = { x: 160, z: 0 };
    const drawn = asDrawn(h.state, null, picture(table));
    const expected = full ? full.id : `light:0:${gen}`;
    assert.equal(powerPreviewPlan(drawn, 'pin').targetId, expected);
    assert.equal(powerPreviewPlan(h.state, 'pin').targetId, expected);
    assert.equal(mark.CLASS[0], L.ENEMY, 'a preview never lifts a row');
    h.cast('Digit3', 160, 0);
    h.sim.runTicks(40); // longer than the ordinary hand-off back to Blood
    assert.ok(h.outcomes.includes('staked'));
    if (!full) assert.equal(mark.CLASS[0], L.HELD);
    const anchor = h.state.entities.get(h.state.massSeedStakes.list[0].targetId);
    assert.ok(anchor && Math.abs(anchor.pos.x - 160) < 2);
    const id = anchor.id, original = anchor.hull;
    const hit = fire(h, anchor);
    close(anchor.hull, original - hit);
    for (const i of full ? [0, 1] : [1, 2]) {
      close(body.HULLMAX[i] - body.HULL[i], style === 'unranked' ? 0 : hit / 2);
    }
    if (style === 'light') {
      h.sim.runTicks(230);
      assert.equal(h.state.massSeedStakes.list.length, 0);
      assert.ok(!h.state.entities.has(id));
      assert.equal(mark.CLASS[0], L.ENEMY);
      assert.equal(mark.GEN[0], gen);
      close(body.HULL[0], original - hit);
    }
  });
}

test('Pin shares three arc slots across a mixed pack and skips a fourth ship in reach', async t => {
  const h = await room(t, PIN);
  const extra = h.fullWasp(160, 45);
  h.spawn(160, 0); h.spawn(160, 85); h.spawn(160, -65); h.spawn(245, 115);
  h.sim.step();
  const table = h.sim.helpers.lightTable(), { body } = table.world;
  h.cast('Digit3', 160, 0);
  h.sim.runTicks(40);
  const target = h.state.entities.get(h.state.massSeedStakes.list[0].targetId);
  const hit = fire(h, target);
  assert.equal(h.damage.filter(e => e.kind === 'cardset_pin_arc' && e.id === extra.id && e.hull > 0).length, 1);
  for (const i of [1, 2]) close(body.HULLMAX[i] - body.HULL[i], hit / 2);
  assert.ok(Math.hypot(table.x(3) - target.pos.x, table.z(3) - target.pos.z) < 140);
  assert.equal(body.HULL[3], body.HULLMAX[3]);
});

test('a Pin miss outside the Wasp edge and pickup pad still plants a swing post', async t => {
  const h = await room(t, PIN);
  h.spawn(160, 0);
  h.sim.step();
  h.state.input.aimWorld = { x: 160, z: 32 };
  assert.equal(powerPreviewPlan(h.state, 'pin').targetId, null);
  h.cast('Digit3', 160, 32);
  h.sim.runTicks(31);
  assert.deepEqual(h.outcomes, ['post']);
  assert.equal(h.sim.helpers.lightTable().world.mark.CLASS[0], L.ENEMY);
});

function commandBomb(h) {
  h.spawn(-65, 0); h.spawn(-70, 48); h.spawn(-70, -65);
  h.sim.step();
  h.cast('Digit4', 100, 0);
  h.sim.runTicks(36);
  h.cast('Digit4', 100, 0);
  h.sim.runTicks(12);
  assert.equal(h.bombs.length, 1);
  assert.equal(h.bombs[0].trigger, 'command');
  assert.equal(h.deaths.length, 1);
  assert.equal(h.deaths[0].cause, 'explosive');
  assert.ok(h.deaths[0].credited);
}

test('Bomb kills through a moving pack, pays each victim once and stops after three generations', async t => {
  const h = await room(t, BOMB);
  let first;
  h.sim.bus.on('light:killed', receipt => { first ??= receipt; });
  commandBomb(h);
  const { x, z } = h.deaths[0], due = h.bombs[0].tick + 36;
  assert.deepEqual(h.state.run.telemetry.bombDaisy, [{ x, z, at: due, gen: 2 }]);
  h.sim.runTicks(due - h.state.tick - 1);
  assert.equal(h.daisy().length, 0);
  h.sim.step();
  assert.deepEqual(h.daisy().map(e => [e.tick, e.x, e.z]), [[due, x, z]]);
  assert.equal(h.deaths.length, 3);
  const next = h.state.run.telemetry.bombDaisy;
  assert.deepEqual(next, h.deaths.slice(1).map(d => ({ x: d.x, z: d.z, at: due + 36, gen: 3 })));
  h.sim.runTicks(24);
  h.spawn(next[0].x, next[0].z); // a recycled slot is a new victim
  h.sim.runTicks(48);
  assert.deepEqual(h.daisy().map(e => e.tick), [due, due + 36, due + 36]);
  assert.equal(h.deaths.length, 4);
  assert.equal(new Set(h.deaths.map(d => d.key)).size, 4);
  assert.ok(h.deaths.every(d => d.cause === 'explosive' && d.credited));
  assert.deepEqual(h.awards.map(a => a.killReward.count), [1, 2, 1]);
  assert.equal(h.state.run.telemetry.bombDaisy.length, 0);
  h.sim.bus.emit('light:killed', first);
  assert.equal(h.awards.length, 3);
  assert.equal(h.state.run.telemetry.bombDaisy.length, 0);
});

test('a full hull proximity kill plants one ranked Bomb at the victim and the cookoff plants none', async t => {
  const h = await room(t, BOMB);
  const target = h.fullWasp(-50, 0);
  const id = target.id;
  h.spawn(-70, 48); h.spawn(-70, -65);
  h.sim.step();
  h.cast('Digit4', 100, 0);
  h.sim.runTicks(140);
  assert.ok(h.damage.some(e => e.id === id && e.kind === 'bomb' && e.hull > 0));
  assert.equal(h.bombs[0].trigger, 'proximity');
  assert.equal(h.charges.filter(e => e.trigger === 'light_cookoff').length, 1);
  assert.deepEqual(h.daisy().map(e => [e.tick, e.x, e.z]), [[h.bombs[0].tick + 36, -50, 0]]);
  assert.deepEqual(h.awards.map(a => a.killReward.count), [1, 2]);
});

test('unranked Bomb kills still pay without a second blast', async t => {
  const h = await room(t, BASE_BOMB);
  commandBomb(h);
  h.sim.runTicks(90);
  assert.equal(h.daisy().length, 0);
  assert.equal(h.deaths.length, 1);
  assert.deepEqual(h.awards.map(a => a.killReward.count), [1]);
});

test('a cargo Bomb sticks to the same moving Wasp shown in the preview and detonates only once', async t => {
  const h = await room(t, BOMB);
  h.state.player.cargo = { items: { cmdty_impulse_charge: 2 }, usedVolume: 2, usedMass: 1, capVolume: 40, capMass: 40 };
  h.spawn(120, 0);
  h.sim.runTicks(31);
  const table = h.sim.helpers.lightTable(), { body, mark } = table.world;
  const a = picture(table);
  h.sim.step();
  const b = picture(table);
  const key = `light:0:${mark.GEN[0]}`;
  const aim = { x: 120, z: -30 };
  h.state.input.aimWorld = aim;
  const drawn = asDrawn(h.state, a, b);
  assert.ok(Math.hypot(body.VX[0], body.VZ[0]) > 35);
  assert.equal(powerPreviewPlan(drawn, 'bomb').targetId, key);
  assert.equal(powerPreviewPlan(h.state, 'bomb').targetId, key);
  assert.equal(mark.CLASS[0], L.ENEMY);
  h.cast('Digit4', aim.x, aim.z);
  const plate = h.state.entityList.find(e => e.type === 'charge');
  assert.ok(plate && !plate.data.armed);
  for (let n = 0; n < 60 && !plate.data.armed; n++) h.sim.step();
  assert.ok(plate.data.armed);
  const host = h.state.entities.get(plate.data.hostId);
  assert.equal(host?.data.lightRow.gen, mark.GEN[0]);
  assert.equal(host.data.lightRow.slot, 0);
  h.sim.runTicks(40);
  assert.equal(mark.CLASS[0], L.HELD);
  assert.equal(plate.data.hostId, host.id);
  h.cast('Digit4', aim.x, aim.z);
  h.sim.runTicks(80);
  assert.deepEqual(h.charges.map(e => e.trigger), ['manual', 'daisy_chain']);
  assert.equal(h.daisy()[0].tick, h.charges[0].tick + 36);
  assert.deepEqual(h.deaths.map(e => [e.key, e.cause, e.credited]), [[key, 'explosive', true]]);
  assert.deepEqual(h.awards.map(a => a.killReward.count), [1]);
  assert.equal(h.state.player.cargo.items.cmdty_impulse_charge, 1);
});
