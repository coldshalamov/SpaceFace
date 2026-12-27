import assert from 'node:assert/strict';
import test from 'node:test';
import { mergeDomainRoot, stageRunProjection } from '../src/sim/runtime/simFacade.js';
import { swarmPairLive, swarmRankAttackStacks } from '../src/data/swarmRanks.js';

const shot = 'gunner_plus_shot', bounce = 'gunner_bounce', pierce = 'gunner_pierce';
const merge = (root, path, v) => mergeDomainRoot(root, path.split('.'), { v }, new Set());

test('worker picks and same-length changes invalidate attack stacks and pair reads', () => {
  const first = Object.freeze([shot]);
  const pilot = { nodes: first, level: 1 };
  const run = { pilot };
  assert.deepEqual(swarmRankAttackStacks(run), [['mod_twin_mount', 1]]);
  assert.equal(merge(run, 'run.pilot', { nodes: [shot, bounce], level: 2 }), run);
  assert.equal(run.pilot, pilot);
  const second = pilot.nodes;
  assert.notEqual(second, first);
  assert.deepEqual(first, [shot]);
  assert.deepEqual(swarmRankAttackStacks(run), [['mod_twin_mount', 1], ['mod_bank_shot', 1]]);
  assert.equal(swarmPairLive(run, 'pinball'), false);
  merge(run, 'run.pilot', { nodes: [shot, bounce], level: 3 });
  assert.equal(pilot.nodes, second);
  assert.equal(pilot.level, 3);
  merge(run, 'run.pilot.nodes', [pierce, bounce]);
  assert.equal(swarmPairLive(run, 'pinball'), true);
  assert.deepEqual(second, [shot, bounce]);
  assert.deepEqual(swarmRankAttackStacks(run), [['mod_bank_shot', 1], ['mod_piercing_core', 1]]);
});

test('whole snapshots preserve other mutable lists and only revise changed modifier records', () => {
  const modifier = { id: 'gun', ids: ['rake'], rank: 1 };
  const modifiers = [modifier];
  const nodes = [shot];
  const wave = [0, 1];
  const run = { pilot: { nodes }, wave, modifiers };
  const copy = structuredClone(run);
  copy.wave[0] = 9;
  assert.equal(merge(run, 'run', copy), run);
  assert.equal(run.wave, wave);
  assert.equal(run.wave[0], 9);
  assert.equal(run.modifiers, modifiers);
  assert.equal(run.pilot.nodes, nodes);
  merge(run, 'run.modifiers', [{ ...modifier, ids: ['snare'] }]);
  assert.notEqual(run.modifiers, modifiers);
  assert.deepEqual(modifiers[0].ids, ['rake']);
  merge(run, 'run', { pilot: { nodes: [] }, wave, modifiers: [] });
  assert.deepEqual(run.modifiers, []);
  assert.deepEqual(run.pilot.nodes, []);
  assert.deepEqual(nodes, [shot]);
});

test('staged and live Adventure mirrors keep purchased ranks fresh across full, leaf and deleted updates', () => {
  const staged = stageRunProjection();
  staged.stageDomains([{ segs: ['player.pilot'], v: { nodes: [bounce], fitted: { bank: 1 } } }]);
  const initial = staged.model.domains.get('player').pilot;
  const oldRanks = initial.fitted;
  const retained = initial.nodes;
  staged.stageDomains([{ segs: ['player', 'pilot'], v: { nodes: [bounce], fitted: { bank: 2 } } }]);
  const state = { player: { credits: 6 } };
  staged.install(state);
  assert.equal(state.player.credits, 6);
  assert.equal(state.player.pilot, initial);
  assert.equal(initial.nodes, retained);
  assert.equal(oldRanks.bank, 1);
  assert.equal(initial.fitted.bank, 2);
  const second = initial.fitted;
  merge(state.player, 'player.pilot.fitted.bank', 2);
  assert.equal(initial.fitted, second);
  mergeDomainRoot(state.player, ['player', 'pilot', 'fitted', 'bank'], { del: true }, new Set());
  assert.deepEqual(initial.fitted, {});
  assert.equal(second.bank, 2);
  merge(state.player, 'player', { pilot: { nodes: [shot], fitted: { shot: 1 } } });
  assert.deepEqual(retained, [bounce]);
  assert.deepEqual(initial.nodes, [shot]);
  assert.deepEqual(initial.fitted, { shot: 1 });
});
