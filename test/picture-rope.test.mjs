// fh2-picture-rope: the cable stays bolted to both moving ships. Drives the live producer
// chain — sim state -> fillCommittedLine into the render-table tether group -> reader latest
// slot -> committed line view (applyTable) -> presentedAnchorXZ (the socket resolver vfx
// draws both cable ends through) — and asserts: both sockets resolve from the same bracket
// as the hulls while orbiting hard; a membership change (new target id/generation) snaps
// only that end to its valid new sample on its first active frame; a skipped publication
// holds, then a committed cut removes the line instead of resurrecting the legacy latch.
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  createRenderTable, createRenderTableReader, createRenderTableWriter,
  RENDER_ROW, RENDER_ROW_STRIDE,
} from '../src/core/renderTable.js';
import { createCommittedLineView, fillCommittedLine } from '../src/runtime/combatLineFrames.js';
import { resolveTetherCableView } from '../src/render/masslinePresentation.js';
import { presentedAnchorXZ } from '../src/render/presentedAnchor.js';
import { createDisplaySample } from '../src/render/snapshotFence.js';
import { createPresentationWorld } from '../src/render/presentationWorld.js';
import { beginFrameRecord } from '../src/render/presentedFrameRecord.js';

const DT = 1 / 60;
const WORLD_EPOCH = 7;

function makeWorld() {
  const source = {
    id: 1, occupantGeneration: 21, alive: true, type: 'ship',
    pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0.4, radius: 6,
  };
  const target = {
    id: 2, occupantGeneration: 37, alive: true, type: 'asteroid',
    pos: { x: 100, y: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, radius: 12,
  };
  const attachment = {
    id: 'att_000007', ownerId: 1, ownerGeneration: 21, targetId: 2, targetGeneration: 37,
    sourceAnchorLocal: { x: 6, z: 0 }, targetAnchorLocal: { x: -12, z: 0 }, state: 'active',
  };
  const state = {
    playerId: 1, tick: 0, simTime: 0, entities: new Map([[1, source], [2, target]]),
    player: {
      tether: {
        active: true, targetId: 2, attachmentId: attachment.id, phase: 'loaded',
        restLength: 100, load: 0.5,
      },
    },
    combat: { attachments: { byId: { [attachment.id]: attachment } } },
    render: {},
  };
  const table = createRenderTable({ capacity: 16, shared: false });
  const reader = createRenderTableReader(table);
  const latestOut = {};
  // The writer the worker lane runs: hull rows and the tether group in one seqlock window.
  const writer = createRenderTableWriter(table, { groups: { tether: fillCommittedLine } });
  const view = createCommittedLineView();
  const bindings = createPresentationWorld();
  const display = createDisplaySample();
  return { state, source, target, attachment, reader, latestOut, writer, view, bindings, display };
}

function publish(world, tick) {
  world.state.tick = tick;
  world.state.simTime = tick * DT;
  world.writer.writeTick(world.state, tick, tick * DT, tick * 16);
  const { snapshot } = world.reader.read(tick);
  world.bindings.updateFromEntities([...world.state.entities.values()]);
  world.bindings.applySharedPoseTable(snapshot, true, world.reader);
  world.display.publish(world.bindings, tick * DT, WORLD_EPOCH,
    { active: true, tableReader: world.reader, snapshot });
  return world.reader.latest(world.latestOut).slot;
}

function feed(world) {
  const slot = world.reader.latest(world.latestOut).slot;
  assert.equal(world.view.applyTable(slot, WORLD_EPOCH), true);
  return slot;
}

function anchorOf(entity, alpha, state) {
  return presentedAnchorXZ(entity, alpha, { x: -1, z: -1 }, -1, state);
}

test('sockets resolve from the same bracket as the hulls during a hard orbit', () => {
  const world = makeWorld();
  publish(world, 0);
  feed(world);
  // ~34 wu/tick of travel: a latest-tick socket would sit a full tick ahead of the drawn hull.
  world.target.pos.x = 130;
  world.target.pos.z = 16;
  const slot = publish(world, 1);
  feed(world);
  const packetTarget = world.view.tether.target;

  const bracket = world.reader.bracket(0.5 * DT, {});
  const rowA = world.reader.rowOf(bracket.slotA, 2, 37);
  const rowB = world.reader.rowOf(bracket.slotB, 2, 37);
  assert.ok(rowA >= 0 && rowB >= 0, 'both bracket samples carry the target life');
  const ax = bracket.slotA.rows[rowA * RENDER_ROW_STRIDE + RENDER_ROW.X];
  const bx = bracket.slotB.rows[rowB * RENDER_ROW_STRIDE + RENDER_ROW.X];
  assert.equal(ax, 100);
  assert.equal(bx, 130);

  try {
    beginFrameRecord(world.state, world.display.sample(0.5 * DT), world.display, DT, DT);
    assert.deepEqual(anchorOf(packetTarget, 0.5, world.state), { x: (ax + bx) / 2, z: 8 },
      'socket is the bracket midpoint the hull is drawn at, not the latest tick');
  } finally {
    world.display.dispose();
    delete world.state.render.frameRecord;
  }
  feed(world); // repeat present of the same tick must keep the bracket
  // Without a table bracket the packet endpoint still blends its own previous sample.
  assert.deepEqual(anchorOf(packetTarget, 0.5, world.state), { x: 115, z: 8 });
  assert.deepEqual(anchorOf(packetTarget, 1, world.state), { x: 130, z: 16 });
  assert.ok(world.view.tether.sourceAnchor.x !== 0 || world.view.tether.sourceAnchor.z !== 0,
    'source socket is on the ship, never the world origin');
});

test('a membership change snaps only the discontinuous end to its first valid sample', () => {
  const world = makeWorld();
  publish(world, 0);
  feed(world);
  world.target.pos.x = 136;
  publish(world, 1);
  feed(world);

  // The latched body is replaced: new id, new generation, far away — first active frame.
  const replacement = {
    id: 9, occupantGeneration: 41, alive: true, type: 'asteroid',
    pos: { x: 500, y: 0, z: -300 }, vel: { x: 0, z: 0 }, rot: 0, radius: 12,
  };
  world.state.entities.delete(2);
  world.state.entities.set(9, replacement);
  world.attachment.targetId = 9;
  world.attachment.targetGeneration = 41;
  world.state.player.tether.targetId = 9;
  try {
    publish(world, 2);
    feed(world);
    const packetTarget = world.view.tether.target;
    assert.equal(packetTarget.id, 9);
    // Bracket midpoint between the old roster and the new body: snap to the new sample.
    beginFrameRecord(world.state, world.display.sample(1.5 * DT), world.display, DT, DT);
    assert.deepEqual(anchorOf(packetTarget, 0.5, world.state), { x: 500, z: -300 },
      'first active frame presents the new body itself — no blend to the previous id or origin');
  } finally {
    world.display.dispose();
    delete world.state.render.frameRecord;
  }
  const packetTarget = world.view.tether.target;
  assert.deepEqual(anchorOf(packetTarget, 0.5, world.state), { x: 500, z: -300 },
    'producer prev-sample tracking snaps on the identity change too');
  assert.deepEqual(anchorOf(packetTarget, 0, world.state), { x: 500, z: -300 });
});

test('a skipped publication holds, then the committed cut removes the line', () => {
  const world = makeWorld();
  publish(world, 0);
  feed(world);
  assert.equal(world.view.tether.active, true);

  // Hard orbit continues; one publication is skipped (tether group dropped that tick).
  world.target.pos.x = 136;
  const dropped = publish(world, 1);
  assert.equal(world.view.applyTable({ ...dropped, groupOverflow: 2 }, WORLD_EPOCH), false);
  assert.equal(world.view.tether.active, true, 'held line survives the skipped publication');
  assert.equal(world.view.tether.target.id, 2);
  assert.deepEqual(anchorOf(world.view.tether.target, 1, world.state), { x: 100, z: 0 },
    'held socket stays on the last applied sample, never origin');
  beginFrameRecord(world.state, world.display.sample(DT), world.display, DT, DT);
  assert.deepEqual(anchorOf(world.view.tether.target, 1, world.state), { x: 136, z: 0 },
    'the selected frame carries the held line along with its moving body');

  // The committed cut lands next tick.
  world.state.player.tether.active = false;
  world.target.pos.x = 172;
  publish(world, 2);
  feed(world);
  assert.equal(world.view.managed, true);
  assert.equal(world.view.tether, null);
  feed(world);

  // A legacy mirror still showing the previous latch must not win over the cut.
  const legacy = { active: true, targetId: 99, phase: 'slack' };
  const resolved = resolveTetherCableView(legacy, null, world.view);
  assert.equal(resolved.tether, world.view.tether);
  assert.equal(resolved.tether, null);
  publish(world, 3);
  feed(world);
  assert.equal(resolveTetherCableView(legacy, null, world.view).tether, null);

  // ...while a fresh managed-empty view (attachment row not landed yet) keeps the lag fallback.
  const fresh = createCommittedLineView();
  assert.equal(fresh.tether, null);
  assert.equal(resolveTetherCableView(legacy, null, fresh).tether, legacy);
  assert.equal(resolveTetherCableView(legacy, null, { managed: true, tether: null }).tether, legacy);
});
