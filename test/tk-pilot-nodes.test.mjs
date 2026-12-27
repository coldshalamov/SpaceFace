// Wave 2: the Powers-branch telekinesis nodes. Telekinesis itself is the Adventure grant (pilot
// level 3 and up); Swarm owns it from round one, so the nodes that build on it open there at once.
import test from 'node:test';
import assert from 'node:assert/strict';
import { isPilotCardEligible, getPilotCard, pilotNodeStanding } from '../src/data/pilotTree.js';
import {
  telekinesisLevelFor, telekinesisMaxBoxes, telekinesisRechargeFor, telekinesisRechargeS,
  TELEKINESIS_BASE_BOXES, TELEKINESIS_MAX_BOXES,
} from '../src/data/telekinesis.js';

const pilot = (over = {}) => ({ level: 1, points: {}, nodes: [], banked: 1, ...over });
const card = (id) => getPilotCard(id);

test('Telekinesis is an Adventure grant that waits for pilot level 3, and Swarm never offers it', () => {
  const tk = card('conjurer_telekinesis');
  assert.ok(tk, 'the node exists');
  assert.equal(isPilotCardEligible(tk, pilot({ level: 2 }), 'adventure'), false, 'level 2 is too low');
  assert.equal(pilotNodeStanding(tk, pilot({ level: 2 }), 'adventure').needs, 'Needs pilot level 3');
  assert.equal(isPilotCardEligible(tk, pilot({ level: 3 }), 'adventure'), true);
  assert.equal(isPilotCardEligible(tk, pilot({ level: 9 }), 'swarm'), false, 'Swarm owns it already');
});

test('the level nodes wait for Telekinesis in Adventure and are open from round one in Swarm', () => {
  for (const id of ['conjurer_strong_mind', 'conjurer_cold_grip']) {
    const node = card(id);
    assert.ok(node, id);
    assert.equal(isPilotCardEligible(node, pilot({ level: 5 }), 'adventure'), false, id + ' needs the root in Adventure');
    assert.equal(isPilotCardEligible(node, pilot({ level: 5, nodes: ['conjurer_telekinesis'] }), 'adventure'), true);
  }
  assert.equal(isPilotCardEligible(card('conjurer_strong_mind'), pilot(), 'swarm'), true, 'Strong Mind is open in Swarm');
  assert.equal(isPilotCardEligible(card('conjurer_cold_grip'), pilot(), 'swarm'), false, 'Cold Grip is an Adventure card');
  // Wide Mind split by door (curve-06): the single-use +2 node is Adventure's; Swarm deals the
  // ranked card under its own id, open from round one like Strong Mind.
  const wideNode = card('conjurer_wide_mind');
  assert.equal(isPilotCardEligible(wideNode, pilot({ level: 5, nodes: ['conjurer_telekinesis'] }), 'adventure'), true);
  assert.equal(isPilotCardEligible(wideNode, pilot(), 'swarm'), false, 'the Adventure node never deals in Swarm');
  const wideRank = card('conjurer_wide_mind_rank');
  assert.ok(wideRank, 'the ranked Wide Mind card exists');
  assert.equal(isPilotCardEligible(wideRank, pilot(), 'swarm'), true, 'ranked Wide Mind is open in Swarm');
  assert.equal(isPilotCardEligible(wideRank, pilot({ level: 5, nodes: ['conjurer_telekinesis'] }), 'adventure'), false);
});

test('level, boxes and recharge read the owned nodes', () => {
  const state = (nodes) => ({ run: { pilot: { nodes, points: {}, level: 1 } } });
  assert.equal(telekinesisLevelFor(state([])), 1);
  assert.equal(telekinesisLevelFor(state(['conjurer_strong_mind'])), 2);
  // 2026-12-08: Strong Mind is a ranked card (Swarm deals it to rank 3); each rank walks the
  // 5-row table one row. The dead Gravity Storm reference is gone.
  assert.equal(telekinesisLevelFor(state(['conjurer_strong_mind', 'conjurer_strong_mind'])), 3);
  assert.equal(telekinesisLevelFor(state(['conjurer_strong_mind', 'conjurer_strong_mind', 'conjurer_strong_mind'])), 4);
  assert.equal(telekinesisMaxBoxes(state([])), TELEKINESIS_BASE_BOXES);
  assert.equal(telekinesisMaxBoxes(state(['conjurer_wide_mind'])), TELEKINESIS_MAX_BOXES);
  assert.equal(TELEKINESIS_MAX_BOXES - TELEKINESIS_BASE_BOXES, 2, 'Wide Mind is two more boxes');
  assert.equal(telekinesisRechargeFor(state([]), 1), telekinesisRechargeS(1));
  assert.equal(telekinesisRechargeFor(state(['conjurer_strong_mind']), 2), telekinesisRechargeS(2));
});
