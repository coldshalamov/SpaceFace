#!/usr/bin/env node
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cargo } from '../src/systems/cargo.js';
import { mining } from '../src/systems/mining.js';
import { jettisonImpulse } from '../src/systems/jettisonImpulse.js';
import { MASSLINE2_FLAGS } from '../src/data/featureFlags.js';
import { COMMODITIES } from '../src/data/commodities.js';
import { PERSISTENT_CARGO } from '../src/data/narrative.js';
import { manifestSummary } from '../src/ui/hud.js';

const source = readFileSync(new URL('../src/ui/hud.js', import.meta.url), 'utf8');

assert.match(
  source,
  /function cargoDisplayName\(id\)/,
  'HUD cargo panel must keep a shared player-facing cargo display-name helper',
);
for (const commodity of [...COMMODITIES, ...PERSISTENT_CARGO]) {
  assert.equal(manifestSummary({ data: { manifest: [{ id: commodity.id, qty: 3 }] } }), `${commodity.name} ×3`,
    `the shared cargo-name resolver must preserve authored copy for ${commodity.id}`);
}
assert.match(
  source,
  /PERSISTENT_CARGO_BY_ID/,
  'persistent cargo names must still resolve from narrative data',
);
const bagSource = readFileSync(new URL('../src/ui/cargoBag.js', import.meta.url), 'utf8');
assert.match(bagSource, /Personal effects stay aboard/, 'personal effects must remain protected from the bag drop');
assert.match(bagSource, /Drop sealed freight\?/, 'the bag must ask the sealed-freight question itself');
assert.match(bagSource, /Jettisoned ' \+ p\.amount[\s\S]*bagItemName\(\{ commodityId: p\.commodityId \}\)/, 'the bag drop toast must use authored commodity names, not raw cargo ids');

// Regression: dumped cargo used to spawn inside the mining collector/magnet, so the same units
// were re-collected on the next tick while jettisonImpulse still granted dv. The dump now
// spawns a colliding persistent payload pod (not a TTL pickup); the deterministic embargo is
// enforced by mining._updatePickups for both types, and physics contact collection only ever
// handles type 'pickup', so the embargo cannot be bypassed on the contact path.
{
  const handlers = new Map();
  const bus = {
    on(name, fn) { const list = handlers.get(name) || []; list.push(fn); handlers.set(name, list); return () => {}; },
    emit(name, payload) { for (const fn of handlers.get(name) || []) fn(payload, name); },
  };
  const player = {
    id: 1, type: 'ship', alive: true, team: 0, radius: 6, mass: 20, rot: 0,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, flags: {}, data: {},
  };
  const state = {
    mode: 'flight', tick: 20, simTime: 5, playerId: 1,
    entities: new Map([[1, player]]), entityList: [player], entityIndex: null,
    input: { fireGroup: null }, rng: () => 0.5,
    player: {
      cargo: { items: { cmdty_ore_iron: 4 }, usedVolume: 4, usedMass: 3.2, capVolume: 40, capMass: 60 },
      magnetRange: 420, miningBeam: null, moduleInventory: [], tether: { active: false },
    },
  };
  let nextId = 2;
  const impulses = [];
  const helpers = {
    spawnEntity(spec) {
      const e = { id: nextId++, alive: true, flags: {}, data: {}, ...spec };
      state.entities.set(e.id, e); state.entityList.push(e); return e;
    },
    combatPhysics: { applyImpulse(input) { impulses.push(input); return true; } },
  };
  const cargoSystem = Object.create(cargo);
  const miningSystem = Object.create(mining);
  const impulseSystem = Object.create(jettisonImpulse);
  const registry = { get: (name) => (name === 'cargo' ? cargoSystem : null) };
  cargoSystem.init({ state, bus, helpers, registry });
  miningSystem.init({ state, bus, helpers, registry });
  const savedFlags = { ...MASSLINE2_FLAGS };
  MASSLINE2_FLAGS.enabled = true;
  MASSLINE2_FLAGS.jettisonImpulse = true;
  try {
    impulseSystem.init({ state, bus, helpers, registry });
    assert.equal(cargoSystem.jettison('cmdty_ore_iron', 4), 4);
    const pickup = state.entityList.find((e) => e.type === 'payload' && e.data.jettisonedCargo);
    assert.ok(pickup && pickup.data.jettisonedCargo && pickup.data.pickupEmbargoUntil > state.simTime,
      'dumped cargo must carry a deterministic collection embargo');
    assert.ok(pickup.pos.x < -(player.radius + pickup.radius), 'dumped cargo must start safely aft');
    assert.equal(pickup.collides, true, 'the jettisoned pod is a colliding physical body from birth');
    miningSystem._updatePickups(1 / 60, state);
    assert.equal(pickup.alive, true, 'dumped cargo must not be immediately re-collected');
    assert.equal(state.player.cargo.items.cmdty_ore_iron || 0, 0, 'the hold stays empty after the kick');
    assert.equal(impulses.length, 1, 'one dump grants exactly one reaction impulse');

    state.simTime = pickup.data.pickupEmbargoUntil + 0.01;
    pickup.pos.x = player.pos.x; pickup.pos.z = player.pos.z;
    miningSystem._updatePickups(1 / 60, state);
    assert.equal(pickup.alive, false, 'expired dumped cargo can be recovered normally');
    assert.equal(state.player.cargo.items.cmdty_ore_iron, 4, 'later recovery returns through cargo ownership');
  } finally {
    Object.assign(MASSLINE2_FLAGS, savedFlags);
  }
}

console.log('Cargo display copy checks OK');
