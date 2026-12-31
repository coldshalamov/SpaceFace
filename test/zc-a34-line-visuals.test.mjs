// The live player cable and latched body.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { stepLineEnvelope } from '../src/core/constraints/masslineController.js';
import { computeTetherLoad, constraintLoadRatio, stepTensionEstimate } from '../src/systems/tetherGameplay.js';
import { createCommittedLineView, fillCommittedLine } from '../src/runtime/combatLineFrames.js';
import { COMBAT_DRAW_ATTACHMENT } from '../src/runtime/combatDrawPacket.js';
import { vfx } from '../src/render/vfx.js';
import {
  masslineCableScreenWidthPx, resolveTetherCableView,
} from '../src/render/masslinePresentation.js';
import { worldSizeForPixels } from '../src/render/weapons/pixelFloor.js';

test('a held rope stays thin and blue until it hauls hard or nears its rating, then eases to red, heart and all', () => {
  const body = (id, x) => ({
    id, alive: true, occupantGeneration: 1, radius: 6, rot: 0,
    pos: { x, z: 0 }, vel: { x: 0, z: 0 }, mass: 35,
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

  // A second of pictures: long enough for any colour to settle.
  function draw(tension, storedLoad, phase = 'loaded', mirrorOnly = false, pull = 0, frames = 60, dt = 1 / 60) {
    link.lastTension = pull * ship.mass;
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
    for (let i = 0; i < frames; i++) owner._updateTetherCable(dt);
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
  assert.ok((warning >> 16) > 0x39 && (warning & 255) < 255 && (warning & 255) > 0x3a);
  // Owner, 12-14: blue, turning red with stress. The cord is mostly heart, so the heart must turn too.
  const checkLimit = (color, message) => {
    const near = (shift, want) => Math.abs(((color >> shift) & 255) - want) < 4;
    assert.ok(near(16, 0xff) && near(8, 0x2b) && near(0, 0x3a), `${message}: ${color.toString(16)}`);
    const core = owner._tetherCable.mesh.material.uniforms.uRopeCore.value[0];
    assert.ok(core.r > 0.85 && core.g < 0.2 && core.b < 0.2, 'and its heart is red, not pink');
  };
  checkLimit(draw(100, 0), 'direct tension reaches the limit');
  checkLimit(draw(0, 100), 'stored reaction alone can reach the limit');
  checkLimit(draw(0, 130, 'loaded', true), 'the matching HUD mirror carries the same envelope');

  // The pull alone, through the worker's row and then from the live joint.
  state.combat.attachments.byId[link.id] = link;
  const cable = owner._tetherCable;
  for (const committed of [combatLine, undefined]) {
    state.render.combatLine = committed;
    assert.equal(draw(0, 0, 'loaded', false, 590), 0x39d0ff);
    checkLimit(draw(0, 0, 'loaded', false, 1000), 'the hull is hauled as hard as it gets');
    assert.equal(cable.overloadMix, 0, 'but the line is nowhere near parting');
    assert.equal(cable.ropeFrame.fray, 0, 'so no strand lifts off it');
  }
  state.render.combatLine = combatLine;
  for (const [from, to] of [[0, 1000], [1000, 0]]) {
    for (const fps of [30, 60, 144]) {
      draw(0, 0, 'loaded', false, from);
      let shown = 0, step = 0;
      do {
        const was = cable.stress;
        draw(0, 0, 'loaded', false, to, 1, 1 / fps);
        assert.ok(from ? cable.stress <= was : cable.stress >= was, 'it never doubles back');
        shown = Math.abs(cable.stress - (from ? 1 : 0));
        step++;
      } while (shown < 0.9 && step < 200);
      assert.ok(step / fps > 0.1 && step / fps <= 0.3, `${from} to ${to} in ${(step / fps).toFixed(2)} s at ${fps} pictures a second`);
    }
  }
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
