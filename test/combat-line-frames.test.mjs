import assert from 'node:assert/strict';
import test from 'node:test';
import { COMBAT_DRAW_ATTACHMENT as A, COMBAT_DRAW_ROW as ROW } from '../src/runtime/combatDrawPacket.js';
import { createCommittedLineView, fillCommittedLine } from '../src/runtime/combatLineFrames.js';

function attachedLine() {
  const source = { id: 1, occupantGeneration: 21, alive: true, pos: { x: 15, z: 3 }, rot: Math.PI / 2, radius: 5 };
  const target = { id: 2, occupantGeneration: 37, alive: true, pos: { x: 44, z: 4 } };
  const attachment = {
    id: 'att_000007', ownerId: 1, ownerGeneration: 21, targetId: 2, targetGeneration: 37,
    sourceAnchorLocal: { x: 4, z: 0 }, targetAnchorLocal: { x: -3, z: 0 }, state: 'active',
  };
  const state = {
    playerId: 1, entities: new Map([[1, source], [2, target]]),
    player: { tether: { active: true, targetId: 2, attachmentId: attachment.id, restLength: 31, phase: 'loaded', reeling: true, load: 0.5 } },
    combat: { attachments: { byId: { [attachment.id]: attachment } } },
  };
  const columns = { attachmentCapacity: 1, attachments: new Float64Array(A.STRIDE), rows: new Float64Array(2 * ROW.STRIDE) };
  columns.rows[ROW.ID] = 1;
  columns.rows[ROW.STRIDE + ROW.ID] = 2;
  return { state, source, target, columns };
}

test('Line packet carries the exact solved endpoints and current reel state without a reply', () => {
  const { state, target, columns } = attachedLine();
  const view = createCommittedLineView();
  const publish = () => view.apply({ epoch: 4, attachments: columns.attachments, attachmentCount: fillCommittedLine(state, columns, 2) });
  publish();
  assert.equal(view.managed, true);
  assert.equal(view.tether.targetGeneration, 37);
  assert.equal(view.tether.attachmentId, 'att_000007');
  // A hull nobody modelled pays the cable out of the deck seat of its swivel, just aft of the
  // centre, rotated by the hull heading. The joint's own anchor stays with the solver.
  assert.ok(Math.abs(view.tether.sourceAnchor.x - 15) < 1e-9);
  assert.ok(Math.abs(view.tether.sourceAnchor.y - .7) < 1e-9);
  assert.ok(Math.abs(view.tether.sourceAnchor.z - 2.1) < 1e-9);
  assert.deepEqual(view.tether.targetAnchor, { x: 41, y: 0, z: 4 });
  assert.equal(view.tether.phase, 'loaded');
  assert.equal(view.tether.reeling, true);
  assert.equal(columns.rows[ROW.ATTACHMENT_COUNT], 1);
  target.pos.x += 4;
  state.player.tether.restLength -= 3;
  publish();
  assert.equal(view.tether.restLength, 28);
  assert.equal(view.tether.targetAnchor.x, 45);
  state.player.tether.active = false;
  publish();
  assert.equal(view.managed, true);
  assert.equal(view.tether, null);
});

test('a rising ship and a sinking tow keep their own elevations separate from socket height', () => {
  const { state, source, target, columns } = attachedLine();
  const view = createCommittedLineView();
  state.combat.attachments.byId.att_000007.targetAnchorLocal.y = 2;
  const publish = (tick, sy, ty) => {
    source.pos.y = sy;
    target.pos.y = ty;
    view.apply({ epoch: 4, tick, attachments: columns.attachments, attachmentCount: fillCommittedLine(state, columns, 2) });
  };
  publish(5, 20, -7);
  publish(6, 30, -9);
  const line = view.tether;
  assert.deepEqual([line.source.prevPos.y, line.source.pos.y, line.sourceAnchor.y], [20, 30, 30.7]);
  assert.deepEqual([line.target.prevPos.y, line.target.pos.y, line.targetAnchor.y], [-7, -9, -7]);
});

test('a recycled endpoint cannot become the committed Line', () => {
  const { state, target, columns } = attachedLine();
  const view = createCommittedLineView();
  target.occupantGeneration++;
  view.apply({ epoch: 4, attachments: columns.attachments, attachmentCount: fillCommittedLine(state, columns, 2) });
  assert.equal(view.managed, true);
  assert.equal(view.tether, null);
});
