// The live player cable, release preview and latched body.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { stepLineEnvelope } from '../src/core/constraints/masslineController.js';
import { computeTetherLoad, constraintLoadRatio, stepTensionEstimate } from '../src/systems/tetherGameplay.js';
import { createCommittedLineView, fillCommittedLine } from '../src/runtime/combatLineFrames.js';
import { COMBAT_DRAW_ATTACHMENT } from '../src/runtime/combatDrawPacket.js';
import { vfx } from '../src/render/vfx.js';
import {
  MASSLINE_LINE_COLOR, masslineCableScreenWidthPx, resolveTetherCableView, tetherEndpointIsStale,
} from '../src/render/masslinePresentation.js';
import { worldSizeForPixels } from '../src/render/weapons/pixelFloor.js';
import {
  createMasslineReleaseArcPlan,
  resolveMasslineReleaseArcPlan,
} from '../src/render/masslineReleaseArc.js';
import {
  MASSLINE_LATCH_RIM_COLOR,
  createMasslineLatchRim,
  resolveMasslineLatchRimPlan,
} from '../src/render/masslineLatchRim.js';

test('a held rope stays thin and blue until its rated load warns, then turns red even for stored recoil', () => {
  const body = (id, x) => ({
    id, alive: true, occupantGeneration: 1, radius: 6, rot: 0,
    pos: { x, z: 0 }, vel: { x: 0, z: 0 },
  });
  const ship = body(1, 0), rock = body(2, 120);
  const link = { id: 'att_000001', state: 'active', ownerId: 1, targetId: 2, ownerGeneration: 1, targetGeneration: 1 };
  const tether = { active: true, targetId: 2, attachmentId: link.id, restLength: 120, strain: 0 };
  const combatLine = createCommittedLineView();
  const columns = { attachmentCapacity: 1, attachments: new Float64Array(COMBAT_DRAW_ATTACHMENT.STRIDE) };
  const state = {
    playerId: 1, entities: new Map([[1, ship], [2, rock]]), player: { tether },
    combat: { attachments: { byId: { [link.id]: link } } },
    render: { combatLine, camera: { position: { x: 60, y: 145.5, z: 0 }, fov: 50 }, viewport: { height: 1080 } },
    settings: {}, simTime: 1,
  };
  const owner = Object.assign(Object.create(vfx), {
    state, helpers: { player: () => ship }, _scene: new THREE.Scene(), _ctmp: new THREE.Color(),
    _c0: new THREE.Color(), _c1: new THREE.Color(), _spawnParticle() {},
    _spawnLocalXZ: {}, _entityLocalXZ: {}, _renderInterpolationAlpha: () => 1,
    _toLocalXZ: (x, z, out) => Object.assign(out, { x, z }),
  });
  owner._initTetherCable();

  function draw(tension, storedLoad, phase = 'loaded', mirrorOnly = false) {
    const envelope = stepLineEnvelope({}, { tension, ratedTension: 100, storedLoad, storedRating: 100 });
    link.loadRatio = envelope.loadRatio;
    tether.phase = phase;
    tether.strain = tension / 100;
    tether.load = computeTetherLoad(phase, tether.strain);
    tether.tensionEstimate = stepTensionEstimate(0, constraintLoadRatio(link), 0.25);
    const attachmentCount = fillCommittedLine(state, columns, 0);
    combatLine.apply({ attachments: columns.attachments, attachmentCount, epoch: 1 });
    assert.ok(combatLine.tether);
    if (mirrorOnly) delete state.combat.attachments.byId[link.id];
    owner._updateTetherCable(1 / 60);
    const { mesh, profile } = owner._tetherCable;
    assert.ok(mesh.visible);
    const halfWidth = profile.coreHalfWidth;
    const pixelSize = worldSizeForPixels(144, 1, 50, 1080);
    assert.ok(Math.abs(masslineCableScreenWidthPx(halfWidth, pixelSize) - 2.5) < 0.001);
    return mesh.material.uniforms.uRopeColor.value[0].getHex();
  }

  assert.equal(draw(0, 0, 'slack'), 0x39d0ff);
  state.massline2 = { throw: { solution: { valid: true, onSolution: true } } };
  assert.equal(draw(55, 0), 0x39d0ff, 'an ordinary tow in a release window stays blue');
  const warning = draw(0, 88);
  assert.ok((warning >> 16) > 0x39 && (warning & 255) < 255 && (warning & 255) > 0x30);
  assert.equal(draw(100, 0), 0xff3030);
  assert.equal(draw(0, 100), 0xff3030, 'stored reaction alone can reach the limit');
  assert.equal(draw(0, 130, 'loaded', true), 0xff3030, 'the matching HUD mirror carries the same envelope');
});

test('the cable alone shows a hold until a predictor or release grade arrives', () => {
  const target = { id: 7, alive: true, pos: { x: 10, z: -4 }, radius: 6 };
  const held = createMasslineReleaseArcPlan();
  resolveMasslineReleaseArcPlan(held, { active: true, held: true, liveTarget: target });
  assert.equal(held.visible, false);
  assert.equal(held.reason, 'held');

  // The legacy states keep their gating: no held flag and no predictor still fails closed.
  const legacy = createMasslineReleaseArcPlan();
  resolveMasslineReleaseArcPlan(legacy, { active: true, liveTarget: target });
  assert.equal(legacy.visible, false);
  assert.equal(legacy.reason, 'no-live-predictor');

  // A live predictor is more specific news than held: the armed aiming window wins.
  const aiming = createMasslineReleaseArcPlan();
  resolveMasslineReleaseArcPlan(aiming, {
    active: true, held: true,
    predictor: { valid: true, onSolution: false, errorRad: 0.2, tolRad: 0.05, predicted: { x: 1, z: 1 } },
    liveTarget: target,
  });
  assert.equal(aiming.visible, true);
  assert.equal(aiming.stage, 'approaching');
  assert.equal(aiming.targetId, target.id);

  // A post-release classification outranks held as well.
  const released = createMasslineReleaseArcPlan();
  resolveMasslineReleaseArcPlan(released, {
    active: true, held: true, classification: 'clean', releaseScore: 1,
    releaseTarget: { pos: { x: 3, z: 3 }, radius: 6 },
  });
  assert.equal(released.visible, true);
  assert.equal(released.stage, 'released');
});

test('row 492: a managed-but-empty committed frame never blanks a held Line', () => {
  const held = { active: true, targetId: 7, phase: 'slack' };
  const remoteHeld = { active: true, sourceId: 3, targetId: 7 };
  const committedLine = { active: true, targetId: 7, phase: 'slack', remote: false, source: {}, target: {} };

  // The packet has no attachment row this tick: the legacy player tether is still the truth.
  const empty = resolveTetherCableView(held, null, { managed: true, tether: null });
  assert.equal(empty.tether, held);
  assert.equal(empty.remote, false);
  assert.equal(empty.committed, false);

  // The packet carries the committed line: it wins, unchanged.
  const committed = resolveTetherCableView(held, null, { managed: true, tether: committedLine });
  assert.equal(committed.tether, committedLine);
  assert.equal(committed.committed, true);

  // Remote line: the packet's own remote flag is the source of truth while a line exists.
  const remoteCommitted = { ...committedLine, remote: true };
  assert.equal(resolveTetherCableView(held, remoteHeld, { managed: true, tether: remoteCommitted }).tether, remoteCommitted);
  // No committed line: a live remote tether is chosen over the local one.
  const remoteLegacy = resolveTetherCableView(held, remoteHeld, { managed: false, tether: null });
  assert.equal(remoteLegacy.tether, remoteHeld);
  assert.equal(remoteLegacy.remote, true);
  // Nothing held at all stays null.
  assert.equal(resolveTetherCableView(null, null, { managed: true, tether: null }).tether, null);
});

test('a live endpoint is never hidden by the previous line’s generation stamp', () => {
  // Live: the packet endpoints are this frame's truth, even when the remembered stamp belongs to
  // a different latched body. This is the slack-at-rest Line that vanished until it went taut.
  assert.equal(tetherEndpointIsStale({
    live: true, sourceGeneration: 3, targetGeneration: 77,
    lastSourceGeneration: 3, lastTargetGeneration: 12,
  }), false);
  // During the release fade the remembered body must still be the same occupant, or the cable
  // would bind a new body that reused the id.
  assert.equal(tetherEndpointIsStale({
    live: false, sourceGeneration: 3, targetGeneration: 12,
    lastSourceGeneration: 3, lastTargetGeneration: 12,
  }), false);
  assert.equal(tetherEndpointIsStale({
    live: false, sourceGeneration: 3, targetGeneration: 77,
    lastSourceGeneration: 3, lastTargetGeneration: 12,
  }), true);
  assert.equal(tetherEndpointIsStale({ live: false, sourceGeneration: 3, lastSourceGeneration: 3 }), false);
});

test('no latch rim ring around bound bodies (no rings around things, owner 2026-11-23)', () => {
  // The Line's colour constant remains exported; the flat ring around latched bodies stays hidden.
  assert.equal(MASSLINE_LATCH_RIM_COLOR.r, MASSLINE_LINE_COLOR.r);
  assert.equal(MASSLINE_LATCH_RIM_COLOR.g, MASSLINE_LINE_COLOR.g);
  assert.equal(MASSLINE_LATCH_RIM_COLOR.b, MASSLINE_LINE_COLOR.b);

  const rim = createMasslineLatchRim();
  assert.equal(rim.mesh.visible, false);

  const tether = { active: true, targetId: 3 };
  const target = { alive: true, pos: { x: 1, z: 2 }, radius: 6 };
  const quietRim = resolveMasslineLatchRimPlan(tether, target, 0, 0, {});
  const loadedRim = resolveMasslineLatchRimPlan(tether, target, 0.8, 0.5, {});
  assert.equal(quietRim.visible, false, 'no rings around things, owner 2026-11-23');
  assert.equal(loadedRim.visible, false, 'no rings around things, owner 2026-11-23');

  const idle = resolveMasslineLatchRimPlan({ active: false }, target, 1, 1, {});
  assert.equal(idle.visible, false);
});
