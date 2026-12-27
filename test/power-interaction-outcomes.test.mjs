// Player-facing power contract: real input owner -> field owner -> public HUD model.
// This curated simulation proves action/state semantics, not render appearance or physical
// keyboard rollover. The ordinary browser route must still be exercised before visual acceptance.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createPowerPreview } from '../src/render/powerPreview.js';
import { projectBridgeEvent } from '../src/sim/runtime/simEventBridge.js';

import { createBus } from '../src/core/eventBus.js';
import { createSimulation } from '../src/core/sim.js';
import { flightKeyDownDescriptor, flightKeyUpDescriptor } from '../src/core/inputCapture.js';
import { powerPressPoint } from '../src/data/powerVerbBindings.js';
import { runSession } from '../src/systems/runSession.js';
import { uniqueLootAbilities } from '../src/systems/uniqueLootAbilities.js';
import { swarmLegendaryByOfferId, ownedSwarmLegendaryIds, SWARM_LEGENDARY_RECORD_KIND } from '../src/data/swarmDraft.js';
import { SWARM_TAP_RECORD_KIND } from '../src/data/swarmMods.js';
import { createRunState } from '../src/core/runState.js';
import { resolveAimPoint } from '../src/combat/aimPoint.js';
import { tickSelection } from '../src/combat/targetSelect.js';
import { createSimCommandRing, drainSimCommandEnvelopes } from '../src/sim/runtime/simCommandChannel.js';
import { input, applyFlightKeyEvent } from '../src/systems/input.js';
import { fields } from '../src/systems/fields.js';
import { massSeed } from '../src/systems/massSeed.js';
import { bombs } from '../src/systems/bombs.js';
import { impulseCharges } from '../src/systems/impulseCharges.js';
import { swarmSupply } from '../src/systems/swarmSupply.js';
import { createBroodEngine } from '../src/systems/swarmBrood.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { createGamepad } from '../src/systems/gamepad.js';
import { createLaneTouchReducer } from '../src/systems/mobile/laneTouchReducer.js';
import { heldPower, hitFactPipeline, POWER_ABILITIES, powerOutcome, powerUsesReleasePreview } from '../src/systems/powerVerbs.js';
import { powerHeld, powerPreviewPlan, POWER_PREVIEW_TINT } from '../src/data/powerPreview.js';
import { FIELD_DEFS } from '../src/data/fields.js';
import { captureHitFact, createHitFactPipeline, defineAbilityModifier } from '../src/data/runModifiers.js';
import { readOrdnanceModel } from '../src/ui/orrery/hudAdapter.js';
import {
  activeSwarmLegendaries, createSwarmLegendaryDirector, BUMPER_COOLDOWN_S, DOMINO_CUE_ID,
} from '../src/systems/swarmLegendaries.js';

function fieldTest(name, body) {
  test(name, () => {
    body();
  });
}

function boot({ powerFire = 'aim', bindings = {}, extraSystems = [] } = {}) {
  const sim = createSimulation({ seed: 5172026, bus: createBus(), systems: [input, fields, ...extraSystems] });
  const { state } = sim;
  state.mode = 'flight';
  state.settings.gameplay.powerFire = powerFire;
  state.settings.gameplay.controlScheme = 'pilot';
  state.settings.controls.bindings = bindings;
  const player = sim.spawn({
    ...makeShipEntitySpec('ship_kestrel', { pos: { x: 0, z: 0 }, rot: 0 }),
    isPlayer: true,
  });
  state.playerId = player.id;
  state.world = { ...(state.world || {}), currentSectorId: 'sector_a' };
  const host = sim.registry.get('input');
  const events = [], outcomes = [];
  sim.bus.on('presentation:powerOutcome', p => outcomes.push(p));
  for (const name of ['fields:deployed', 'fields:coneToggled']) {
    sim.bus.on(name, (payload) => events.push({ name, payload }));
  }
  return {
    sim, state, host, player, events, outcomes,
    key: (code, pressed, extra = {}) => applyFlightKeyEvent(host, { code, pressed, ...extra }),
    step: () => sim.step(),
    coneEvents: () => events.filter((e) => e.name === 'fields:coneToggled').map((e) => e.payload.active),
  };
}

function assertCone(t, active, context) {
  assert.equal(t.state.fields.coneActive, active, `${context}: domain toggle`);
  assert.equal(t.state.fields.active.some((field) => field.kind === 'cone'), active,
    `${context}: the published field agrees with the toggle`);
  assert.equal(heldPower(t.state), null, `${context}: no release-to-use grip`);
  assert.equal(powerHeld(t.state), null, `${context}: no automatic held-key preview`);
}

function attachWorkerTouch(t) {
  t.host.touch = createLaneTouchReducer();
  return (actions, extra = {}) => t.host.ingestLaneDomEvent({ type: 'touchFrame',
    frame: { active: true, axes: { leftX: 0, leftY: -0.7, rightX: 0, rightY: 0 }, actions, ...extra } });
}

fieldTest('Rig toggles on key-down while W+D steer; repeats and key-up neither retrigger nor steal movement', () => {
  for (const powerFire of ['aim', 'press']) {
    const t = boot({ powerFire });
    t.key('KeyW', true); t.key('KeyD', true); t.key('Digit5', true); t.step();
    assertCone(t, true, `${powerFire}: first press`);
    assert.equal(t.state.input.moveZ, 1, 'forward remains held');
    assert.equal(t.state.input.turnIntent, 1, 'right yaw remains held');
    for (let i = 0; i < 8; i++) {
      t.key('Digit5', true, { repeat: true }); t.step();
      assertCone(t, true, 'holding the key');
      assert.equal(t.state.input.moveZ, 1);
      assert.equal(t.state.input.turnIntent, 1);
    }
    t.key('Digit5', false); t.step();
    assertCone(t, true, 'release keeps the cone working');
    assert.equal(t.state.input.moveZ, 1);
    assert.equal(t.state.input.turnIntent, 1);
    assert.deepEqual(t.coneEvents(), [true], 'one physical press produces one domain transition');
    t.key('Digit5', true); t.step();
    assertCone(t, false, 'the second press folds it immediately');
    t.key('Digit5', false); t.step();
    assertCone(t, false, 'release leaves it off');
    assert.deepEqual(t.coneEvents(), [true, false]);
  }
});

fieldTest('Rig HUD reads the continuing cone state after release and the off state after the next tap', () => {
  const t = boot();
  t.key('Digit5', true); t.step();
  const pressed = readOrdnanceModel(t.state, null, undefined, { nowWall: 1 })['5'];
  assert.equal(pressed.active, true, 'working cone is active');
  assert.notEqual(pressed.held, true, 'a toggle is not a held preview');
  t.key('Digit5', false); t.step();
  const released = readOrdnanceModel(t.state, null, undefined, { nowWall: 2 })['5'];
  assert.equal(released.active, true, 'ON feedback persists after the input edge');
  assert.equal(released.running, true, 'the continuing cone reads as the running flag');
  assert.notEqual(released.held, true);
  // 2e6c4a3626/c7aef99cfe: slot 5 is the Plow — the continuing state is the active/running
  // flag on the tile, not cone/rig words in the label.
  assert.equal(released.label, 'Plow', 'the tile names the Plow while its flag carries the state');
  t.key('Digit5', true); t.step();
  t.key('Digit5', false); t.step();
  const off = readOrdnanceModel(t.state, null, undefined, { nowWall: 3 })['5'];
  assert.notEqual(off.active, true, 'OFF must not stay lit by the last activation');
  assert.notEqual(off.running, true, 'a folded cone drops the running flag');
  assert.equal(off.label, 'Plow', 'off feedback keeps the power name and clears the state flag');
});

fieldTest('queued quick Rig taps preserve one domain toggle per tap across catch-up ticks', () => {
  for (const taps of [2, 3]) {
    const t = boot();
    for (let i = 0; i < taps; i++) { t.key('Digit5', true); t.key('Digit5', false); }
    for (let i = 0; i < taps + 2; i++) t.step();
    assertCone(t, taps % 2 === 1, `${taps} taps`);
    assert.deepEqual(t.coneEvents(), Array.from({ length: taps }, (_, i) => i % 2 === 0));
  }
});

fieldTest('custom and legacy Rig bindings retain their key and explicit unbinding remains unbound', () => {
  for (const bindings of [{ rig: ['KeyR'] }, { toggleClearingCone: ['KeyR'] }, { toggleSkimCollector: ['KeyR'] }]) {
    const saved = structuredClone(bindings);
    const t = boot({ bindings });
    t.key('Digit5', true); t.step(); t.key('Digit5', false); t.step();
    assertCone(t, false, 'the old default no longer owns the action');
    t.key('KeyR', true); t.step();
    assertCone(t, true, 'the saved key switches it on immediately');
    t.key('KeyR', false); t.step();
    assertCone(t, true, 'the saved key may be released');
    assert.deepEqual(t.state.settings.controls.bindings, saved, 'using a power does not rewrite custom controls');
  }
  for (const bindings of [{ rig: [] }, { toggleClearingCone: [] }, { rig: [], toggleClearingCone: ['KeyR'] }]) {
    const t = boot({ bindings });
    for (const code of ['Digit5', 'KeyR']) { t.key(code, true); t.step(); t.key(code, false); t.step(); }
    assertCone(t, false, 'an explicit empty binding does not recover a default or legacy key');
    assert.deepEqual(t.coneEvents(), []);
  }
});

fieldTest('focus loss and modal resume do not synthesize a Rig toggle or replay an uncommitted press', () => {
  const t = boot();
  t.key('Digit5', true); t.step();
  t.host.releaseHeldControls('blur'); t.step();
  assertCone(t, true, 'focus loss releases input without switching off a persistent tool');
  t.key('Digit5', true, { repeat: true }); t.key('Digit5', false); t.step();
  // Discrete verbs in SAMPLED_EDGE_ACTIONS (input.js) are not re-armed by a key repeat, so after a
  // blur a repeat then key-up leaves the cone exactly as it was; only a fresh press toggles.
  assertCone(t, true, 'a repeat after blur is not a press: the cone is unchanged and the key-up fires nothing');
  t.key('Digit5', true); t.step();
  assertCone(t, false, 'a fresh press still toggles');
  t.state.ui = { screenStack: ['pause'] }; t.step();
  t.state.ui.screenStack = []; t.step();
  assertCone(t, false, 'a modal across a resting key does not fire it');
  t.key('Digit5', false); t.step();
  t.key('Digit5', true); t.host.releaseHeldControls('blur'); t.step();
  assertCone(t, false, 'an uncommitted held press is cancelled on focus loss');
  t.key('Digit5', false); t.step();
  assert.deepEqual(t.coneEvents(), [true, false]);
});

fieldTest('Shove deploys its real repulsor on press, never on repeat or release, and detonates nothing (R17)', () => {
  for (const powerFire of ['aim', 'press']) {
    const t = boot({ powerFire });
    t.key('Digit2', true); t.step();
    const deployed = () => t.events.filter((e) => e.name === 'fields:deployed' && e.payload.kind === 'repulsor');
    assert.equal(deployed().length, 1, 'ship-centered repulsor is deployed on key-down');
    assert.equal(t.state.input.actions.chargeDetonate, false, 'R17: Shove no longer detonates anything by key rule');
    assert.equal(heldPower(t.state), null);
    assert.equal(powerHeld(t.state), null, 'a ship-centered pulse never enters an aiming preview');
    t.key('Digit2', true, { repeat: true }); t.step();
    assert.equal(t.state.input.actions.chargeDetonate, false, 'repeat is inert');
    t.key('Digit2', false); t.step();
    assert.equal(t.state.input.actions.chargeDetonate, false, 'release is inert');
    assert.equal(deployed().length, 1);
  }
});

function swarmPowers(extraSystems = []) {
  const t = boot({ powerFire: 'press', extraSystems });
  t.state.run = Object.assign(createRunState({ kind: 'survival', ruleset: 'swarm', seed: 5172026 }),
    { phase: 'active', wave: 1 });
  return t;
}

fieldTest('Shove moves a Brood mite whose local serial matches the pilot entity ID', () => {
  function velocityAfterStep(shove) {
    const t = swarmPowers([{ name: 'swarmArena', update(dt, state) { brood.step(state); } }]);
    const owner = t.sim.registry.get('fields');
    const brood = createBroodEngine({ bus: t.sim.bus, getState: () => t.state,
      fieldList: () => owner.kernelList() });
    brood.prepareWave(t.state.run, 1);
    brood.spawnWave(t.state);
    const { body } = brood.census();
    const i = body.serial.indexOf(t.player.id);
    assert.ok(i >= 0 && body.alive[i], 'a live mite shares the numeric ID');
    body.px[i] = t.player.pos.x + 50;
    body.pz[i] = t.player.pos.z;
    if (shove) t.key('Digit2', true);
    t.step();
    if (shove) {
      const pulse = owner.kernelList().find(f => f.kind === 'repulsor');
      assert.equal(pulse.filters.excludeId, t.player.id, 'the deploying ship is still immune');
    }
    if (shove) {
      assert.deepEqual(t.outcomes.map(p => p.result), ['hit']);
      assert.ok(t.outcomes[0].contacts.some(hit => hit.targetId === 'brood:' + body.serial[i] && hit.dx > 0));
    }
    assert.ok(body.alive[i]);
    return body.vx[i];
  }
  assert.ok(velocityAfterStep(true) > velocityAfterStep(false), 'the pulse adds outward velocity to the mite');
});

fieldTest('a press-mode Pull in Swarm deploys at its press world point through a newer projection and key release', () => {
  const t = swarmPowers();
  const rock = t.sim.spawn({ type: 'asteroid', pos: { x: 175, z: 0 }, vel: { x: 0, z: 0 }, rot: 0,
    radius: 8, hull: 100, hullMax: 100, collides: true, team: 0, data: {} });
  const commands = createSimCommandRing();
  commands.pushControl({ type: 'cursorProjection', x: 140, z: 0 });
  commands.pushControl(flightKeyDownDescriptor(t.state, { code: 'Digit1', timeStamp: 10 },
    () => ({ x: 140, z: 0, active: true })));
  commands.pushControl({ type: 'cursorProjection', x: -140, z: 0 });
  commands.pushControl(flightKeyUpDescriptor({ code: 'Digit1' }));
  drainSimCommandEnvelopes(structuredClone(commands.drain()), {
    state: t.state, ingestDomEvent: d => t.host.ingestLaneDomEvent(d),
  });
  t.step();
  const wells = t.events.filter((e) => e.name === 'fields:deployed' && e.payload.kind === 'well');
  assert.equal(wells.length, 1, 'one real Pull well is deployed');
  assert.deepEqual(wells[0].payload.center, { x: 140, z: 0 }, 'the well lands at the press world point');
  const accepted = t.sim.registry.get('fields').readAcceptedFieldAcceleration(rock);
  assert.ok(accepted && accepted.ax < 0 && Number.isFinite(accepted.az),
    'the nearby loose asteroid receives inward force from the well');
  assert.ok(Math.abs(t.state.input.aimWorld.x + 140) < 1e-6,
    'continuous aiming still follows the newer projection');
});

fieldTest('sampled powers retain independent heights through a worker batch and queued taps', () => {
  const t = boot({ powerFire: 'press' });
  const commands = createSimCommandRing();
  const tap = (code, point) => {
    commands.pushControl(flightKeyDownDescriptor(t.state, { code }, () => ({ ...point, active: true })));
    commands.pushControl(flightKeyUpDescriptor({ code }));
  };
  const high = { x: 140, y: 35, z: 10 };
  const low = { x: 110, y: -19, z: 20 };
  const zero = { x: 10, y: 0, z: 120 };
  const planar = { x: 90, z: 30 };
  tap('Digit1', high);
  tap('Digit3', low);
  tap('Digit4', zero);
  tap('Digit3', planar);
  commands.pushControl({ type: 'cursorProjection', x: -140, y: 80, z: 0 });
  drainSimCommandEnvelopes(structuredClone(commands.drain()), {
    state: t.state, ingestDomEvent: d => t.host.ingestLaneDomEvent(d),
  });
  t.step();
  assert.deepEqual(powerPressPoint(t.state, 'pull'), high);
  assert.deepEqual(powerPressPoint(t.state, 'pin'), low);
  assert.deepEqual(powerPressPoint(t.state, 'bomb'), zero);
  t.step();
  assert.deepEqual(powerPressPoint(t.state, 'pin'), planar, 'an older XZ-only sample inherits no height');
  assert.equal(powerPressPoint(t.state, 'pull'), null);
  assert.equal(powerPressPoint(t.state, 'bomb'), null);
});

fieldTest('a briefly deferred power keeps its own sampled point and blur still cancels it', () => {
  const t = boot({ powerFire: 'press' });
  const cursorWorld = { x: 80, y: -35, z: 10 };
  t.state.input.blocked = true;
  t.key('Digit3', true, { cursorWorld });
  t.key('Digit3', false);
  cursorWorld.y = 70;
  t.state.input.blocked = false;
  t.step();
  assert.deepEqual(powerPressPoint(t.state, 'pin'), { x: 80, y: -35, z: 10 });
  t.state.input.blocked = true;
  t.key('Digit3', true, { cursorWorld });
  t.host.ingestLaneDomEvent({ type: 'blur' });
  t.state.input.blocked = false;
  t.step();
  assert.equal(powerPressPoint(t.state, 'pin'), null);
  assert.equal(t.state.input.actions.pin.pressed, false);
});

fieldTest('Pin and sticky Bomb keep separate press points in the same Swarm tick', () => {
  const t = swarmPowers([massSeed, impulseCharges, swarmSupply]);
  t.sim.bus.emit('run:loadoutReady', {});
  assert.equal(t.state.player.cargo.items.cmdty_impulse_charge, 6, 'Swarm provides the opening charges');
  const rock = t.sim.spawn({ type: 'asteroid', pos: { x: 110, z: 0 }, vel: { x: 0, z: 0 },
    radius: 8, mass: 50, hull: 100, hullMax: 100, collides: true, data: {} });
  const stakes = [], charges = [];
  t.sim.bus.on('massSeed:stakeCast', p => stakes.push(p.targetId));
  t.sim.bus.on('charge:thrown', p => charges.push(t.state.entities.get(p.chargeId)));
  for (const [code, x, z] of [['Digit3', 110, 0], ['Digit4', 0, 120]]) {
    t.host.ingestLaneDomEvent(flightKeyDownDescriptor(t.state, { code }, () => ({ x, z, active: true })));
    t.key(code, false);
  }
  t.host.ingestLaneDomEvent({ type: 'cursorProjection', x: -120, z: 0 });
  t.step();
  assert.deepEqual(stakes, [rock.id]);
  assert.equal(charges.length, 1);
  assert.equal(t.state.player.cargo.items.cmdty_impulse_charge, 5, 'one charge was spent');
  assert.ok(charges[0].vel.z > 0 && Math.abs(charges[0].vel.x) < 1e-6);
});

fieldTest('Pin follows a crossing Tab lock through bolt flight even with a rock at the gun lead', () => {
  const t = swarmPowers([massSeed]);
  const wasp = t.sim.spawn({ ...makeShipEntitySpec('ship_wasp', {
    team: 1, pos: { x: 280, z: 0 }, ai: { archetype: 'pirate' },
  }), vel: { x: 0, z: 100 } });
  t.player.data.weapons = [{ projSpeed: 360 }];
  t.key('Tab', true); t.key('Tab', false); t.step();
  tickSelection(t.state);
  const lead = resolveAimPoint(t.state);
  assert.equal(lead.targetId, wasp.id);
  assert.ok(lead.lead && lead.z > wasp.radius + 16, 'gun lead clears the whole stake pick area');
  const rock = t.sim.spawn({ type: 'asteroid', pos: { x: lead.x, z: lead.z }, vel: { x: 0, z: 0 },
    radius: 8, mass: 50, hull: 100, hullMax: 100, collides: true, data: {} });
  const casts = [], hits = [];
  t.sim.bus.on('massSeed:stakeCast', p => casts.push(p.targetId));
  t.sim.bus.on('massSeed:staked', p => hits.push(p));
  const commands = createSimCommandRing();
  commands.pushControl(flightKeyDownDescriptor(t.state, { code: 'Digit3' }, () => lead));
  commands.pushControl(flightKeyUpDescriptor({ code: 'Digit3' }));
  commands.pushControl({ type: 'cursorProjection', x: -200, z: 10 });
  drainSimCommandEnvelopes(structuredClone(commands.drain()), {
    state: t.state, ingestDomEvent: d => t.host.ingestLaneDomEvent(d),
  });
  t.step();
  assert.deepEqual(casts, [wasp.id]);
  assert.equal(hits.length, 0, 'the bolt still has to travel');
  for (let i = 0; i < 30 && !hits.length; i++) {
    wasp.pos.z += wasp.vel.z / 60;
    t.step();
  }
  assert.deepEqual(hits.map(p => p.targetId), [wasp.id]);
  assert.ok(hits[0].pos.z > 0 && hits[0].pos.z === wasp.pos.z, 'stake is planted at impact');
  assert.equal(wasp.data.masslineAnchor, true);
  assert.notEqual(rock.data.masslineAnchor, true);
});

fieldTest('Pin cannot ballast or restore another body that reuses the target ID', () => {
  for (const afterImpact of [false, true]) {
    const t = swarmPowers([massSeed]);
    const spawn = mass => t.sim.spawn({ type: 'asteroid', pos: { x: 180, z: 0 }, vel: { x: 0, z: 0 },
      radius: 8, mass, hull: 100, hullMax: 100, collides: true, data: {} });
    const first = spawn(50);
    t.host.ingestLaneDomEvent(flightKeyDownDescriptor(t.state, { code: 'Digit3' }, () => first.pos));
    t.key('Digit3', false);
    t.step();
    assert.equal(t.state.massSeedStakes.list[0].targetId, first.id);
    if (afterImpact) t.sim.runTicks(18);
    assert.equal(first.data.masslineAnchor === true, afterImpact);
    const id = first.id;
    t.sim.helpers.removeEntity(id, { immediate: true });
    const next = spawn(75);
    assert.equal(next.id, id);
    t.sim.runTicks(18);
    assert.equal(t.state.massSeedStakes.list.length, 0);
    assert.deepEqual(t.outcomes.map(p => p.result), [afterImpact ? 'staked' : 'miss']);
    assert.notEqual(t.outcomes[0].targetGeneration, next.occupantGeneration);
    assert.equal(next.mass, 75);
    assert.notEqual(next.data.masslineAnchor, true);
  }
});

fieldTest('Aim first still places Pull at release after a pointer move', () => {
  const t = boot({ powerFire: 'aim' });
  t.host.ingestLaneDomEvent({ type: 'cursorProjection', x: 140, z: 0 });
  t.host.ingestLaneDomEvent(flightKeyDownDescriptor(t.state, { code: 'Digit1' },
    () => ({ x: 140, z: 0, active: true })));
  t.step();
  assert.equal(t.events.length, 0);
  t.host.ingestLaneDomEvent({ type: 'cursorProjection', x: -140, z: 0 });
  t.key('Digit1', false);
  t.step();
  assert.deepEqual(t.events.map(e => e.payload.center), [{ x: -140, z: 0 }]);
});

fieldTest('the real standard-pad LB+X chord toggles Rig and the lifecycle fence requires neutral before reuse', () => {
  const t = boot();
  const gp = createGamepad({ state: t.state, bus: t.sim.bus }, { connectionEvents: false });
  t.host.gamepad = gp;
  t.state.settings.controls.gamepad = { ...(t.state.settings.controls.gamepad || {}), enabled: true };
  let seq = 0;
  // e6af90fd7d: standalone LB is telekinesis on release; the Rig/Plow toggle is the
  // LB+X chord (buttons 4+2), committed on the chord press itself.
  const frame = (pressed) => {
    const buttons = Array.from({ length: 17 }, (_, i) => ({ pressed: (i === 4 || i === 2) && pressed, touched: (i === 4 || i === 2) && pressed, value: (i === 4 || i === 2) && pressed ? 1 : 0 }));
    t.host.ingestLaneDomEvent({ type: 'gamepadFrame', frame: { pads: [{ id: 'Standard Test Pad', index: 0, connected: true,
      mapping: 'standard', axes: [0, 0, 0, 0], buttons, timestamp: ++seq }] } });
  };
  frame(false); t.step();
  frame(true); t.step(); assertCone(t, true, 'LB+X chord press toggles on');
  frame(true); t.step(); assertCone(t, true, 'chord still held');
  frame(false); t.step(); assertCone(t, true, 'release keeps the cone working');
  frame(true); t.step(); assertCone(t, false, 'a second chord press folds it');
  t.host.releaseHeldControls('blur'); frame(true); t.step();
  assertCone(t, false, 'resume cannot reinterpret a held chord as another toggle');
  frame(false); t.step(); assertCone(t, false, 'neutral only clears the fence');
  frame(true); t.step(); assertCone(t, true, 'a fresh chord press toggles on');
  frame(false); t.step(); assertCone(t, true, 'release leaves it on');
  assert.deepEqual(t.coneEvents(), [true, false, true]);
});

fieldTest('worker touch taps retain their Rig edge even when press and neutral snapshots arrive before a tick', () => {
  const t = boot();
  const frame = attachWorkerTouch(t);
  frame({ rig: true }); frame({}); t.step();
  assertCone(t, true, 'a quick touch tap survives a collapsed frame batch');
  assert.ok(t.state.input.moveZ > 0, 'the left stick keeps flying during the tap');
  frame({ rig: true }); frame({}); t.step();
  assertCone(t, false, 'a second quick tap turns the tool off');
  frame({ rig: true }); frame({}, { active: false }); t.step();
  assertCone(t, false, 'a disabled touch deck cancels its uncommitted edge');
  assert.deepEqual(t.coneEvents(), [true, false]);
});

fieldTest('repeated touch Rig frames do not retrigger and blur requires a neutral frame before a new use', () => {
  const t = boot();
  const frame = attachWorkerTouch(t);
  frame({ rig: true }); t.step();
  assertCone(t, true, 'first touch press');
  for (let i = 0; i < 3; i++) { frame({ rig: true }); t.step(); assertCone(t, true, 'held snapshot'); }
  t.host.releaseHeldControls('blur');
  frame({ rig: true }); t.step();
  assertCone(t, true, 'a stale held snapshot after blur is fenced');
  frame({}); t.step();
  assertCone(t, true, 'neutral clears the fence without using the power');
  frame({ rig: true }); t.step();
  assertCone(t, false, 'a new touch press works after neutral');
  frame({}); t.step();
  assert.deepEqual(t.coneEvents(), [true, false]);
});

fieldTest('worker touch preserves quick Shove pulses while aimed Pull still previews until release', () => {
  const t = boot();
  const frame = attachWorkerTouch(t);
  frame({ shove: true }); frame({ shove: true }); frame({}); t.step();
  assert.equal(t.events.filter((e) => e.name === 'fields:deployed' && e.payload.kind === 'repulsor').length, 1,
    'a collapsed quick Shove deploys its actual repulsor exactly once');
  assert.equal(t.state.input.actions.chargeDetonate, false, 'R17: Shove detonates nothing');
  assert.equal(heldPower(t.state), null);
  assert.equal(powerHeld(t.state), null);
  t.step();
  assert.equal(t.state.input.actions.chargeDetonate, false, 'the buffered pulse does not replay');
  frame({ pull: true }); t.step();
  assert.equal(heldPower(t.state), 'pull', 'an aimed touch power still holds its preview');
  assert.equal(t.events.filter((e) => e.name === 'fields:deployed' && e.payload.kind === 'well').length, 0);
  frame({}); t.step();
  assert.equal(heldPower(t.state), null);
  assert.equal(t.events.filter((e) => e.name === 'fields:deployed' && e.payload.kind === 'well').length, 1,
    'releasing aimed Pull still deploys its real well');
});

test('only aimed powers obey the existing release-preview preference, including legacy saved action names', () => {
  const state = { settings: { gameplay: { powerFire: 'aim' } } };
  for (const verb of ['pull', 'pin', 'bomb', 'deployWell', 'deployMassSeed', 'chargeThrow']) {
    assert.equal(powerUsesReleasePreview(state, verb), true, verb);
  }
  assert.equal(powerUsesReleasePreview(state, 'chargeDetonate'), true, 'R17: Detonate is the second press of Bomb');
  for (const verb of ['rig', 'shove', 'toggleClearingCone', 'toggleSkimCollector', 'deployRepulsor']) {
    assert.equal(powerUsesReleasePreview(state, verb), false, verb);
  }
  state.settings.gameplay.powerFire = 'press';
  for (const verb of ['pull', 'pin', 'bomb', 'rig', 'shove']) assert.equal(powerUsesReleasePreview(state, verb), false, verb);
});

// Read the submitted ribbon and ring after a floating-origin shift.
function assertPinMarks(plan, fromY) {
  const view = createPowerPreview({ THREE, scene: new THREE.Scene() });
  try {
    view.update(plan, (x, z, out) => { out.x = x - 83; out.z = z + 27; });
    const geometry = view.group.children[0].geometry;
    const p = geometry.attributes.position;
    const lift = p.getY(0) - fromY;
    assert.ok(lift >= 0 && lift < 1);
    const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-4,
      `expected ${expected}, got ${actual}`);
    near((p.getX(1) + p.getX(2)) / 2, plan.center.x - 83);
    near((p.getZ(1) + p.getZ(2)) / 2, plan.center.z + 27);
    near(p.getY(1), plan.center.y + lift);
    const count = geometry.drawRange.count / 6 * 4;
    assert.ok(count > 4, 'the lock ring follows the approach ribbon');
    for (let i = 4; i < count; i++) near(p.getY(i), plan.center.y + lift);
  } finally {
    view.dispose();
  }
}

for (const mode of ['adventure', 'swarm']) {
  const flight = () => {
    const systems = [massSeed];
    return mode === 'swarm' ? swarmPowers(systems) : boot({ powerFire: 'press', extraSystems: systems });
  };
  const tap = (t, code, x = 100) => {
    t.host.ingestLaneDomEvent(flightKeyDownDescriptor(t.state, { code }, () => ({ x, z: 0, active: true })));
    t.key(code, false);
    t.step();
  };
  test(mode + ' ordered outcomes distinguish an immune moving lock, an empty field and recharge', () => {
    for (const [code, verb] of [['Digit1','pull'], ['Digit2','shove'], ['Digit3','pin'], ['Digit5','rig']]) {
      const t = flight();
      const boss = t.sim.spawn({ ...makeShipEntitySpec('ship_wasp', {
        team: 1, pos: { x: 100, z: 0 }, ai: { archetype: 'pirate', isBoss: true },
      }), vel: { x: 0, z: 18 }, physicsBody: { dynamic: false, mass: 50, radius: 12 } });
      tap(t, 'Tab');
      tickSelection(t.state);
      assert.equal(t.state.player.targetId, boss.id);
      const bystander = verb === 'shove' || verb === 'pull' ? t.sim.spawn({
        type: 'asteroid', pos: { x: 73, z: 25 }, vel: { x: 0, z: 4 },
        mass: 12, radius: 5, collides: true, data: {},
      }) : null;
      t.host.ingestLaneDomEvent({ type: 'cursorProjection', x: 100, z: 0 });
      t.step();
      const plan = powerPreviewPlan(t.state, verb);
      assert.equal(plan.targetId, boss.id);
      assert.ok(!plan.moves.some(m => m.id === boss.id));
      if (verb === 'pin') assert.equal(plan.blocked, 'Immune');
      tap(t, code);
      assert.deepEqual(t.outcomes.map(p => [p.power, p.result, p.targetGeneration]),
        [[verb, 'immune', boss.occupantGeneration]]);
      assert.equal(t.outcomes[0].targetId, boss.id);
      if (bystander) {
        assert.ok(plan.moves.some(m => m.id === bystander.id));
        assert.ok(t.outcomes[0].contacts.some(c => c.targetId === bystander.id && c.dx !== 0));
      }
      assert.equal(boss.vel.z, 18);
      assert.notEqual(boss.data.masslineAnchor, true);
      assert.ok(!t.state.fields.plow?.held?.length);
      assert.ok(!t.state.massSeedStakes?.list?.length);
    }
    const t = flight();
    tap(t, 'Digit2'); tap(t, 'Digit2');
    assert.deepEqual(t.outcomes.map(p => p.result), ['miss', 'cooldown']);
    assert.ok(t.outcomes[1].tick > t.outcomes[0].tick);
  });

  test(mode + ' Pin in open space names its own post at the previewed point', () => {
    const t = flight();
    t.host.ingestLaneDomEvent({ type: 'cursorProjection', x: 100, z: 0 });
    t.step();
    const plan = powerPreviewPlan(t.state, 'pin');
    tap(t, 'Digit3');
    assert.deepEqual(t.outcomes.map(p => p.result), ['post']);
    const post = t.state.entities.get(t.outcomes[0].targetId);
    assert.equal(post.type, 'massSeed');
    assert.equal(post.occupantGeneration, t.outcomes[0].targetGeneration);
    assert.deepEqual(t.outcomes[0].pos, plan.center);
  });

  test(mode + ' Pin keeps its launch height and sampled XZ when the pilot and cursor move', () => {
    const t = flight();
    const point = { x: 133.125, y: -17.75, z: 32.5 };
    const launchY = 37.5;
    t.player.pos.y = launchY;
    const events = {};
    for (const name of ['deployed', 'locked']) t.sim.bus.on('massSeed:' + name, p => { events[name] = p; });
    t.host.ingestLaneDomEvent({ type: 'cursorProjection', ...point });
    t.step();
    const plan = powerPreviewPlan(t.state, 'pin');
    assert.ok(Math.hypot(plan.center.x - point.x, plan.center.z - point.z) < 1e-8);
    assert.equal(plan.center.y, launchY, 'a free post travels in the launch plane');
    assertPinMarks(plan, launchY);

    t.key('KeyW', true);
    t.host.ingestLaneDomEvent(flightKeyDownDescriptor(t.state, { code: 'Digit3' },
      () => ({ ...point, active: true })));
    t.key('Digit3', false);
    t.host.ingestLaneDomEvent({ type: 'cursorProjection', x: -173, y: 51, z: -42 });
    t.step();
    assert.equal(t.state.input.moveZ, 1);
    assert.equal(t.state.input.aimWorld.x, -173);
    assert.equal(t.outcomes[0].result, 'post');
    assert.deepEqual(events.deployed.lockPos, plan.center);
    const receipt = projectBridgeEvent('presentation:powerOutcome', t.outcomes[0]).flat;
    assert.deepEqual(receipt.pos, plan.center);
    t.player.pos.y = -24;
    for (let i = 0; i < 60 && !events.locked; i++) t.step();
    assert.deepEqual(events.locked?.pos, plan.center);
    const post = t.state.entities.get(receipt.targetId);
    assert.equal(post.id, events.locked.seedId);
    assert.deepEqual({ x: post.pos.x, y: post.pos.y, z: post.pos.z }, plan.center);
  });

  test(mode + ' a raised Pin target keeps the marked height until the stake captures impact', () => {
    const t = flight();
    t.player.pos.y = -9;
    const rock = t.sim.spawn({
      type: 'asteroid', pos: { x: 186, z: -12 }, vel: { x: 0, y: 0, z: 0 },
      radius: 10, mass: 400, collides: true, data: {},
      physicsBody: { dynamic: true, radius: 10, mass: 400, inertiaY: 5000, material: 'rock', revision: 0 },
    });
    const point = { x: 186.5, y: 31, z: -12.25 };
    let cast, staked;
    t.sim.bus.on('massSeed:stakeCast', p => { cast = p; });
    t.sim.bus.on('massSeed:staked', p => { staked = p; });
    t.host.ingestLaneDomEvent({ type: 'cursorProjection', ...point });
    t.step();
    assert.equal(powerPreviewPlan(t.state, 'pin').center.y, 0, 'the flight plane is an explicit height');
    rock.pos.y = 31;
    const plan = powerPreviewPlan(t.state, 'pin');
    assert.equal(plan.targetId, rock.id);
    assert.deepEqual(plan.center, { x: 186, y: 31, z: -12 });
    assertPinMarks(plan, t.player.pos.y);
    t.key('Digit3', true, { cursorWorld: point });
    t.key('Digit3', false);
    t.step();
    assert.deepEqual(cast.to, plan.center);
    rock.pos.y = 24.25;
    for (let i = 0; i < 60 && !staked; i++) t.step();
    const receipt = projectBridgeEvent('presentation:powerOutcome', t.outcomes[0]).flat;
    assert.equal(receipt.result, 'staked');
    assert.equal(receipt.targetId, rock.id);
    assert.equal(receipt.contacts[0].y, 24.25);
    assert.deepEqual(receipt.pos, staked.pos);
    assert.deepEqual(cast.to, plan.center, 'impact leaves the earlier cast snapshot alone');
  });

  // A lock beyond Pin reach, a station hull, or an invisible scripted marker must never swallow
  // the press: the post lands where the preview shows it, unblocked, and nothing is staked.
  const assertPostLands = (t, x, context) => {
    t.host.ingestLaneDomEvent({ type: 'cursorProjection', x, z: 0 });
    t.step();
    const stakes = [];
    t.sim.bus.on('massSeed:stakeCast', p => stakes.push(p.targetId));
    const plan = powerPreviewPlan(t.state, 'pin');
    assert.equal(plan.blocked, null, `${context}: the preview does not block the Pin`);
    tap(t, 'Digit3', x);
    assert.deepEqual(t.outcomes.map(p => p.result), ['post'], `${context}: the Pin plants a post`);
    assert.equal(t.state.entities.get(t.outcomes[0].targetId)?.type, 'massSeed', context);
    assert.deepEqual(t.outcomes[0].pos, plan.center, `${context}: at the previewed point`);
    assert.deepEqual(stakes, [], `${context}: nothing is staked`);
  };

  test(mode + ' Pin with a Tab lock beyond its reach still plants a post', () => {
    const t = flight();
    const wasp = t.sim.spawn({ ...makeShipEntitySpec('ship_wasp', {
      team: 1, pos: { x: 650, z: 0 }, ai: { archetype: 'pirate' },
    }) });
    tap(t, 'Tab');
    tickSelection(t.state);
    assert.equal(t.state.player.targetId, wasp.id, 'the far hostile is locked');
    assertPostLands(t, 200, 'far lock');
  });

  // A pickup is a lockable object but never a Pin target: locking one in reach is not "Immune".
  test(mode + ' Pin with a loot pickup locked under the pointer still plants a post', () => {
    const t = flight();
    const loot = t.sim.spawn({ type: 'pickup', pos: { x: 200, z: 0 }, vel: { x: 0, z: 0 },
      radius: 4, mass: 1, collides: true, data: {} });
    t.host.ingestLaneDomEvent({ type: 'cursorProjection', x: 200, z: 0 });
    t.step();
    // Shift-Tab: the object lock nearest the pointer.
    t.host.ingestLaneDomEvent(flightKeyDownDescriptor(t.state, { code: 'Tab', shiftKey: true },
      () => ({ x: 200, z: 0, active: true })));
    t.key('Tab', false);
    t.step();
    tickSelection(t.state);
    assert.equal(t.state.player.targetId, loot.id, 'Shift-Tab locks the pickup');
    assertPostLands(t, 200, 'locked pickup');
  });

  for (const [label, spec] of [
    ['a station hull', { type: 'station', radius: 60, physicsBody: { schemaVersion: 1, radius: 60,
      mass: 1e6, inertiaY: 4, dynamic: false, ccd: false, material: 'rock', revision: 0 } }],
    ['an invisible poi marker', { type: 'poi', radius: 7, collides: false, physicsBody: false, mass: 0 }],
    ['an invisible snare hazard', { type: 'masslineSnare', radius: 18, collides: true, collisionMask: 0,
      physicsBody: false, mass: 0 }],
  ]) {
    test(mode + ' Pin over ' + label + ' plants a post instead of a dead press', () => {
      const t = flight();
      t.sim.spawn({ team: 9, pos: { x: 200, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, angVel: 0,
        hull: 1, hullMax: 1, collides: true, ...spec });
      assertPostLands(t, 200, label);
    });
  }
}

test('a commanded drift bomb shot down in the warning beat resolves once as a miss', () => {
  const t = boot({ powerFire: 'press', extraSystems: [bombs, impulseCharges] });
  const tap = () => { t.key('Digit4', true); t.key('Digit4', false); t.step(); };
  tap();
  const device = t.state.entities.get(t.outcomes[0].targetId);
  t.sim.runTicks(32);
  tap();
  assert.equal(device.data.phase, 'warning');
  t.sim.bus.emit('projectile:hit', { targetId: device.id, ownerId: 9 });
  t.sim.runTicks(40);
  assert.deepEqual(t.outcomes.map(p => p.result), ['dropped', 'miss']);
});

test('a held Pull keeps the selected life in a dense preview and in its single impact receipt', () => {
  const t = boot();
  const target = t.sim.spawn({ ...makeShipEntitySpec('ship_wasp', {
    team: 1, pos: { x: 206, z: 0 }, ai: { archetype: 'pirate' },
  }), vel: { x: 0, z: 8 } });
  t.key('Tab', true); t.key('Tab', false); t.step(); tickSelection(t.state);
  for (let i = 0; i < 32; i++) t.sim.spawn({ type: 'asteroid', pos: { x: 92 + i, z: 10 },
    vel: { x: 1, z: 0 }, mass: 12, radius: 3, collides: true, data: {} });
  t.host.ingestLaneDomEvent({ type: 'cursorProjection', x: 100, z: 0 });
  t.key('Digit1', true); t.step();
  const plan = powerPreviewPlan(t.state);
  assert.equal(plan.moves.length, 24);
  assert.equal(plan.targetId, target.id);
  assert.equal(plan.targetGeneration, target.occupantGeneration);
  assert.equal(t.outcomes.length, 0);
  t.key('Digit1', false); t.step();
  assert.equal(powerPreviewPlan(t.state), null);
  assert.equal(t.outcomes.length, 1);
  assert.equal(t.outcomes[0].targetId, target.id);
  assert.equal(t.outcomes[0].contacts.length, 24);
  assert.ok(t.outcomes[0].count > 24);
});

test('a legendary reflection follows the equipped card once and stops on removal or a new round', () => {
  const bus = createBus();
  const state = { tick: 0, simTime: 0, mode: 'flight', playerId: 1, entities: new Map(), entityList: [], combat: {} };
  state.run = createRunState();
  const session = Object.create(runSession);
  session.init({ state, bus });
  const card = swarmLegendaryByOfferId('legendary_bumper_walls');
  bus.emit('run:beginRequested', { kind: 'survival', ruleset: 'swarm', seed: 7, arenaId: 'helios_core' });
  bus.emit('run:transitionRequested', { expectedPhase: 'loadout', nextPhase: 'draft', reason: 'test', tick: 0 });
  bus.emit('run:modifierRecordRequested', {
    record: { kind: SWARM_LEGENDARY_RECORD_KIND, offerId: card.offerId, legendaryId: card.id, name: card.name, wave: 1 },
    draft: { wave: 1, offered: [card.offerId], picked: card.offerId }, wave: 1,
  });
  const run = state.run;
  run.phase = 'active';
  run.wave = 1;
  const body = (id, type, pos) => ({
    id, type, alive: true, team: id === 1 ? 0 : 1, pos, radius: 8, mass: 20,
    physicsBody: { schemaVersion: 1, dynamic: true, mass: 20, radius: 8, shape: 'ball', revision: 0 },
  });
  const player = body(1, 'ship', { x: 0, z: 0 });
  const target = body(2, 'ship', { x: 0, z: 0 });
  const rock = { id: 3, type: 'asteroid', alive: true, pos: { x: 30, z: 10 }, radius: 6, mass: 8 };
  for (const e of [player, target, rock]) { state.entities.set(e.id, e); state.entityList.push(e); }
  const impulses = [];
  const helpers = {
    combatPhysics: { applyImpulse(input) { impulses.push(input); return true; } },
    routeCombatDamage() { return null; },
  };
  const director = createSwarmLegendaryDirector({ state, bus, helpers, registry: { get() { return null; } } });
  director.init();
  const receipt = () => bus.emit('combat:collisionConsequence', {
    targetHostile: true, otherType: 'asteroid', targetId: target.id, otherId: rock.id,
    provenance: { actorId: 1, tag: 'massline_throw' },
  });
  assert.deepEqual(ownedSwarmLegendaryIds(run), ['bumper_walls'], 'one ordered read of the real run ledger');
  receipt();
  director.update(1 / 60, state);
  assert.equal(impulses.length, 1, 'the owned card reflects the contact once');
  assert.ok(Math.abs(impulses[0].impulse.x) > 0);
  receipt();
  director.update(1 / 60, state);
  assert.equal(impulses.length, 1, 'a second receipt inside the cooldown stays once');

  state.simTime += BUMPER_COOLDOWN_S;
  receipt();
  run.wave = 2;
  director.update(1 / 60, state);
  assert.equal(impulses.length, 1, 'a receipt from the old round does not fire in the new one');
  receipt();
  director.update(1 / 60, state);
  assert.equal(impulses.length, 2, 'the same body reflects again next round');

  state.simTime += BUMPER_COOLDOWN_S;
  receipt();
  run.modifiers = [];
  director.update(1 / 60, state);
  assert.equal(impulses.length, 2, 'removing the card drops the queued effect');
  assert.deepEqual(ownedSwarmLegendaryIds(run), []);
  receipt();
  director.update(1 / 60, state);
  assert.equal(impulses.length, 2, 'and stops its feedback on later contacts');
  director.destroy();
  session.destroy();
});

test('a reused encounter recharges Pale Coil only after resolution', () => {
  const sim = createSimulation({ seed: 517, systems: [uniqueLootAbilities] });
  try {
    const { state, bus } = sim;
    const ship = sim.spawn({ type: 'ship', isPlayer: true, pos: { x: 0, z: 0 },
      data: { fittings: ['unique_pale_coil_warp_drive'] } });
    state.playerId = ship.id;
    let blinks = 0, spent = 0;
    bus.on('uniqueLoot:paleCoilBlink', () => blinks++);
    bus.on('toast', p => { if (p.text === 'Pale Coil spent this fight') spent++; });
    const encounter = { encounterId: 'test_repeat' };
    const dash = () => bus.emit('ship:dash', { shipId: ship.id });
    bus.emit('encounter:spawned', encounter);
    dash();
    bus.emit('encounter:spawned', encounter);
    dash();
    dash();
    assert.deepEqual([blinks, spent], [1, 1]);
    bus.emit('encounter:resolved', encounter);
    bus.emit('encounter:spawned', encounter);
    dash();
    dash();
    assert.deepEqual([blinks, spent], [2, 2]);
  } finally { sim.dispose(); }
});

test('one ordered pipeline applies stable-id definitions once per captured hit fact and clears on reset', () => {
  const calls = [];
  const def = (id, order, extra = {}) => defineAbilityModifier({
    id, kind: extra.kind || 'ability', order,
    stackKey: extra.stackKey, maxStacks: extra.maxStacks,
    excludes: extra.excludes, excludesTags: extra.excludesTags, kinds: extra.kinds,
    apply: (fact, ctx) => { calls.push(`${id}:${fact.key}`); ctx?.seen?.push(id); return id; },
  });
  const first = def('first', 10, { kinds: ['shot'], excludes: ['blocked'] });
  const blocked = def('blocked', 20, { kinds: ['shot'] });
  const stackA = def('stack_a', 30, { kinds: ['shot'], stackKey: 'shared', maxStacks: 1 });
  const stackB = def('stack_b', 40, { kinds: ['shot'], stackKey: 'shared', maxStacks: 1 });
  const also = def('also', 50, { kinds: ['shot'] });
  const muted = def('muted', 0, { kinds: ['shot'], excludesTags: ['quiet'] });
  const definitions = [also, stackB, blocked, stackA, first];
  const raw = { kind: 'shot', tick: 7, actorId: 1, sourceId: 9, targetId: 2,
    targetGeneration: 5, x: 10, z: 20, effect: 'hit' };
  const fact = captureHitFact(raw);
  assert.ok(fact && Object.isFrozen(fact) && Object.isFrozen(fact.tags));
  assert.equal(captureHitFact({ kind: 'nonsense' }), null);
  const pipeline = createHitFactPipeline();
  const seen = [];
  const one = pipeline.apply(raw, definitions, { seen });
  assert.deepEqual(one.applied, ['first', 'stack_a', 'also'], 'authored order, exclusion and stack cap apply');
  assert.equal(one.fact.key, fact.key);
  assert.deepEqual(seen, ['first', 'stack_a', 'also']);
  assert.deepEqual(pipeline.apply(fact, definitions, { seen }).applied, [],
    'the same fact cannot apply a definition twice');
  assert.equal(pipeline.claimedCount(), 1);
  const quiet = pipeline.apply({ ...raw, sourceId: 10, tags: ['quiet'] }, [muted, also], { seen });
  assert.deepEqual(quiet.applied, ['also'], 'a definition may refuse a tagged fact');
  const queued = pipeline.queue({ ...raw, sourceId: 11 }, { owner: 'test', wave: 1 });
  assert.ok(queued);
  const dropped = pipeline.flush(definitions, {
    owner: 'test', isCurrent: (entry) => entry.meta.wave === 2,
  });
  assert.deepEqual(dropped.applied, [], 'a stale round drops the captured fact');
  pipeline.queue({ ...raw, sourceId: 12 }, { owner: 'test', wave: 2 });
  assert.deepEqual(pipeline.flush([], { owner: 'test' }).applied, [],
    'removing every card leaves a queued fact with no effect or feedback');
  pipeline.queue({ ...raw, sourceId: 13 }, { owner: 'test', wave: 2 });
  const applied = pipeline.flush([also], { owner: 'test', definitionMajor: true });
  assert.deepEqual(applied.applied.map((row) => row.id), ['also']);
  pipeline.reset();
  assert.equal(pipeline.pendingCount(), 0);
  assert.equal(pipeline.claimedCount(), 0);
  assert.deepEqual(pipeline.apply(fact, definitions).applied, ['first', 'stack_a', 'also'],
    'a reset clears the once-per-fact ledger');
});

test('a fitted Choir-Bell deflects one shot fact once and removal or a new life removes the pulse feedback', () => {
  const sim = createSimulation({ seed: 517, systems: [uniqueLootAbilities] });
  try {
    const { state, bus } = sim;
    state.mode = 'flight';
    const player = sim.spawn({
      type: 'ship', team: 0, alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0,
      radius: 8, mass: 20, data: { fittings: ['unique_choir_bell_aegis'] },
    });
    state.playerId = player.id;
    let pulses = 0;
    bus.on('uniqueLoot:choirBellPulse', () => pulses++);
    const spawnMissile = () => sim.spawn({
      type: 'projectile', team: 1, alive: true, ownerId: 9, pos: { x: -100, z: 0 },
      vel: { x: 200, z: 0 }, radius: 2, mass: 1,
      data: { kind: 'missile', ownerId: 9, targetId: player.id, encounterId: 'shot-fact' },
    });
    const spawnShot = () => {
      const missile = spawnMissile();
      bus.emit('entity:spawned', { entity: missile });
      bus.emit('entity:spawned', { entity: missile }, { duplicate: true });
      return missile;
    };
    bus.emit('encounter:spawned', { encounterId: 'shot-fact' });
    const first = spawnShot();
    assert.equal(first.data.choirBellDeflected, true);
    assert.equal(pulses, 1, 'the same shot fact applies the fitted card once');
    const second = spawnShot();
    assert.equal(second.data.choirBellDeflected, undefined, 'the card is spent for the encounter');
    assert.equal(pulses, 1);
    bus.emit('encounter:resolved', { encounterId: 'shot-fact' });
    bus.emit('encounter:spawned', { encounterId: 'shot-fact' });
    const third = spawnShot();
    assert.equal(third.data.choirBellDeflected, true, 'a resolved encounter starts a fresh fight');
    assert.equal(pulses, 2);
    player.data.fittings = [];
    bus.emit('encounter:resolved', { encounterId: 'shot-fact' });
    bus.emit('encounter:spawned', { encounterId: 'shot-fact' });
    const unfitted = spawnShot();
    assert.equal(unfitted.data.choirBellDeflected, undefined, 'removing the fitted card removes the effect');
    assert.equal(pulses, 2, 'and its feedback');
    player.data.fittings = ['unique_choir_bell_aegis'];
    bus.emit('encounter:resolved', { encounterId: 'shot-fact' });
    bus.emit('save:loaded');
    bus.emit('encounter:spawned', { encounterId: 'shot-fact' });
    const loaded = spawnShot();
    assert.equal(loaded.data.choirBellDeflected, true, 'loading starts with a fresh fact ledger');
    assert.equal(pulses, 3);
  } finally { sim.dispose(); }
});

test('an equipped Domino applies one death fact once and removal or a new round drops its shove and cue', () => {
  const bus = createBus();
  const state = { tick: 0, simTime: 0, mode: 'flight', playerId: 1,
    entities: new Map(), entityList: [], combat: {} };
  state.run = createRunState();
  const session = Object.create(runSession);
  session.init({ state, bus });
  const card = swarmLegendaryByOfferId('legendary_domino');
  bus.emit('run:beginRequested', { kind: 'survival', ruleset: 'swarm', seed: 7, arenaId: 'helios_core' });
  bus.emit('run:transitionRequested', {
    expectedPhase: 'loadout', nextPhase: 'draft', reason: 'test', tick: 0,
  });
  const record = {
    kind: SWARM_LEGENDARY_RECORD_KIND, offerId: card.offerId, legendaryId: card.id,
    name: card.name, wave: 1,
  };
  bus.emit('run:modifierRecordRequested', {
    record, draft: { wave: 1, offered: [card.offerId], picked: card.offerId }, wave: 1,
  });
  const run = state.run;
  run.phase = 'active';
  run.wave = 1;
  const body = (id, pos, team = 1) => ({
    id, type: 'ship', alive: true, team, pos, radius: 8, mass: 20, occupantGeneration: 1,
    physicsBody: { schemaVersion: 1, dynamic: true, mass: 20, radius: 8, shape: 'ball', revision: 0 },
    data: { runCohort: 'survival' },
  });
  const player = body(1, { x: 0, z: 0 }, 0);
  const victim = body(2, { x: 100, z: 0 });
  const neighbor = body(3, { x: 160, z: 0 });
  for (const entity of [player, victim, neighbor]) {
    state.entities.set(entity.id, entity);
    state.entityList.push(entity);
  }
  const impulses = [];
  const cues = [];
  bus.on('audio:cue', (payload) => cues.push(payload));
  const helpers = {
    combatPhysics: { applyImpulse(input) { impulses.push(input); return true; } },
    routeCombatDamage() { return null; },
  };
  const director = createSwarmLegendaryDirector({
    state, bus, helpers, registry: { get() { return null; } },
  });
  director.init();
  assert.deepEqual(activeSwarmLegendaries(run), ['domino']);
  bus.emit('entity:killed', { id: victim.id, killerId: 1, pos: victim.pos });
  bus.emit('entity:killed', { id: victim.id, killerId: 1, pos: victim.pos });
  director.update(1 / 60, state);
  assert.equal(impulses.length, 1, 'one credited death pushes the room once');
  assert.equal(cues.filter((cue) => cue.id === DOMINO_CUE_ID).length, 1, 'the cue follows the applied card once');

  const victim2 = body(4, { x: 100, z: 0 });
  state.entities.set(victim2.id, victim2);
  state.entityList.push(victim2);
  bus.emit('entity:killed', { id: victim2.id, killerId: 1, pos: victim2.pos });
  run.modifiers = [];
  state.simTime += 1;
  director.update(1 / 60, state);
  assert.equal(impulses.length, 1, 'removing the card drops its queued shove');
  assert.equal(cues.filter((cue) => cue.id === DOMINO_CUE_ID).length, 1, 'and its cue');

  run.modifiers = [record];
  run.wave = 2;
  state.simTime += 1;
  const victim3 = body(5, { x: 100, z: 0 });
  state.entities.set(victim3.id, victim3);
  state.entityList.push(victim3);
  bus.emit('entity:killed', { id: victim3.id, killerId: 1, pos: victim3.pos });
  director.update(1 / 60, state);
  assert.equal(impulses.length, 2, 'the next round re-arms the card');
  assert.equal(cues.filter((cue) => cue.id === DOMINO_CUE_ID).length, 2, 'and its feedback');

  const victim4 = body(6, { x: 100, z: 0 });
  state.entities.set(victim4.id, victim4);
  state.entityList.push(victim4);
  bus.emit('entity:killed', { id: victim4.id, killerId: 1, pos: victim4.pos });
  bus.emit('game:new');
  director.update(1 / 60, state);
  assert.equal(impulses.length, 2, 'starting over drops the queued fact');
  assert.equal(cues.filter((cue) => cue.id === DOMINO_CUE_ID).length, 2, 'with no leftover feedback');
  director.destroy();
  session.destroy();
});

test('a real Wide Bore card widens live and previewed Pull once and removal or a new run removes it', () => {
  const newRun = (modifiers) => Object.assign(
    createRunState({ kind: 'survival', ruleset: 'swarm', seed: 5172026 }),
    { phase: 'active', wave: 1, modifiers },
  );
  const wide = { kind: SWARM_TAP_RECORD_KIND, offerId: 'wide_bore', wave: 1 };
  const t = boot({ powerFire: 'press' });
  t.state.run = newRun([wide, { ...wide }]);
  t.host.ingestLaneDomEvent({ type: 'cursorProjection', x: 140, z: 0 });
  t.step();
  const plan = powerPreviewPlan(t.state, 'pull');
  assert.ok(plan && plan.radius > 0);
  assert.ok(Math.abs(plan.radius - FIELD_DEFS.well.radius * 1.4) < 1e-9,
    'a duplicated tap record applies its authored multiplier once');
  t.key('Digit1', true);
  t.step();
  const wells = t.events.filter((event) => event.name === 'fields:deployed'
    && event.payload.kind === 'well');
  assert.equal(wells.length, 1);
  assert.ok(Math.abs(wells[0].payload.radius - plan.radius) < 1e-9,
    'the live release matches the once-scaled preview');

  t.state.run.modifiers = [];
  const removed = powerPreviewPlan(t.state, 'pull');
  assert.ok(Math.abs(removed.radius - FIELD_DEFS.well.radius) < 1e-9,
    'removing the card removes its scale from the preview');
  if (t.state.fields.cooldowns) t.state.fields.cooldowns.well = 0;
  t.key('Digit1', true);
  t.step();
  const wellsAfter = t.events.filter((event) => event.name === 'fields:deployed'
    && event.payload.kind === 'well');
  assert.equal(wellsAfter.length, 2);
  assert.ok(Math.abs(wellsAfter[1].payload.radius - FIELD_DEFS.well.radius) < 1e-9,
    'and from the live release');
  t.state.run = newRun([]);
  assert.ok(Math.abs(powerPreviewPlan(t.state, 'pull').radius - FIELD_DEFS.well.radius) < 1e-9,
    'a new run reads the card-free ledger');
});

test('one power outcome fact publishes one receipt and deny cue; reset clears its fact row', () => {
  assert.equal(POWER_ABILITIES.length, 5);
  for (const ability of POWER_ABILITIES) {
    assert.equal(POWER_PREVIEW_TINT[ability.id], ability.tint, 'preview tint reads the one power table');
  }
  const bus = createBus();
  const emitted = [];
  bus.on('presentation:powerOutcome', (payload) => emitted.push({ type: 'outcome', payload }));
  bus.on('audio:cue', (payload) => emitted.push({ type: 'cue', payload }));
  const state = { tick: 60, simTime: 1, playerId: 1, entities: new Map() };
  powerOutcome(bus, state, 'shove', 'cooldown', { readyAt: 2, pos: { x: 1, z: 2 } });
  powerOutcome(bus, state, 'shove', 'cooldown', { readyAt: 2, pos: { x: 1, z: 2 } });
  assert.equal(emitted.filter((entry) => entry.type === 'outcome').length, 1,
    'the duplicate power fact emits one outcome');
  assert.equal(emitted.filter((entry) => entry.type === 'cue' && entry.payload.id === 'ui_deny').length, 1,
    'and one deny cue');
  hitFactPipeline(state).reset();
  powerOutcome(bus, state, 'shove', 'cooldown', { readyAt: 2, pos: { x: 1, z: 2 } });
  assert.equal(emitted.filter((entry) => entry.type === 'outcome').length, 2,
    'resetting the run clears the old fact row');
});
