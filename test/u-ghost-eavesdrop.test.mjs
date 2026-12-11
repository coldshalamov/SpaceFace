import test from 'node:test';
import assert from 'node:assert/strict';

// fh2-u-ghost-eavesdrop: run cold beside a pack to overhear its destination order, then spend
// the cold state on one spoofed order that reroutes the pack into a chosen hazard. Every test
// drives the real producers: the cloak system engages from the real toggle action, band radio
// overhears on its own scan, the pack's awareness comes from the real senses machine, and the
// spoof arrives on the same bus events the radio tuner emits.

import { cloak, isPlayerColdDark, coldBesideEntities } from '../src/systems/cloak.js';
import {
  bandRadio, normalizeBandRadioState, GHOST_DWELL_S,
} from '../src/systems/bandRadio.js';
import {
  evaluateAdventureSense, adventureSenseFor, adventureSenseSteeringOverride,
  spoofedOrderFor, resetAdventureSenses, SENSE_STATE, SUSPICIOUS_ALERT_S,
} from '../src/ai/adventureSenses.js';
import { shapeAdventureSenseManeuverRequest } from '../src/systems/tacticalAI.js';
import { rockStreamFrontRow } from '../src/data/environmentalMachinery.js';

function makeBus() {
  const handlers = new Map();
  const log = [];
  return {
    log,
    on(name, fn) {
      if (!handlers.has(name)) handlers.set(name, new Set());
      handlers.get(name).add(fn);
      return () => handlers.get(name)?.delete(fn);
    },
    emit(name, payload) {
      log.push([name, payload]);
      for (const fn of [...(handlers.get(name) || [])]) fn(payload);
    },
  };
}

function packShip(id, x, z) {
  return {
    id, type: 'ship', alive: true, team: 1, hull: 100, hullMax: 100,
    pos: { x, z },
    data: {
      ai: {
        wingId: 'wing_ghost_1', archetype: 'pirate', perceptionRange: 900,
        homePos: { x: 2600, z: 400 },
      },
    },
  };
}

function fixture() {
  const bus = makeBus();
  const voiceLog = [];
  const state = {
    simTime: 0, tick: 0, mode: 'flight', playerId: 1,
    entities: new Map(), entityList: [],
    player: {
      credits: 0, tether: null, targetId: null,
      ownedShips: [{ fittings: ['mod_cloak_mk1'] }], activeShipIndex: 0,
    },
    input: { actions: {}, moveX: 0, moveZ: 0, turnIntent: 0 },
    massline2: {},
    world: {
      currentSectorId: 'sector_vesta_forge',
      activeSector: {
        pois: [
          { poiId: 'station_forge', name: 'Vesta Forge', pos: { x: 2600, z: 400 } },
          { poiId: 'crusher_deck', name: 'Forge Crusher Deck', pos: { x: -900, z: -700 } },
        ],
      },
      sectors: {},
    },
    ui: {}, meta: { seed: 7 },
    // The live session installs the production features profile; the global default is the
    // frozen legacy profile where the cloak (and this whole verb) reads off.
    runtime: { features: { massline2: { enabled: true, cloak: true } } },
  };
  const player = {
    id: 1, type: 'ship', alive: true, team: 0, hull: 100, hullMax: 100, pos: { x: 1000, z: 0 },
  };
  const members = [packShip(11, 1500, 0), packShip(12, 1600, 60), packShip(13, 1550, -60)];
  const solo = {
    id: 14, type: 'ship', alive: true, team: 1, hull: 100, hullMax: 100,
    pos: { x: 1520, z: 20 }, data: { ai: { archetype: 'pirate', homePos: { x: 2600, z: 400 } } },
  };
  for (const e of [player, ...members, solo]) {
    state.entities.set(e.id, e);
    state.entityList.push(e);
  }
  cloak.init({ state, bus });
  bandRadio.init({
    state, bus,
    helpers: { voice: { say: (p) => { voiceLog.push(p); return true; } } },
  });
  resetAdventureSenses(state);
  // Engage through the real toggle action the input layer sets.
  state.input.actions.cloakToggle = true;
  cloak.update(1 / 60, state);
  state.input.actions.cloakToggle = false;
  return { state, bus, voiceLog, player, members, solo };
}

function tickBand(state, t) {
  state.simTime = t;
  state.tick = Math.round(t * 60);
  bandRadio.update(0.25, state);
}

function overhearFixture() {
  const fx = fixture();
  assert.equal(isPlayerColdDark(fx.state), true, 'cloak engaged dark and coasting');
  assert.equal(coldBesideEntities(fx.state).length, 4, 'whole pack plus the solo hull beside her');
  tickBand(fx.state, 0);
  tickBand(fx.state, GHOST_DWELL_S - 0.5);
  assert.equal(stateGhost(fx.state).overheard.wing_ghost_1, undefined, 'no overhear before the dwell');
  tickBand(fx.state, GHOST_DWELL_S);
  return fx;
}

function stateGhost(state) { return state.bandRadio.ghost; }

test('cold and close beside a pack overhears its destination order; noisy and inside-the-ring do not', () => {
  const fx = overhearFixture();
  const row = stateGhost(fx.state).overheard.wing_ghost_1;
  assert.ok(row, 'pack order overheard after the cold dwell');
  assert.equal(row.x, 2600);
  assert.equal(row.z, 400);
  assert.equal(row.label, 'Vesta Forge');
  assert.deepEqual([...row.memberIds].sort((a, b) => a - b), [11, 12, 13], 'the wing, not the solo hull');
  const heard = fx.bus.log.find(([n]) => n === 'band:ghostOverheard');
  assert.ok(heard && heard[1].packId === 'wing_ghost_1', 'overheard receipt on the bus');
  const toast = fx.bus.log.find(([n, p]) => n === 'toast' && /Overheard pack order/.test(p.text || ''));
  assert.ok(toast, 'the player is told in plain words');
  const status = [...fx.bus.log].reverse().find(([n]) => n === 'band:status');
  assert.ok(status && status[1].ghostMarks.some((m) => m.packId === 'wing_ghost_1' && !m.spoofed),
    'destination rides band:status as a chart mark');
  assert.ok(fx.voiceLog.some((v) => /heading for Vesta Forge/.test(v.text)), 'band voice carries the order');
  // Overhearing never starts combat: no sense record, no engagement, no shots.
  assert.equal(adventureSenseFor(fx.state, fx.members[0]), null, 'the pack never sensed her');
  assert.ok(!fx.bus.log.some(([n]) => n === 'combat:fire'), 'no combat from listening');

  // Noisy: decloaked player beside the same pack hears nothing.
  const loud = fixture();
  loud.state.input.actions.cloakToggle = true;
  cloak.update(1 / 60, loud.state);
  loud.state.input.actions.cloakToggle = false;
  assert.equal(isPlayerColdDark(loud.state), false, 'decloaked');
  tickBand(loud.state, 0);
  tickBand(loud.state, GHOST_DWELL_S + 1);
  assert.equal(stateGhost(loud.state).overheard.wing_ghost_1, undefined, 'no overhear while loud');

  // Inside the detection ring: close enough that her cloak hides nothing.
  const close = fixture();
  close.player.pos.x = 1350; // 150-250 from the pack, inside the 320 ring
  assert.equal(coldBesideEntities(close.state).length, 0, 'hidden from nobody inside the ring');
  tickBand(close.state, 0);
  tickBand(close.state, GHOST_DWELL_S + 1);
  assert.equal(stateGhost(close.state).overheard.wing_ghost_1, undefined, 'no overhear from inside the ring');
});

test('one spoof spends the cold state and reroutes the pack to the chosen hazard through senses steering', () => {
  const fx = overhearFixture();
  const front = rockStreamFrontRow();
  // Cycle the tuner target twice: nearest hazard first (rock stream), then the crusher deck.
  fx.bus.emit('band:ghostSpoofSelect', { source: 'radio-tuner' });
  assert.equal(stateGhost(fx.state).targets.wing_ghost_1, `hazard:${front.id}`, 'first target is the nearest hazard');
  fx.bus.emit('band:ghostSpoofSelect', { source: 'radio-tuner' });
  assert.equal(stateGhost(fx.state).targets.wing_ghost_1, 'hazard:poi:crusher_deck', 'second cycle aims at the crusher');

  fx.bus.emit('band:ghostSpoof', { source: 'radio-tuner' });
  const spoofed = stateGhost(fx.state).spoofed.wing_ghost_1;
  assert.ok(spoofed, 'spoofed order filed');
  assert.equal(spoofed.x, -900);
  assert.equal(spoofed.z, -700);
  assert.equal(spoofed.hazardId, 'hazard:poi:crusher_deck');
  assert.equal(fx.state.massline2.cloak.active, false, 'the spoof spent the cold state');
  assert.ok(fx.bus.log.some(([n, p]) => n === 'band:ghostSpoofed' && p.hazardId === 'hazard:poi:crusher_deck'));

  // The pack follows it through the existing senses steering path consumers actually run.
  const member = fx.members[0];
  assert.deepEqual({ ...spoofedOrderFor(fx.state, member) }, {
    packId: 'wing_ghost_1', x: -900, z: -700, label: 'Forge Crusher Deck', hazardId: 'hazard:poi:crusher_deck',
  });
  const override = adventureSenseSteeringOverride(fx.state, member, fx.player);
  assert.equal(override.mode, 'spoofed_order');
  assert.equal(override.goalX, -900);
  assert.equal(override.goalZ, -700);
  const req = Object.freeze({
    entityId: member.id, kind: 'seek', targetHeading: 0,
    forceLocal: Object.freeze({ forward: 1, lateral: 0 }),
  });
  const shaped = shapeAdventureSenseManeuverRequest(req, fx.state);
  const desired = Math.atan2(-700 - member.pos.z, -900 - member.pos.x);
  assert.ok(Math.abs(shaped.targetHeading - desired) < 1e-9, 'maneuver request turns onto the hazard bearing');
  assert.equal(shaped.forceLocal.forward, 0.85, 'pack makes way for the spoofed order');

  // One canned order per pack: the second send is refused even though she is decloaked now.
  fx.bus.emit('band:ghostSpoof', { source: 'radio-tuner' });
  const refused = [...fx.bus.log].reverse().find(([n]) => n === 'band:ghostSpoofRefused');
  assert.ok(refused && refused[1].reason === 'already-spoofed', 'second spoof refused');
});

test('a pack already onto the player refuses the spoof and the cloak stays up', () => {
  const fx = fixture();
  const member = fx.members[1]; // ~603 from the player: inside the suspicious ring while cloaked
  evaluateAdventureSense(fx.state, member, fx.player, { nowS: 0 });
  assert.equal(adventureSenseFor(fx.state, member).state, SENSE_STATE.SUSPICIOUS);
  tickBand(fx.state, 0);
  tickBand(fx.state, GHOST_DWELL_S);
  assert.ok(stateGhost(fx.state).overheard.wing_ghost_1, 'order overheard before she was made');
  evaluateAdventureSense(fx.state, member, fx.player, { nowS: SUSPICIOUS_ALERT_S });
  assert.equal(adventureSenseFor(fx.state, member).state, SENSE_STATE.ENGAGED, 'the pack is onto her');

  fx.bus.emit('band:ghostSpoof', { source: 'radio-tuner' });
  const refused = [...fx.bus.log].reverse().find(([n]) => n === 'band:ghostSpoofRefused');
  assert.ok(refused && refused[1].reason === 'aware', 'spoof refused with a readable reason');
  assert.ok(/onto you/.test(refused[1].text), 'the refusal line says why');
  assert.equal(stateGhost(fx.state).spoofed.wing_ghost_1, undefined, 'no order filed');
  assert.equal(fx.state.massline2.cloak.active, true, 'a refused spoof does not spend the cloak');
});

test('the spoofed order survives save/load, and an old save without the field defaults empty', () => {
  const fx = overhearFixture();
  fx.bus.emit('band:ghostSpoof', { source: 'radio-tuner' });
  assert.ok(stateGhost(fx.state).spoofed.wing_ghost_1, 'spoof filed before save');
  const snapshot = bandRadio.serialize();
  assert.ok(snapshot.ghost.spoofed.wing_ghost_1, 'spoofed order in the saved shape');

  const restored = fixture();
  bandRadio.deserialize(snapshot);
  const row = stateGhost(restored.state).spoofed.wing_ghost_1;
  assert.ok(row, 'spoofed order restored');
  const member = restored.members[0];
  const order = spoofedOrderFor(restored.state, member);
  assert.equal(order.x, row.x, 'restored order still steers the pack');
  assert.equal(order.hazardId, row.hazardId);

  const oldSave = normalizeBandRadioState({ version: 1, channelId: null, sequence: 3 });
  assert.deepEqual(oldSave.ghost, { overheard: {}, spoofed: {}, targets: {} },
    'a pre-ghost save migrates to empty ghost state');
});
