// Row 20 (HUNT-FIX-WORLD-5): a Ceres Gallery Beacon finished by towing the relay home must speak
// its receipt line in the same step it resolves. The live route resolves inside
// refreshSpectrumBodies -> observeSpectrumTow -> finish(); update() must take its receipt baseline
// before that refresh or the toast is swallowed and only the overlay disappears.
import assert from 'node:assert/strict';
import test from 'node:test';

import { createSimulation } from '../src/core/sim.js';
import { spectrum } from '../src/systems/spectrum/index.js';
import { bindSpectrumWorld } from '../src/systems/spectrum/model.js';
import { materializeSpectrum } from '../src/systems/spectrum/live.js';

function boot() {
  const sim = createSimulation({ seed: 50311, systems: [spectrum] });
  const { state, bus } = sim;
  state.mode = 'flight';
  state.input.actions = state.input.actions || {};
  state.world.currentSectorId = 'sector_test_spectrum';
  state.world.activeSector = { id: 'sector_test_spectrum', pois: [] };
  const player = sim.spawn({
    type: 'ship', team: 0, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 },
    radius: 10, hull: 100, hullMax: 100, data: {},
  });
  state.playerId = player.id;
  player.vel = player.vel || { x: 0, z: 0 };
  return { sim, state, bus, player };
}

test('towing the gallery relay home speaks the case receipt once', () => {
  const run = boot();
  const { sim, state, bus, player } = run;
  const toasts = [];
  const resolved = [];
  bus.on('toast', (payload) => toasts.push(payload));
  bus.on('spectrum:resolved', (payload) => resolved.push(payload));

  // Arm exactly as the live route does, then bind the case to the world so the tow payoff runs
  // through live.js's observeSpectrumTow (the physical endpoint pose), never a hand-placed prop.
  bus.emit('spectrum:arm', { caseId: 'spectrum_echo_gallery' });
  const model = state.spectrum;
  assert.equal(model.caseId, 'spectrum_echo_gallery');
  assert.equal(bindSpectrumWorld(model, { x: 0, z: 0 }), true);
  materializeSpectrum(model, state, { spawnEntity: (spec) => sim.spawn(spec), removeEntity: () => {} }, []);

  // The player has already earned the name (the reveal runs through the measurement path); the
  // payoff under test is the tow finishing the case and its receipt reaching the deck.
  model.revealed = true;
  model.identity = 'GALLERY BEACON';

  const binding = (key) => model.bindings.find((row) => row.key === key);
  const relay = state.entities.get(binding('prop:relay').entityId);
  const beacon = state.entities.get(binding('emitter:beacon').entityId);
  assert.ok(relay && beacon, 'materialized relay and beacon');
  // The towed relay physically arrives at the beacon's own pose (within the 180 wu towRadius).
  relay.pos.x = beacon.pos.x;
  relay.pos.z = beacon.pos.z;
  relay.vel.x = 0;
  relay.vel.z = 0;
  // The production attachment owner reports the active tow of this relay to the player.
  state.combat.attachments = {
    byId: { 'link:tow-1': { state: 'active', ownerId: player.id, controllerId: player.id, targetId: relay.id } },
  };

  const before = toasts.length;
  sim.runTicks(1);

  assert.equal(model.resolved, true, 'the tow finishes the case');
  assert.equal(resolved.length, 1, 'resolution is announced once');
  const spoken = toasts.slice(before).filter((toast) => /investigated\. Discovery logged\./.test(String(toast.text)));
  assert.equal(spoken.length, 1, `tow receipt spoken once: ${JSON.stringify(toasts.slice(before))}`);
  assert.match(String(spoken[0].text), /^Gallery beacon investigated\. Discovery logged\./);

  // A second tick must not repeat the line: the baseline moved past the receipt it already spoke.
  sim.runTicks(3);
  const repeated = toasts.slice(before).filter((toast) => /Gallery beacon investigated/.test(String(toast.text)));
  assert.equal(repeated.length, 1, `no duplicate receipt: ${JSON.stringify(toasts.slice(before))}`);
  run.sim.dispose();
});
