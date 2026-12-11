import assert from 'node:assert/strict';
import test from 'node:test';
import { comboForPair } from '../src/data/hazardTotems.js';
import { totemsOverlap } from '../src/systems/hazardTotems.js';
import { createAuthoritativeRuntime } from '../src/runtime/createAuthoritativeRuntime.js';
import { getNodeSystemFactoryTable } from '../src/runtime/nodeSystemFactoryTable.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import { steer, DT } from './helpers/foundryHallRuntime.mjs';
import * as THREE from 'three';
import { createBus } from '../src/core/eventBus.js';
import { buildShieldBellVisual, updateShieldBellVisuals } from '../src/render/vfx/hazardShieldBellVfx.js';

test('totem pairs are unordered and join at their defined radius', () => {
  const row = comboForPair('shield_bell', 'radiation');
  assert.equal(row.name, 'Sterile Burn');
  assert.equal(comboForPair('radiation', 'shield_bell'), row);
  assert.equal(comboForPair('arc', 'shield_bell').name, 'Storm Bubble');
  assert.equal(comboForPair('fire', 'shield_bell'), null);
  assert.equal(totemsOverlap({ pos: { x: 0, z: 0 } }, { pos: { x: row.joinR, z: 0 } }, row.joinR), true);
  assert.equal(totemsOverlap({ pos: { x: 0, z: 0 } }, { pos: { x: row.joinR + 1, z: 0 } }, row.joinR), false);
});

for (const [kind, name] of [['radiation', 'Sterile Burn'], ['arc', 'Storm Bubble']]) test(`the real Line starts ${name} and credits its damage`, async (t) => {
  const table = getNodeSystemFactoryTable({ tacticalAI: true });
  const runtime = createAuthoritativeRuntime({ profileId: 'production', nodeSafeOnly: true, seed: 11,
    systemLookup: table, slots: { aiSlot: table.get('aiSlot'), flightSlot: table.get('flightSlot'), aiBackend: 'sg06-tactical' } });
  t.after(() => runtime.dispose());
  const { state, bus } = runtime;
  state.mode = 'flight';
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  state.input.actions = {};
  const input = runtime.getSystem('input');
  if (input) input.update = () => {};
  const player = runtime.spawn(makeShipEntitySpec('ship_hornet', { isPlayer: true, player: state.player,
    pos: { x: 0, z: 0 }, factionId: 'faction_free' }));
  state.playerId = player.id;
  assert.equal(await runtime.getSystem('physics').prepareBackend(state, { reset: true }), true);
  bus.emit('run:beginRequested', { kind: 'survival', ruleset: SWARM_RULESET, seed: 11, arenaId: 'lagrange_crucible', startWave: 1 });
  bus.emit('run:loadoutReady', {});
  for (let i = 0; i < 600 && state.run?.phase !== 'active'; i++) {
    if (state.run?.phase === 'draft') bus.emit('run:draftResolved', {});
    if (state.run?.phase === 'wave_intro') bus.emit('run:waveIntroComplete', {});
    runtime.step(DT);
  }
  assert.equal(state.run?.phase, 'active');
  const source = state.entityList.find((e) => e.data?.hazardTotem === kind);
  const bell = state.entityList.find((e) => e.data?.hazardTotem === 'shield_bell');
  assert.ok(source && bell);
  assert.ok(state.entityList.some((e) => e.data?.hazardTotemSpot === 'arc_south'),
    'the arc and bell are booked in the same arena');
  const damage = [];
  bus.on('combat:damage', (p) => { if (p.origin?.kind === 'hazard_combo') damage.push(p); });
  let joined = false;
  state.input.tetherMode = 'cursor';
  state.input.aimIntentActive = true;
  const doses = [];
  const voices = [];
  bus.on('hazard:doseTick', (p) => { if (p.combo === name) doses.push(p); });
  bus.on('audio:cue', (p) => { if (p.id === 'sfx.shieldHit') voices.push(p); });
  for (let i = 0; i < 1200 && !state.player.tether?.active; i++) {
    const dx = source.pos.x - player.pos.x, dz = source.pos.z - player.pos.z;
    if (Math.hypot(dx, dz) > 130) steer(state, player, dx, dz);
    else { state.input.moveX = 0; state.input.moveZ = 0; }
    state.input.aimWorld = { x: source.pos.x, z: source.pos.z };
    state.input.actions.tetherFire = i % 30 === 0;
    runtime.step(DT);
    state.input.actions.tetherFire = false;
  }
  assert.equal(state.player.tether?.targetId, source.id, 'the Line caught the booked source');
  let enemy;
  for (let i = 0; i < 2400 && !joined; i++) {
    if (!enemy && Math.hypot(source.pos.x - bell.pos.x, source.pos.z - bell.pos.z) < 200) {
      enemy = runtime.spawn({ type: 'drone', team: 1, pos: { x: bell.pos.x + 25, z: bell.pos.z },
        vel: { x: 0, z: 0 }, radius: 8, mass: 25, hull: 5000, hullMax: 5000,
        shield: 0, shieldMax: 0, data: { ai: { huntPlayer: true } } });
    }
    steer(state, player, bell.pos.x - source.pos.x, bell.pos.z - source.pos.z);
    runtime.step(DT);
    joined = doses.length > 0;
  }
  assert.ok(joined, 'towing the source into the bell starts the joint pulse');
  if (kind === 'radiation') assert.ok(voices.length, 'the joint pulse sends a real shield voice');
  assert.ok(enemy);
  state.input.moveX = 0; state.input.moveZ = 0;
  for (let i = 0; i < 100 && !damage.some((hit) => hit.targetId === enemy.id); i++) runtime.step(DT);
  assert.ok(damage.some((hit) => hit.targetId === enemy.id && hit.attackerId === player.id),
    'the ordinary combat route credits the dose to the pilot');
  const scene = new THREE.Scene();
  const visual = buildShieldBellVisual(bell);
  scene.add(visual);
  const visualBus = createBus();
  const host = { scene, bus: visualBus };
  updateShieldBellVisuals(host, 1, DT, null);
  visualBus.emit('hazard:doseTick', doses[0]);
  updateShieldBellVisuals(host, 1.05, DT, null);
  const sheets = visual.getObjectByName('bell-sheets');
  const color = new THREE.Color();
  sheets.getColorAt(0, color);
  assert.ok(color.r > 0, 'the actual combo pulse lights the bell surface');
  visual.userData.disposeOwned();
  const director = runtime.getSystem('survivalArena')._hazards;
  assert.equal(director.diagnostics().combos.length, 1, 'one joint effect was active before saving');
  const save = runtime.getSystem('save');
  const snapshot = save.serializeData();
  let loaded = 0;
  bus.on('save:loaded', () => { loaded++; });
  save._restore(snapshot, 'combo-test');
  assert.equal(loaded, 1, 'the actual save restore completed');
  assert.equal(director.diagnostics().combos.length, 0, 'restore clears the old joint effect');
  assert.ok((state.shieldBells?.bells.length || 0) <= 1, 'restore leaves no duplicate bell surface');
});
