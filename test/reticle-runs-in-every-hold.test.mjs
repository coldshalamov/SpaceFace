// The pointer, the selection circle and the telekinesis overlay are UI: a loading-boundary VFX hold
// (holds.vfxFrozen) or perf isolation must not stop them. Drives the real vfx frame update.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { vfx } from '../src/render/vfx.js';
import { createTargetReticle } from '../src/render/targetReticle.js';

globalThis.window = globalThis.window || { innerWidth: 1000, innerHeight: 800, devicePixelRatio: 1 };
globalThis.document = { body: { classList: { contains: (c) => c === 'sf-flight-pointer' } } };

function rig(hold) {
  const enemy = { id: 9, alive: true, radius: 10, team: 'raiders', type: 'fighter', pos: { x: 40, z: 10 } };
  const state = {
    playerId: 1,
    player: { id: 1, team: 'player', targetId: 9, targetKind: 'hostile' },
    entities: new Map([[9, enemy]]),
    settings: { video: {}, accessibility: {} },
    render: { loadSession: { holds: { vfxFrozen: hold.vfxFrozen === true } } },
  };
  const reticle = createTargetReticle({ scene: new THREE.Scene(), eventTarget: new EventTarget() });
  const fake = {
    _scene: {}, state, _targetReticle: reticle, _telekinesisVfx: null,
    _telekinesisLocalize: (x, z, out) => { out.x = x; out.z = z; return out; },
    _telekinesisOpts: { reduced: false },
    _syncFrameMembrane() {}, _isReduced: () => false,
    _updateVerbMarks: vfx._updateVerbMarks,
    _reassertPerfVfxRoots() {}, _perfVfxIsolationRestore: hold.perf === true,
    _worldStep: () => 0, _tetherCableActive: () => false, _npcCableFx: null, _wakeRegistry: null,
  };
  return { fake, reticle };
}

for (const hold of [{ vfxFrozen: true }, { perf: true }, {}]) {
  test(`a Tab lock reaches the reticle while ${JSON.stringify(hold)}`, () => {
    const { fake, reticle } = rig(hold);
    for (let i = 0; i < 24; i++) {
      try { vfx._updateFrame.call(fake, 1 / 60); } catch (e) { if (!/is not a function|undefined/.test(String(e))) throw e; }
    }
    assert.ok(reticle._debug.updates > 0, 'the reticle was updated');
    assert.equal(reticle._debug.lockId, 9);
    assert.ok(['sweep', 'locked'].includes(reticle._debug.mode), 'the core is flying to the lock');
    reticle.dispose();
  });
}
