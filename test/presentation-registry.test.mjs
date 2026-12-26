import { voiceArbiter } from '../src/ui/voiceArbiter.js';
import { MAIN_TO_SIM_BUS_EVENTS } from '../src/core/mainToSimEventSurface.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { createAuthoritativeRuntime } from '../src/runtime/createAuthoritativeRuntime.js';
import { getNodeSystemFactoryTable } from '../src/runtime/nodeSystemFactoryTable.js';
import { createDomainDiffer, applyDomainPathUpdate } from '../src/sim/runtime/simReadModel.js';
import { contractAccessHeading } from '../src/ui/station/screens/factions.js';
import { refitFootLines } from '../src/ui/screens/crucibleDraft.js';
import { createPresentationRegistry } from '../src/runtime/presentationRegistry.js';
import { getSystemCapability, isNodeSafeSystemId } from '../src/runtime/authoritativeSystemManifest.js';

import { createPromptDeck } from '../src/ui/promptDeck.js';
import { promptDeckDocument } from './helpers/prompt-deck.mjs';

const context = lane => ({ state: createGameState(), bus: createBus(), helpers: {}, simLane: lane });

test('station contract access includes mining history and refit names the live run destination', t => {
  const table = getNodeSystemFactoryTable();
  const runtime = createAuthoritativeRuntime({ seed: 4242,
    systems: ['missions', 'fieldDepletion', 'survivalRun'].map(id => table.get(id)) });
  t.after(() => runtime.dispose());
  const { state, bus } = runtime;
  const board = runtime.getSystem('missions');
  assert.notEqual(board, table.get('missions'));
  state.mode = 'flight';
  board._logCompletion('cargo_delivery', 120, true);
  bus.emit('asteroid:destroyed', { fieldId: 'field_helios', yieldU: 5 });
  state.ui.docked = true;
  const domains = new Map();
  for (const update of createDomainDiffer().diff(state, 0).updates) applyDomainPathUpdate(domains, update);
  const page = Object.fromEntries(domains);
  assert.equal(page.fieldDepletion, undefined);
  assert.equal(state.missions.offerHistoryScore, undefined, 'the projection never alters the save');
  assert.equal(contractAccessHeading(page), 'Contract access · Working spacer');
  const runOwner = runtime.getSystem('survivalRun');
  assert.notEqual(runOwner, table.get('survivalRun'));
  for (const wave of [10, 30]) {
    const run = { phase: 'refit', kind: 'survival', ruleset: 'scored', wave };
    const lines = refitFootLines(run);
    assert.equal(lines.finishes, runOwner._refitNext(run) === 'victory');
    assert.equal(lines.primary, wave === 30 ? 'Take the win' : 'Launch wave 11');
  }
});

test('worker Adventure puts rescue and law decisions on the mounted deck and waits for payment replies', () => {
  const ctx = context('worker'), { bus, state } = ctx;
  const registry = createPresentationRegistry(ctx);
  const owners = ['stuckTowPrompt', 'impoundPayPrompt', 'moralTrapPrompt', 'wreckChoicePrompt', 'warrantOfferPrompt']
    .map(id => registry.systems.find(system => system.name === id));
  const previous = globalThis.document, doc = promptDeckDocument(1280, 720);
  state.mode = 'flight';
  state.playerId = 1;
  state.entities.set(1, { id: 1, alive: true, pos: { x: 0, z: 0 } });
  state.input.moveZ = 1;
  const sent = [];
  for (const event of ['world:stuckTowAccept', 'warrant:acceptPayment', 'toast']) bus.on(event, () => sent.push(event));
  // Only the offer crosses to the deck. Its reply is an outgoing command, not a local tow.
  const sim = createAuthoritativeRuntime({ state, systems: [getNodeSystemFactoryTable().get('world')] });
  sim.bus.on('world:stuckTowOffer', offer => bus.emit('world:stuckTowOffer', structuredClone(offer)));
  globalThis.document = doc;
  const deck = createPromptDeck({ document: doc, state, bus });
  try {
    for (const owner of owners) owner.init(ctx);
    const sector = sim.getSystem('world');
    for (let i = 0; i < 20; i++) sector._updateStuckWatch(0.5, state);
    doc.dispatch('keydown', { key: '6', code: 'Digit6' });
    assert.deepEqual(sent, ['world:stuckTowAccept']);
    bus.emit('warrant:hunterOffer', { hunterId: 'wh_ines_garrow', amountCr: 1200, untilT: state.simTime + 20 });
    doc.dispatch('keydown', { key: '6', code: 'Digit6' });
    assert.deepEqual(sent, ['world:stuckTowAccept', 'warrant:acceptPayment']);
    assert.ok(state.ui.warrantOfferPrompt);
    bus.emit('warrant:hunterPaid', {});
    assert.equal(state.ui.warrantOfferPrompt, undefined);
  } finally {
    for (const owner of owners) owner?.destroy?.();
    sim.dispose();
    deck.destroy();
    globalThis.document = previous;
  }
});

// Replace init/destroy hooks only inside this isolated process; the registry still owns order,
// async initialization and teardown. This keeps the check independent of a browser/GPU.
async function captureLifecycle(registry) {
  const seen = [], destroyed = [], originals = [];
  for (const system of new Set(registry.systems)) {
    originals.push([system, Object.getOwnPropertyDescriptor(system, 'init'),
      Object.getOwnPropertyDescriptor(system, 'destroy')]);
    system.init = () => seen.push(system.name);
    system.destroy = () => destroyed.push(system.name);
  }
  try {
    await registry.initAsync();
    registry.destroy(); registry.destroy();
    return { seen, destroyed };
  } finally {
    for (const [system, init, destroy] of originals) {
      if (init) Object.defineProperty(system, 'init', init); else delete system.init;
      if (destroy) Object.defineProperty(system, 'destroy', destroy); else delete system.destroy;
    }
  }
}

test('worker main initializes only manifest presentation owners and retains its facades', async () => {
  const ctx = context('worker'), registry = createPresentationRegistry(ctx);
  const expected = registry.runtimeManifest.authoritativeSystemIds.filter(id =>
    !isNodeSafeSystemId(id) || getSystemCapability(id).phase === 'platform'
    || getSystemCapability(id).domGuarded === true);
  assert.deepEqual(registry.systems.map(s => s.name), expected);
  const result = await captureLifecycle(registry);
  assert.deepEqual(result.seen, expected);
  for (const name of ['tacticalAI', 'flight', 'v2Flavor', 'contractClauses', 'moralTrap']) {
    assert.ok(!result.seen.includes(name), `${name} belongs to the worker`);
  }
  for (const name of ['save', 'physics', 'input', 'economy', 'cargo', 'claims', 'crafting',
    'asteroidSites', 'careerLadders', 'careerOrigins', 'drill', 'missions', 'world']) {
    assert.equal(registry.get(name)?.name, name);
  }
  assert.equal(registry.get('input').gamepad, ctx.gamepad);
  assert.equal(new Set(result.destroyed).size, result.destroyed.length);
});

import { installSimCommandSink } from '../src/core/simLaneCommands.js';

test('presentation advertises the slots and profile the production worker runs', () => {
  const ctx = context('worker');
  const presentation = createPresentationRegistry(ctx);
  const { manifest } = createAuthoritativeRuntime({ nodeSafeOnly: true, createSimulation: false });
  assert.deepEqual(presentation.runtimeManifest.selectedSlots, manifest.selectedSlots);
  assert.equal(presentation.runtimeManifest.profileHash, manifest.profileHash);
  assert.equal(presentation.get('input').gamepad, ctx.gamepad);
  const names = new Set(presentation.systems.map(system => system.name));
  assert.deepEqual(presentation.runtimeManifest.authoritativeSystemIds.filter(id => !names.has(id)),
    manifest.authoritativeSystemIds);
  assert.deepEqual(presentation.runtimeManifest.authoritativeUpdateOrderIds.filter(id => !names.has(id)),
    manifest.authoritativeUpdateOrderIds);
});

test('worker presentation returns frame acknowledgement despite HUD errors and forwards keepalive', () => {
  const ctx = context('worker');
  ctx.state.mode = 'loading';
  const registry = createPresentationRegistry(ctx);
  const overrides = [];
  function replace(object, name, value) {
    overrides.push([object, name, Object.getOwnPropertyDescriptor(object, name)]);
    object[name] = value;
  }
  const frame = {
    journal: 'sentinel',
    worldFrame: { wallDt: 0.016, uiDt: 0.016, gameDt: 0.016, bracket: { alpha: 0.5 } },
  }, calls = [];
  const render = registry.get('render'), vfx = registry.get('vfx');
  const feel = registry.get('feel'), ui = registry.get('ui');
  replace(render, 'prepareFrame', (_alpha, _dt, input) => { calls.push(input); return true; });
  replace(render, 'drawPreparedFrame', () => false);
  replace(vfx, 'update', () => {});
  replace(feel, 'frame', () => {});
  replace(ui, 'frame', () => {});
  const hud = registry.systems.filter(s => getSystemCapability(s.name).domGuarded && typeof s.update === 'function');
  assert.ok(hud.length >= 2);
  for (const system of hud) replace(system, 'update', () => calls.push(system.name));
  replace(hud[0], 'update', () => { throw new Error('expected HUD failure'); });
  const oldError = console.error;
  const logs = [], commands = [];
  console.error = (...args) => logs.push(args);
  const uninstall = installSimCommandSink(command => commands.push(command));
  try {
    assert.equal(registry.renderUpdate(frame), true);
    assert.equal(calls[0], frame);
    assert.ok(calls.includes(hud[1].name), 'a failed HUD cannot strand the next HUD');
    assert.ok(logs.some(args => String(args[0]).includes(hud[0].name)));
    ctx.state.mode = 'flight';
    ctx.state.ui.docked = true;
    assert.equal(registry.renderUpdate(frame), false,
      'a frozen world frame must not acknowledge the journal');
    registry.keepalive(0, 0.25);
    assert.deepEqual(commands, [{ kind: 'keepalive', wallDt: 0.25 }]);
  } finally {
    uninstall(); console.error = oldError;
    for (const [object, name, descriptor] of overrides.reverse()) {
      if (descriptor) Object.defineProperty(object, name, descriptor); else delete object[name];
    }
  }
});

test('the worker flight deck shows one refusal and sends its voice back to the arbiter', () => {
  const ctx = context('worker');
  const { state, bus } = ctx;
  const registry = createPresentationRegistry(ctx);
  const ids = ['sectorPostcard', 'dockDenyBanner', 'cargoConscience', 'causeLedger', 'securityReadoutSystem', 'priceForecastSystem'];
  const observers = ids.map(id => registry.get(id));
  const spoken = [];
  const denied = [];
  const sim = context('worker');
  sim.state.mode = 'flight';
  const arbiter = { ...voiceArbiter };
  arbiter.init(sim);
  sim.bus.on('voice:surface', line => spoken.push(line));
  for (const name of ['dock:denied', 'voice:say']) {
    if (MAIN_TO_SIM_BUS_EVENTS.has(name)) bus.on(name, payload => sim.bus.emit(name, payload));
  }
  bus.on('dock:denied', receipt => denied.push(receipt));
  try {
    for (const observer of observers) observer.init(ctx);
    const attempt = { station: { stationId: 'station_gate', name: 'Gate', dockDeny: 'private' } };
    bus.emit('dock:attempt', attempt);
    bus.emit('dock:attempt', attempt);
    assert.equal(denied.length, 1);
    assert.equal(state.ui.dockDeny.reason, 'private');
    assert.equal(arbiter.queue.size, 1);
    arbiter.update(1 / 60);
    assert.deepEqual(spoken.map(s => s.text), [state.ui.dockDeny.text]);
    bus.emit('cargo:changed', {});
    assert.ok(state.ui.cargoConscience);
  } finally {
    registry.destroy();
  }
});
