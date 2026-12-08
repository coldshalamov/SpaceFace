// Telekinesis is the lead entry on the power bar (index 9, drawn first), its readiness the tile's own fill.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildOrdnanceGroups, readOrdnanceModel } from '../src/ui/orrery/hudAdapter.js';
import { createPowerRail, RAIL_SLOTS, TK_SLOT_INDEX, telekinesisFill } from '../src/ui/powerRail.js';
import { telekinesisRechargeFor } from '../src/data/telekinesis.js';
import { installDom } from './helpers/mini-dom.mjs';

function stateWith({ readyAt, device, simTime = 100 } = {}) {
  const entities = new Map();
  const player = { id: 7, alive: true, type: 'ship', hull: 60, hullMax: 120, data: { weapons: [] } };
  entities.set(7, player);
  return {
    playerId: 7, entities, entityList: [...entities.values()], simTime, fields: {},
    run: { ruleset: 'swarm' },
    input: device ? { promptDevice: device } : {},
    settings: {},
    player: { cargo: { items: {} }, ...(readyAt === undefined ? {} : { telekinesis: { readyAt } }) },
  };
}

test('Telekinesis is the first group on the bar, the rank is not renumbered', () => {
  const groups = buildOrdnanceGroups(null);
  assert.equal(groups[0].slots[0].id, String(TK_SLOT_INDEX));
  assert.equal(groups[0].name, 'Telekinesis');
  assert.equal(groups[0].slots[0].key, 'RMB');
  assert.deepEqual(RAIL_SLOTS.map((s) => s.index), [0, 1, 2, 3, 4, 5, 6]);
});

test('ready: full fill, ready state, right mouse key', () => {
  for (const readyAt of [undefined, 50, 100]) {
    const e = readOrdnanceModel(stateWith({ readyAt }), null, {})[String(TK_SLOT_INDEX)];
    assert.equal(e.state, 'ready');
    assert.equal(e.ready, 1);
    assert.equal(e.key, 'RMB');
    assert.equal(e.lead, true);
    assert.notEqual(e.hidden, true);
  }
});

test('half and cooling: fill rises as the recharge runs, from the one sim field', () => {
  const st = stateWith({ readyAt: 100 });
  const total = telekinesisRechargeFor(st, 1);
  st.player.telekinesis.readyAt = 100 + total / 2;
  const half = readOrdnanceModel(st, null, {})[String(TK_SLOT_INDEX)];
  assert.equal(half.state, 'cooldown');
  assert.ok(Math.abs(half.ready - 0.5) < 1e-9);
  assert.equal(half.cooldown, half.ready);
  st.player.telekinesis.readyAt = 100 + total * 0.9;
  const cooling = readOrdnanceModel(st, null, {})[String(TK_SLOT_INDEX)];
  assert.ok(cooling.ready < half.ready && cooling.ready > 0);
  assert.ok(cooling.cooldownSec >= 1);
  assert.deepEqual(telekinesisFill(stateWith({})), { fill: 1, remainingS: 0 });
});

test('pad prints the LB + X chord; phone prints the touch key', () => {
  const pad = readOrdnanceModel(stateWith({ device: 'gamepad' }), null, {})[String(TK_SLOT_INDEX)];
  assert.match(pad.key, /LB\s*\+\s*X/);
  const phone = readOrdnanceModel(stateWith({ device: 'touch' }), null, {})[String(TK_SLOT_INDEX)];
  assert.equal(phone.key, 'TAP');
});

test('not owned (Adventure before the Powers node) hides the tile', () => {
  const st = stateWith({});
  st.run = { ruleset: 'adventure' };
  assert.equal(readOrdnanceModel(st, null, {})[String(TK_SLOT_INDEX)].hidden, true);
});

test('the rail draws the lead tile first, with a fill bound to ready and the lead marker', () => {
  const dom = installDom();
  const rail = createPowerRail({ bindings: {} });
  rail.update({ [TK_SLOT_INDEX]: { state: 'cooldown', ready: 0.5 } }, 0);
  const html = rail.el.innerHTML;
  assert.ok(html.indexOf('data-slot="9"') >= 0 && html.indexOf('data-slot="9"') < html.indexOf('data-slot="1"'), 'lead first');
  assert.match(html, /data-rail-lead="1"/);
  assert.match(html, /width:50%/);
  if (dom && typeof dom.restore === 'function') dom.restore();
});
