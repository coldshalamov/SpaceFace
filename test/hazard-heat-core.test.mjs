import assert from 'node:assert/strict';
import { test } from 'node:test';

import { getCombatKernel } from '../src/combat/kernel.js';
import { CRYO_LOCK_STATUS_ID, helmControlScaleFromCombat } from '../src/combat/cryoLock.js';
import { BURNING_STATUS_ID } from '../src/combat/thermalShock.js';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { consumePhysicsCommand } from '../src/core/physicsAuthority.js';
import { createRunState } from '../src/core/runState.js';
import { admitStructuralFxCue } from '../src/presentation/cueArbitration.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { CRYO_ARENA_ID, cryoZoneAt } from '../src/systems/cryoDriftArena.js';
import { survivalArena } from '../src/systems/survivalArena.js';
import { swarmJuice } from '../src/systems/swarmJuice.js';
import { HAZARD_TOTEM_TAG } from '../src/data/hazardTotems.js';
import { isAttachable } from '../src/systems/tetherGameplay.js';
import { installHazardTotemVisuals } from '../src/render/vfx/hazardArcVfx.js';
import { installVisualOverrides } from '../src/render/visualOverrides.js';

function makeFields() {
  const live = new Map();
  return {
    registerEnvironmental(spec) { live.set(spec.id, spec); return spec; },
    registerExternal(spec) { return this.registerEnvironmental(spec); },
    unregisterExternal(id) { return live.delete(id); },
    updateExternal(id, patch) { const row = live.get(id); if (row) Object.assign(row, patch); return row || null; },
    hasExternal(id) { return live.has(id); },
  };
}

function boot({ ruleset = 'swarm' } = {}) {
  const state = createGameState(7);
  const rawBus = createBus();
  const bus = {
    on: rawBus.on.bind(rawBus),
    off: rawBus.off.bind(rawBus),
    once: rawBus.once.bind(rawBus),
    emit: rawBus.emit.bind(rawBus),
  };
  let nextId = 1;
  const helpers = {
    spawnEntity(spec) {
      const entity = { ...spec, id: nextId++, alive: true,
        pos: spec.pos ? { x: spec.pos.x, z: spec.pos.z } : { x: 0, z: 0 } };
      state.entities.set(entity.id, entity);
      state.entityList.push(entity);
      return entity;
    },
  };
  const fields = makeFields();
  const ctx = { state, bus, helpers, registry: { get: (name) => name === 'fields' ? fields : null } };
  survivalArena.init(ctx);
  const run = createRunState({ kind: 'survival', ruleset, seed: 7 });
  run.arenaId = CRYO_ARENA_ID;
  run.wave = 1;
  run.phase = 'active';
  state.mode = 'flight';
  state.run = run;
  bus.emit('run:wavePlanned', { wave: 1, plan: planWave({ seed: 7, arenaId: CRYO_ARENA_ID, wave: 1 }) });
  const kernel = getCombatKernel(ctx);
  return {
    state, ctx, bus, kernel,
    destroy() { survivalArena.destroy(); kernel.dispose(); },
  };
}

test('the installed Heat Core shelters a tow and shocks cold hostiles without expiring', () => {
  const h = boot();
  try {
    const room = survivalArena._cryoRoom;
    const core = survivalArena._roomSolids.get('heat_manifold');
    assert.ok(core);
    assert.equal(h.state.entityList.filter(e => e.data?.propRole === 'heat').length, 1);
    assert.equal(core.data[HAZARD_TOTEM_TAG], 'heat');
    assert.equal(core.mass, 70);
    assert.equal(core.flags.invuln, true);
    assert.equal(core.data.masslineTetherable, true);
    const visual = installHazardTotemVisuals(installVisualOverrides({ build() { assert.fail('hazards have a package boundary'); } })).build(core);
    assert.equal(visual.name, 'HeatCore');
    assert.match(visual.userData.authoredPackageUrl, /hazard-totems\/heat-core\.glb$/);
    assert.ok(visual.getObjectByName('hazard-heat-glow'));
    assert.ok(!visual.children.some(child => child.isPointLight));
    visual.userData.disposeOwned();
    const at = (x, z) => ({ x: room.at.x + x, z: room.at.z + z });
    const pilot = h.ctx.helpers.spawnEntity({ type: 'ship', team: 0, isPlayer: true, pos: at(-680, 0),
      vel: { x: 0, z: 0 }, hull: 100, hullMax: 100, radius: 12, mass: 2 });
    h.state.playerId = pilot.id;
    h.ctx.helpers.combatPhysics = { createAttachment: () => ({ id: 'joint' }), cutAttachment: () => true };
    assert.equal(core.type, 'prop');
    assert.equal(isAttachable(core, pilot.id, h.state), true);
    const line = h.kernel.attachments.create({ defId: 'tether_standard', ownerId: pilot.id, targetId: core.id });
    assert.equal(line.ok, true, `the Line accepts the Heat Core: ${line.reason}`);
    const enemy = h.ctx.helpers.spawnEntity({ type: 'ship', team: 1, data: { ai: { huntPlayer: true } }, pos: at(-680, 0), vel: { x: 0, z: 0 },
      hull: 100, hullMax: 100, radius: 12, mass: 2,
      physicsBody: { schemaVersion: 1, radius: 12, mass: 2, inertiaY: 1, dynamic: true, revision: 0 } });
    const step = () => { h.state.tick++; h.state.simTime += 1 / 60; h.kernel.prePhysics(1 / 60); survivalArena._tickCryo(h.state); };
    step(); step();
    assert.equal(helmControlScaleFromCombat(h.state, pilot.id), 0.35);
    assert.equal(helmControlScaleFromCombat(h.state, enemy.id), 0.35);
    core.pos = at(-680, 0);
    step(); step();
    assert.equal(helmControlScaleFromCombat(h.state, pilot.id), 1);
    assert.ok(consumePhysicsCommand(enemy)?.impulses?.length, 'cold hostile receives the thermal shock impulse');
    assert.equal(h.state.combat.entities[enemy.id].statuses[CRYO_LOCK_STATUS_ID], undefined);
    assert.equal(cryoZoneAt(room, at(-680, -200)), 'cold');
    // The attachment authority above supplies the same active record the director reads.
    survivalArena._hazards.update(1 / 60, h.state);
    survivalArena._syncCryoProps(h.state);
    assert.equal(room.props.heat[0].radius, 220);
    for (let i = 0; i < 500; i++) survivalArena._syncCryoProps(h.state);
    assert.equal(room.props.heat.length, 1);
    assert.equal(cryoZoneAt(room, at(-680, -200), true), 'insulated');
    h.kernel.attachments.cut(line.attachment.id, pilot.id, 'pilot');
    h.state.simTime += 2.1;
    survivalArena._hazards.update(1 / 60, h.state);
    survivalArena._syncCryoProps(h.state);
    assert.equal(room.props.heat[0].radius, 90);
    assert.equal(cryoZoneAt(room, at(-680, -200), true), 'cold');
    const plume = at(690, 380);
    enemy.pos = at(-680, -200); step(); step(); enemy.pos = plume; step();
    assert.ok(consumePhysicsCommand(enemy)?.impulses?.length, 'the authored plume still shocks');
  } finally { h.destroy(); }
});
