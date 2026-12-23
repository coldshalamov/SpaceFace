import assert from 'node:assert/strict';
import { createSimulation } from '../../src/core/sim.js';
import { runXpForLevel } from '../../src/core/runState.js';
import { TECH_NODES } from '../../src/data/tech.js';
import { runSession } from '../../src/systems/runSession.js';
import { ships } from '../../src/systems/ships.js';
import { survivalDraft } from '../../src/systems/survivalDraft.js';
import { survivalRewards } from '../../src/systems/survivalRewards.js';

export function swarmBench(t, { wave = 10, hull = 'ship_hornet', gear = [], credits = 900, level = 2,
  clear = false, wounded = false } = {}) {
  const seed = 71;
  const sim = createSimulation({ seed, systems: [ships, runSession, survivalDraft, survivalRewards] });
  t.after(() => sim.dispose());
  const { state, bus } = sim;
  const yard = sim.registry.get('ships');
  const draft = sim.registry.get('survivalDraft');
  state.mode = 'flight';
  state.player.researchedNodes = TECH_NODES.map(node => node.id);
  bus.emit('run:beginRequested', { kind: 'survival', ruleset: 'swarm', seed, arenaId: 'helios_core' });
  assert.ok(yard.buyShip({ defId: hull, setActive: true, grant: true }));
  gear.forEach((defId, slotIndex) => assert.ok(yard.fitModule({ slotIndex, defId, swarmGrant: true })));
  if (wounded) state.playerId = sim.spawn({ type: 'ship', isPlayer: true, hull: 50, hullMax: 100,
    pos: { x: 0, z: 0 }, data: { defId: hull, fittings: yard.ownedShip().fittings } }).id;
  function transition(nextPhase) {
    bus.emit('run:transitionRequested', { expectedPhase: state.run.phase, nextPhase, reason: 'round', tick: state.tick });
    assert.equal(state.run.phase, nextPhase);
  }
  transition('arena_intro');
  transition('wave_intro');
  transition('active');
  state.run.wave = wave;
  bus.emit('run:awardRequested', { credits, xp: runXpForLevel(level), reason: 'boss' });
  if (clear) bus.emit('run:waveCleared', { wave, runWave: wave, completionKind: 'cohort', starved: false, admitted: 5 });
  transition('cleanup');
  transition('draft');
  if (state.run.pilot?.offer) bus.emit('run:pilotCardRequested', { index: 0 });
  transition('refit');
  const pick = offerId => offerId == null ? draft.closeRefit() : bus.emit('run:draftPickRequested', { offerId });
  const offers = () => draft.currentOffers();
  return { state, bus, yard, draft, pick, offers, transition };
}
