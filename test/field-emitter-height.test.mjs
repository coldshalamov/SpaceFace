import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { vfx } from '../src/render/vfx.js';
import { FieldForcePresentation } from '../src/render/forceLanguage/fieldForcePresentation.js';
import { fieldEmitterHeight } from '../src/render/forceLanguage/fieldEmitterHeight.js';
import { PowerFx } from '../src/render/vfx/kit/powerFx.js';
import { DistortionField } from '../src/render/weapons/distortionField.js';
import { WeaponVfxPresenter } from '../src/render/weapons/presenter.js';

function fixture() {
  const pilot = { id: 1, type: 'ship', alive: true, pos: { x: 0, y: 90, z: 0 }, prevPos: { x: 0, y: 50, z: 0 } };
  const anchor = { id: 2, type: 'ship', alive: true, pos: { x: 14, y: -40, z: 0 },
    data: { lootTableId: 'field_anchor_controller' } };
  const well = { id: 'field_anchor_2', kind: 'well', sourceId: 2, ownerId: 2,
    center: { x: 14, z: 0 }, radius: 220, distortionStrength: 185 };
  const scoop = { id: 'field_skim_1', kind: 'sheet', sourceId: 1, ownerId: 1,
    center: { x: 14, z: 0 }, radius: 220, strength: 200 };
  const state = { playerId: 1, simTime: 1, entities: new Map([[1, pilot], [2, anchor]]),
    fields: { active: [well, scoop] }, render: { frameRecord: { fallbackAlpha: .5 } } };
  return { state, well, scoop, anchor };
}

test('Skim surfaces, transport and ranked light sources follow the displayed hull and release there', () => {
  const { state, well, scoop } = fixture();
  const view = new FieldForcePresentation(new THREE.Scene());
  const lights = [{ color: new THREE.Color() }, { color: new THREE.Color() }];
  try {
    view.update(0, state);
    state.simTime += .25;
    view.update(.25, state);
    assert.equal(view.particleBurst.y, 70.7);
    function checkFrame(count) {
      assert.equal(view.batch.count, count);
      for (let n = 0; n < view.batch.count; n++) {
        assert.equal(view.batch.attributes[0].getY(n), Math.fround(70.45));
      }
      // Identical footprints and radii. The second, player-owned source sorts first.
      view.glowRead(lights, 1);
      assert.deepEqual(lights.map(r => [r.active, r.id, r.y]), [[true, scoop.id, 70], [true, well.id, -40]]);
      const sources = [];
      vfx._syncFieldPowerLights.call({
        _fieldGeom: view, state, _playerPos: () => ({ x: 0, z: 0 }),
        _sustainEffect(...args) { sources.push([args[0], args[2], args[8]]); },
      });
      assert.deepEqual(sources, [['field-power', 96, scoop.id], ['field-power', -14, well.id]]);
    }
    checkFrame(33);
    state.entities.clear();
    state.fields.active.length = 0;
    state.simTime += .01;
    view.update(.01, state);
    checkFrame(18); // The pressure front has stopped. Its fading rails are still aloft.
    state.simTime += 3;
    view.update(3, state);
    assert.equal(view.batch.count, 0);
    assert.equal(view.glowRead(lights, 1).some(r => r.active), false);
  } finally { view.dispose(); }
});

test('Mounted snare lens and inward streaks agree at depth, preserve zero and respect reduced motion', () => {
  const { state, well, anchor } = fixture();
  const lens = new DistortionField({ capacity: 1 });
  const presenter = Object.assign(Object.create(WeaponVfxPresenter.prototype), {
    wellDistortion: lens, state, _wellLocal: {}, toLocalXZ: (x, z, out) => Object.assign(out, { x: x - 12, z }),
  });
  const heights = [];
  const fx = Object.assign(Object.create(PowerFx.prototype), {
    time: 1, castFields: new Set(), echoes: new Map(), _toLocal: (x, z) => ({ x, z }),
    reduced: { motion: false }, p: {}, sparks: { emit: p => heights.push(p.y) }, stats: { particles: 0 },
  });
  try {
    presenter._syncWellDistortion({});
    assert.equal(lens.pos.getX(0), 2);
    assert.equal(lens.pos.getY(0), -40);
    fx._sustain(state);
    assert.deepEqual(heights, Array(10).fill(-38.7));
    presenter._syncWellDistortion({ id: 'reduced-motion' });
    assert.equal(lens.mesh.count, 0);
    fx.reduced.motion = true;
    fx.time++;
    fx._sustain(state);
    assert.equal(heights.length, 10);
    well.center.y = 0;
    presenter._syncWellDistortion({});
    assert.equal(lens.mesh.count, 1);
    assert.equal(lens.pos.getY(0), 0);
    delete well.center.y;
    anchor.data = {};
    assert.equal(fieldEmitterHeight(well, state), 0, 'a replacement ship is not the snare');
    assert.equal(fieldEmitterHeight({ ...well, ownerId: 1, sourceId: 3 }, state), 0, 'deployed wells stay planted');
    assert.equal(fieldEmitterHeight({ ...well, kind: 'cone', id: 'field_cone_npc_2' }, state), -40);
  } finally { lens.dispose(); }
});
