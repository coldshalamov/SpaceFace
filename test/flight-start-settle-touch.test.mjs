// The material-settle touches used to live as an inline block in renderer.js; the
// residency owner now runs them (admitOpeningUnitsAcrossSlices, 1bc53bed34 "Keep
// opening admission under the residency owner"). This pins the same behaviour at
// that seam: hidden chains are revealed only for the synchronous touch draw and
// restored afterwards, grouped touches draw a batch in one render while single
// touches draw per subject, the render target is restored, and a throwing touch
// is reported per result row without abandoning the cohort.

import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { admitOpeningUnitsAcrossSlices, touchSubjectOnExactTarget } from '../src/render/residencyManager.js';
import { revealSubjectWithAncestors } from '../src/render/compilePresentSlice.js';

function setup(throws) {
  const scene = new THREE.Scene();
  const holder = new THREE.Group();
  holder.visible = false;
  scene.add(holder);
  const subjects = [];
  for (let i = 0; i < 8; i++) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
    mesh.visible = false;
    holder.add(mesh);
    subjects.push(mesh);
  }
  let target = null;
  let draws = 0;
  const seen = new Set();
  const renderer = {
    getRenderTarget: () => target,
    setRenderTarget: (v) => { target = v; },
    render() { draws++; scene.traverseVisible((o) => { if (o.isMesh) seen.add(o); }); },
  };
  const camera = new THREE.PerspectiveCamera();
  const touchOne = (subject) => {
    if (throws) throw new Error('touch-failed');
    const restore = revealSubjectWithAncestors(subject);
    try {
      return touchSubjectOnExactTarget(renderer, null, subject, camera, scene);
    } finally { restore(); }
  };
  const touchMany = (group) => {
    if (throws) throw new Error('touch-failed');
    const restores = group.map((s) => revealSubjectWithAncestors(s));
    try {
      return touchSubjectOnExactTarget(renderer, null, group, camera, scene);
    } finally {
      for (let i = restores.length - 1; i >= 0; i--) restores[i]();
    }
  };
  return {
    scene, holder, subjects, renderer,
    stats: () => ({ draws, seen, target: renderer.getRenderTarget() }),
    options: (grouped) => ({
      subjects,
      beginReadinessBatch: () => ({ async drain() { return {}; }, close() {}, restoreEntryTarget() {} }),
      compileOne: async () => ({}),
      ...(grouped ? { touchMany, touchBatchSize: 4 } : { touchOne }),
      yieldToMain: async () => {},
    }),
  };
}

for (const grouped of [true, false]) {
  for (const throws of [false, true]) {
    test(`settle preserves hidden chains and cadence (grouped=${grouped}, throw=${throws})`, async () => {
      const s = setup(throws);
      const out = await admitOpeningUnitsAcrossSlices(s.options(grouped));
      assert.equal(out.touched, 8);
      assert.equal(s.holder.visible, false);
      assert.ok(s.subjects.every((m) => m.visible === false));
      assert.equal(s.stats().target, null);
      if (!throws) {
        // Grouped: batches of four behind the shell -> 2 draws. Single: one draw per subject.
        assert.equal(s.stats().draws, grouped ? 2 : 8);
        assert.equal(s.stats().seen.size, 8, 'every subject still issues its draw');
      } else {
        assert.ok(out.results.every((r) => r.touchError?.message === 'touch-failed'));
      }
    });
  }
}
