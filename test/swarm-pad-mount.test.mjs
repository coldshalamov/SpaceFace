import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { getCombatKernel } from '../src/combat/kernel.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { survivalArena } from '../src/systems/survivalArena.js';
import { FOUNDRY_ARENA_ID } from '../src/systems/swarmArena.js';
import { runSession as runSessionProto } from '../src/systems/runSession.js';
import { ships as shipsProto, buildSlotList } from '../src/systems/ships.js';
import { SHIPS } from '../src/data/ships.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import { offerDraft } from '../src/data/survivalDraft.js';
import { SWARM_FLOOR_ARM_REQUEST, swarmFloorPadQuote } from '../src/data/swarmFloor.js';
import { makeFields } from './helpers/cryoFields.mjs';

const PULSE = 'wpn_pulse_laser_s';
const CONCUSSION = 'wpn_concussion_cannon_s';
const AUTOCANNON = 'wpn_autocannon_s';
const HORNET_SLOTS = buildSlotList(SHIPS.find((s) => s.id === 'ship_hornet'));

// A fresh hornet in the cradle: starter pulse laser on the lowest-index weapon slot, the two
// remaining mounts open — the authored swarm starting kit.
function starterShip() {
  const fittings = Array(HORNET_SLOTS.length).fill(null);
  fittings[0] = PULSE;
  return { defId: 'ship_hornet', fittings };
}

/**
 * The floor's real owners: survivalArena hosts the floor director, runSession is the purse,
 * ships is the fitting owner. Only the entity bag and the fields ledger are stubs.
 */
function boot({ seed = 7, credits = 0 } = {}) {
  const state = createGameState(seed);
  const rawBus = createBus();
  const bus = {
    on: rawBus.on.bind(rawBus), off: rawBus.off.bind(rawBus), once: rawBus.once.bind(rawBus),
    emit: rawBus.emit.bind(rawBus),
  };
  let nextId = 1;
  const helpers = {
    spawnEntity(spec) {
      const entity = {
        ...spec, id: spec.id ?? nextId++, alive: true,
        pos: spec.pos ? { x: spec.pos.x, z: spec.pos.z } : { x: 0, z: 0 },
        vel: spec.vel ? { x: spec.vel.x, z: spec.vel.z } : { x: 0, z: 0 },
      };
      state.entities.set(entity.id, entity);
      state.entityList.push(entity);
      return entity;
    },
  };
  const ships = Object.assign({}, shipsProto);
  const session = Object.assign({}, runSessionProto);
  const ctx = {
    state, bus, helpers,
    registry: { get: (name) => name === 'fields' ? makeFields() : name === 'ships' ? ships : null },
  };
  ships.init(ctx);
  session.init(ctx);
  survivalArena.init(ctx);

  const owned = starterShip();
  state.player.ownedShips = [owned];
  state.player.activeShipIndex = 0;
  const pilot = helpers.spawnEntity({
    type: 'ship', team: 1, mass: 60, radius: 10, hull: 200, hullMax: 200,
    pos: { x: 0, z: -600 },
    data: { defId: 'ship_hornet', fittings: owned.fittings },
  });
  state.playerId = pilot.id;

  const run = createRunState({ kind: 'survival', ruleset: SWARM_RULESET, seed });
  run.arenaId = FOUNDRY_ARENA_ID;
  run.wave = 3;
  run.phase = 'active';
  state.run = run;
  state.simTime = 0;
  state.tick = 0;
  if (credits > 0) bus.emit('run:awardRequested', { credits, reason: 'test_stake' });
  const kernel = getCombatKernel(ctx);

  const events = { bought: [], refused: [], spent: [], toasts: [] };
  bus.on('swarm:floorPadBought', (p) => events.bought.push({ ...p }));
  bus.on('swarm:floorPadRefused', (p) => events.refused.push({ ...p }));
  bus.on('run:spent', (p) => events.spent.push({ ...p }));
  bus.on('toast', (p) => events.toasts.push({ ...p }));

  // Round 3 lights both wall guns. The install fires synchronously inside this emit.
  bus.emit('run:wavePlanned', { wave: 3, plan: planWave({ seed, arenaId: FOUNDRY_ARENA_ID, wave: 3 }) });

  const padById = (padId) => state.entityList.find(
    (e) => e && e.alive !== false && e.data?.swarmFloorPad?.padId === padId) || null;

  // The event physics publishes on a body-overlap acceptance ask, mirrored exactly.
  function collect(pad) {
    Object.assign(pilot.pos, pad.pos);
    bus.emit(SWARM_FLOOR_ARM_REQUEST, swarmFloorPadQuote(pad));
    bus.emit('pickup:collected', {
      pickupId: pad.id, collectorId: state.playerId,
      kind: pad.data.kind, amount: pad.data.amount,
      pos: { x: pad.pos.x, z: pad.pos.z },
    });
  }

  return {
    state, bus, ships, events, owned, padById, collect,
    destroy() { survivalArena.destroy(); session.destroy(); kernel.dispose(); },
  };
}

function rearm(h, wave) {
  h.state.run.wave = wave;
  h.bus.emit('run:wavePlanned', { wave, plan: planWave({ seed: 7, arenaId: FOUNDRY_ARENA_ID, wave }) });
}

/**
 * The authored starter after ordinary Swarm shopping: the Concussion from the NE pad (over the
 * starter Pulse), then the two open mounts filled the way the Bench fills one — the armory
 * seam the pad itself commits through. Next round the one-round swap-back rack is a wall gun
 * again. Every mount a wall gun can take is full; the primary is the Concussion.
 */
function fullHornet(h) {
  let ne = h.padById('foundry-gun-ne');
  h.bus.emit('run:awardRequested', { credits: 3000, reason: 'test_stake' });
  assert.equal(ne.data.swarmFloorPad.fitPreview, 'Replaces Pulse Laser S');
  h.collect(ne);
  assert.equal(h.owned.fittings[0], CONCUSSION, 'the NE pad sells the Concussion over the starter Pulse');
  assert.equal(h.ships.fitModule({ slotIndex: 1, defId: PULSE, swarmGrant: true }), true);
  assert.equal(h.ships.fitModule({ slotIndex: 2, defId: AUTOCANNON, swarmGrant: true }), true);
  rearm(h, 4);
  ne = h.padById('foundry-gun-ne');
  assert.ok(ne, 'the NE gun is lit again next round');
  return { ne };
}

test('with every mount full, the pad sells a second copy of the primary over another gun', () => {
  const h = boot();
  try {
    const { ne } = fullHornet(h);
    assert.deepEqual(h.owned.fittings.slice(0, 3), [CONCUSSION, PULSE, AUTOCANNON]);
    assert.equal(ne.data.swarmFloorPad.fitPreview, 'Replaces Pulse Laser S',
      'the pad names the mount it would use instead of refusing it as "Already fitted"');
    const before = h.state.run.credits;
    const buys = h.events.bought.length;
    h.collect(ne);
    assert.equal(h.events.bought.length, buys + 1, 'one purchase');
    const bought = h.events.bought.at(-1);
    assert.equal(h.state.run.credits, before - bought.price, 'debited exactly the receipt price, once');
    assert.ok(bought.price > 0, 'the sale keeps its quoted price');
    assert.equal(h.events.spent.length, 2, 'one spend receipt per sale: the setup purchase and this one');
    assert.equal(bought.slotIndex, 1);
    assert.equal(bought.defId, CONCUSSION);
    assert.equal(h.owned.fittings[0], CONCUSSION, 'the primary is untouched');
    assert.equal(h.owned.fittings[1], CONCUSSION, 'the second copy lands on the other gun');
    assert.equal(h.owned.fittings[2], AUTOCANNON);
    assert.ok(h.state.player.moduleInventory.some((item) => item && item.defId === PULSE),
      'the displaced Pulse goes to spares');
    assert.equal(h.events.refused.length, 0, 'nothing refused');
    assert.match(ne.data.swarmFloorPad.label, /^SWAP BACK/, 'the pad offers the one-round swap back');
  } finally { h.destroy(); }
});

test('the same purchase is legal at the Bench and the armory seam on the same ship', () => {
  const h = boot();
  try {
    fullHornet(h);
    assert.deepEqual(h.owned.fittings.slice(0, 3), [CONCUSSION, PULSE, AUTOCANNON]);
    // The Swarm draft sells a battery of a favourite gun and targets the other gun's mount.
    // Its shelf is a seeded shuffle of the eligible set, so look over fixed shelves.
    let twin = null;
    for (let shelf = 1; shelf <= 300 && !twin; shelf++) {
      const draft = offerDraft({
        seed: shelf, wave: 10, hullId: 'ship_hornet', ruleset: SWARM_RULESET,
        fittings: h.owned.fittings.slice(), count: 60,
      });
      assert.equal(draft.ok, true, draft.reason);
      twin = draft.offers.find((offer) => offer.defId === CONCUSSION) || null;
    }
    assert.ok(twin, 'the Bench offers the gun the pad used to call "Already fitted"');
    assert.equal(twin.slotIndex, 1);
    assert.equal(twin.replaces, PULSE);
    // ships.fitModule — the seam the pad commits through — has no such refusal either.
    assert.equal(h.ships.fitModule({ slotIndex: 1, defId: CONCUSSION, swarmGrant: true }), true);
    assert.equal(h.owned.fittings[1], CONCUSSION);
  } finally { h.destroy(); }
});

test('a hull already carrying this gun in every mount has nothing to replace', () => {
  const h = boot();
  try {
    const { ne } = fullHornet(h);
    for (const slotIndex of [1, 2]) {
      assert.equal(h.ships.fitModule({ slotIndex, defId: CONCUSSION, swarmGrant: true }), true);
    }
    assert.deepEqual(h.owned.fittings.slice(0, 3), [CONCUSSION, CONCUSSION, CONCUSSION]);
    assert.equal(ne.data.swarmFloorPad.fitPreview, 'Already fitted');
    const before = h.state.run.credits;
    h.collect(ne);
    assert.equal(h.state.run.credits, before, 'no charge for replacing a gun with itself');
    assert.equal(h.events.refused.at(-1)?.reason, 'cannot_mount');
    assert.deepEqual(h.owned.fittings.slice(0, 3), [CONCUSSION, CONCUSSION, CONCUSSION]);
  } finally { h.destroy(); }
});

test('the primary replace and the empty-mount fill keep their law', () => {
  const h = boot();
  try {
    const ne = h.padById('foundry-gun-ne');
    // Starter: primary Pulse, two mounts open. A different gun still replaces the primary.
    assert.equal(ne.data.swarmFloorPad.fitPreview, 'Replaces Pulse Laser S');
    h.bus.emit('run:awardRequested', { credits: 3000, reason: 'test_stake' });
    h.collect(ne);
    assert.equal(h.events.bought.at(-1).slotIndex, 0, 'the primary is the mount replaced');
    assert.deepEqual(h.owned.fittings.slice(0, 3), [CONCUSSION, null, null]);
    // Next round: a duplicate of the primary fills the open mount before any occupied one.
    rearm(h, 4);
    const again = h.padById('foundry-gun-ne');
    assert.equal(again.data.swarmFloorPad.fitPreview, 'Fits empty slot 2');
    h.collect(again);
    assert.equal(h.events.bought.at(-1).slotIndex, 1);
    assert.deepEqual(h.owned.fittings.slice(0, 3), [CONCUSSION, CONCUSSION, null]);
  } finally { h.destroy(); }
});
