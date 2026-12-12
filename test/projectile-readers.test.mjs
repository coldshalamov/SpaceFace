import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { WEAPONS } from '../src/data/weapons.js';
import { weapons } from '../src/systems/weapons.js';
import { aiPorts } from '../src/systems/aiPorts.js';
import { killReplay, ADVENTURE_POSE_STRIDE } from '../src/systems/killReplay.js';
import { bindStuntEvidence, unbindStuntEvidence } from '../src/combat/stuntEvidence.js';
import {
  sampleProjectileEvidence, serializeProjectileEvidence, restoreProjectileEvidence,
} from '../src/combat/stuntProjectileEvidence.js';

test('perception, tape and stunt history distinguish two shots that reused both id and flight row', t => {
  const sim = createSimulation({ seed: 47, systems: [aiPorts, weapons, killReplay], updateOrder: [] });
  const { state } = sim;
  t.after(() => { unbindStuntEvidence(state); sim.dispose(); });
  state.mode = 'flight';
  const pilot = sim.spawn({ type: 'ship', team: 0, pos: { x: 0, z: 0 }, radius: 6 });
  const fighter = sim.spawn({ type: 'ship', team: 1, pos: { x: 125, z: 0 }, radius: 6 });
  state.playerId = pilot.id;
  bindStuntEvidence(state);
  const def = WEAPONS.find(w => w.id === 'wpn_pulse_laser_s');
  const fire = () => {
    sim.registry.get('weapons')._spawnProjectile(pilot, { ...def, defId: def.id }, def, 0, fighter, false, state, {});
    return state.entityIndex.projectiles.at(-1);
  };
  const record = () => {
    for (let i = 0; i < ADVENTURE_POSE_STRIDE; ++i) {
      state.tick++;
      sim.registry.get('killReplay').update(1 / 60, state);
    }
    sampleProjectileEvidence(state, sim.bus);
    const rows = state.replay.latestPoseSample.poses.filter(e => e.type === 'projectile');
    assert.equal(rows.length, 1);
    const seen = sim.helpers.aiSensors.liveFrameFor(fighter.id, state.tick).contacts
      .filter(c => String(c.id) === rows[0].id);
    assert.equal(seen.length, 1);
    assert.equal(seen[0].ownerId, pilot.id);
    assert.equal(seen[0].team, rows[0].team);
    assert.equal(seen[0].pos.x, rows[0].x);
    return rows[0];
  };
  const first = fire(), slot = first._slot;
  const oldPose = record();
  const saved = serializeProjectileEvidence(state);
  assert.equal(Object.keys(saved.shots).length, 1);
  restoreProjectileEvidence(state, saved);
  sim.helpers.removeEntity(first.id, { immediate: true });
  pilot.pos.x = 40;
  const next = fire();
  assert.equal(next.id, first.id);
  assert.equal(next._slot, slot);
  const newPose = record();
  assert.equal(newPose.generation, next.occupantGeneration);
  assert.equal(oldPose.generation, first.occupantGeneration);
  assert.equal(newPose.x - oldPose.x, 40);
  const history = serializeProjectileEvidence(state);
  assert.deepEqual(Object.keys(history.shots), [next.data.stuntProjectile.lifeId]);
});
