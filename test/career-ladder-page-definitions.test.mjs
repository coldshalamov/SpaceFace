import test from 'node:test';
import assert from 'node:assert/strict';
import { clearLadderDefinitions, createCareerLaddersSystem } from '../src/careers/ladders/careerLadders.js';
import { createLaneSystemFacade } from '../src/runtime/laneSystemFacades.js';
import { buildLadderRailModel, buildMissionLogCareerChip } from '../src/ui/careerLadderView.js';

test('the page alone offers the completed Hauler origin its path in the log and station rail', (t) => {
  clearLadderDefinitions();
  t.after(clearLadderDefinitions);
  const state = { careers: { origins: { hauler: { status: 'completed' } } } };
  const registry = { get: createLaneSystemFacade({ state }) };
  const page = registry.get('careerLadders');
  assert.deepEqual(page.listLadderDefinitions().map(def => def.careerId).sort(),
    ['hauler', 'hunter', 'prospector']);

  const log = buildMissionLogCareerChip(state, registry);
  assert.equal(log.visible, true);
  assert.equal(log.primary.careerId, 'hauler');
  assert.equal(log.primary.canAccept, true);
  const rail = buildLadderRailModel(state, registry);
  assert.equal(rail.visible, true);
  assert.ok(rail.cards.some(card => card.careerId === 'hauler' && card.canAccept));
  assert.equal(state.careers.ladders, undefined, 'presentation must leave the mirror untouched');
});

test('a local simulation hydrates Hunter when the page registered the definitions first', (t) => {
  clearLadderDefinitions();
  t.after(clearLadderDefinitions);
  const get = createLaneSystemFacade({ state: {} });
  const hunter = get('careerLadders').getDefinition('hunter');
  assert.equal(get('careerLadders').getDefinition('hunter'), hunter);

  const state = {};
  const ladders = createCareerLaddersSystem();
  ladders.init({ state });
  t.after(() => ladders.destroy());
  assert.equal(state.careers.ladders.hunter.careerId, hunter.careerId);
  assert.deepEqual(Object.keys(state.careers.ladders.hunter.steps), hunter.steps.map(step => step.id));
});
