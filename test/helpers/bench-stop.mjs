import assert from 'node:assert/strict';
import { createSimulation } from '../../src/core/sim.js';
import { TECH_NODES } from '../../src/data/tech.js';
import { ships } from '../../src/systems/ships.js';
import { bombs } from '../../src/systems/bombs.js';
import { runSession } from '../../src/systems/runSession.js';
import { survivalDraft } from '../../src/systems/survivalDraft.js';
import { survivalRun } from '../../src/systems/survivalRun.js';

export function benchStop(t, wave = 10, credits = 9000, circuit = null) {
  const sim = createSimulation({ seed: 71, systems: [ships, bombs, runSession, survivalDraft, survivalRun] });
  t.after(() => sim.dispose());
  const { state, bus, registry } = sim;
  const yard = registry.get('ships');
  const run = registry.get('survivalRun');
  const draft = registry.get('survivalDraft');
  const opened = [];
  bus.on('ui:pushScreen', e => opened.push(e.id));
  state.mode = 'flight';
  state.player.researchedNodes = TECH_NODES.map(node => node.id);
  bus.emit('run:beginRequested', { kind: 'survival', ruleset: 'swarm', seed: 71, arenaId: 'helios_core' });
  assert.ok(yard.buyShip({ defId: 'ship_hornet', setActive: true, grant: true }));
  assert.ok(yard.fitModule({ slotIndex: 0, defId: 'wpn_autocannon_s', swarmGrant: true }));
  state.playerId = sim.spawn({ type: 'ship', isPlayer: true, hull: 50, hullMax: 100,
    pos: { x: 0, z: 0 }, data: { defId: 'ship_hornet', fittings: yard.ownedShip().fittings } }).id;
  for (const nextPhase of ['arena_intro', 'wave_intro', 'active']) {
    bus.emit('run:transitionRequested', { expectedPhase: state.run.phase, nextPhase, reason: 'round', tick: state.tick });
  }
  state.run.wave = wave;
  if (circuit) state.run.telemetry.circuit = circuit;
  bus.emit('run:awardRequested', { credits, reason: 'boss' });
  bus.emit('run:waveCleared', { wave, runWave: wave, completionKind: 'cohort', starved: false, admitted: 5 });
  const tick = () => run.update(1 / 60);
  for (let i = 0; i < 300 && state.run.phase !== 'draft'; i++) tick();
  assert.equal(state.run.phase, 'draft');
  const pick = offerId => bus.emit('run:draftPickRequested', { offerId });
  tick();
  assert.equal(state.run.phase, 'refit');
  return { state, bus, registry, opened, yard, draft, pick, tick, offers: () => draft.currentOffers() };
}
