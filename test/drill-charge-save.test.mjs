import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { drill, CHARGE_COST_CR, CHARGE_FUSE_S } from '../src/systems/drill.js';
import { economy } from '../src/systems/economy.js';
import { campaignFlight } from './helpers/campaignStore.mjs';

async function plant(t, { stock = 0 } = {}) {
  const h = await campaignFlight(t, [economy, drill]);
  const { sim, state } = h;
  const rig = sim.registry.get('drill');
  const rock = sim.spawn({ type: 'asteroid', radius: 8, mass: 200, pos: { x: 90, z: 10 },
    data: { yieldU: 20, chargeStock: stock } });
  const starts = [], blasts = [], debits = [];
  const completed = new Promise((resolve, reject) => {
    sim.bus.on('save:completed', resolve);
    sim.bus.on('save:error', event => reject(new Error(event.failure || event.reason)));
  });
  sim.bus.on('save:started', event => starts.push(event.reason));
  sim.bus.on('drill:chargeBlast', event => blasts.push({ ...event, rockId: state.drill.asteroidId }));
  sim.bus.on('economy:chargeCredits', event => debits.push(event.amount));
  const credits = state.player.credits - (stock ? 0 : CHARGE_COST_CR);
  state.ui.screenStack.push('drill');
  assert.ok(rig.begin(rock.id, { requestId: 7, asteroidGeneration: rock.occupantGeneration }));
  assert.ok(rig.armCharge());
  assert.ok(rig.plantCharge());
  assert.equal(state.player.credits, credits);
  for (let i = 0; i < 20; i++) rig.tickInput({}, 1 / 60);
  const charge = structuredClone(state.drill.charge);
  assert.ok(charge.fuse > 0 && charge.fuse < CHARGE_FUSE_S);
  return { ...h, rig, rock, charge, credits, starts, blasts, debits, completed };
}

async function checkWrite(h, slot, reason) {
  const receipt = await h.completed;
  assert.equal(receipt.ok, true);
  assert.equal(receipt.slot, slot);
  assert.equal(h.state.save.lastWriteOk.trigger, reason);
  assert.deepEqual(h.starts, [reason]);
  assert.deepEqual(h.blasts, []);
  assert.deepEqual(h.state.drill.charge, h.charge, 'saving left the live fuse and footprint alone');
  const { data } = JSON.parse(await h.save.exportSlotAsync(slot));
  assert.equal(data.player.credits, h.credits);
  assert.equal(data.drill.asteroidId, h.rock.id);
  assert.equal(data.drill.charge.paid, true);
  assert.equal(data.drill.charge.fuse, h.charge.fuse);
  assert.deepEqual(data.drill.charge.pattern, h.charge.pattern);
}

async function checkLoad(h, slot) {
  assert.equal(await h.save.load(slot), true);
  assert.equal(h.state.drill, null, 'Continue closes the board and returns to flight');
  assert.equal(h.blasts.length, 1);
  const [blast] = h.blasts;
  assert.equal(blast.col, h.charge.col);
  assert.equal(blast.row, h.charge.row);
  assert.ok(blast.broken > 0);
  const rock = h.state.entities.get(blast.rockId);
  assert.notEqual(rock, h.rock);
  assert.equal(rock.data.boreSeed, h.rock.data.boreSeed);
  assert.equal(rock.data.drillScars.length, blast.broken);
  assert.equal(h.state.player.credits, h.credits);
  return rock;
}

test('the interval autosave preserves a paid fuse and load settles it once on the restored rock', async t => {
  const h = await plant(t);
  h.state.settings.gameplay.autosaveIntervalS = 120;
  h.save.update(1 / 60, h.state);
  await checkWrite(h, 'auto', 'interval');
  await checkLoad(h, 'auto');
  assert.deepEqual(h.debits, [CHARGE_COST_CR]);
  assert.equal(await h.save.saveAsync('quick'), true);
  assert.equal(await h.save.load('quick'), true);
  assert.equal(h.blasts.length, 1, 'a new save after settlement cannot repeat the blast');
});

test('F5 and quickload preserve a spent stock puck without a wallet charge', async t => {
  const h = await plant(t, { stock: 2 });
  h.sim.bus.emit('game:save', { slot: 'quick' });
  await checkWrite(h, 'quick', 'manual');
  const rock = await checkLoad(h, 'quick');
  assert.equal(rock.data.chargeStock, 1);
  assert.deepEqual(h.debits, []);
});

test('exit to menu and Continue keep the paid cut through the board teardown', async t => {
  const h = await plant(t);
  h.state.mode = 'paused';
  h.sim.bus.on('game:exitToMenu', () => { h.state.mode = 'menu'; });
  h.sim.bus.emit('game:exitToMenu', { source: 'pause' });
  h.rig.end({ requestId: 7 }); // pause._toMenu closes the board after the exit emit
  await checkWrite(h, 'auto', 'exit_to_menu');
  await checkLoad(h, 'latest');
  assert.deepEqual(h.debits, [CHARGE_COST_CR]);
});

test('loading a pre-charge save discards the outgoing fuse without firing it', async t => {
  const h = await plant(t);
  const old = JSON.parse(readFileSync(new URL('./fixtures/saves/continue-v32-free.json', import.meta.url)));
  assert.equal(Object.hasOwn(old.data, 'drill'), false);
  assert.equal(h.save.loadEnvelope(old, 'old'), true);
  assert.equal(h.state.drill, null);
  assert.deepEqual(h.blasts, []);
});
