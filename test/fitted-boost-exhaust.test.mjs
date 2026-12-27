import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { MODULE_BY_ID } from '../src/data/modules.js';
import { fittingsFromDefaultModules, makeShipEntitySpec } from '../src/systems/shipSpec.js';
import {
  createAdventurePlayerRecipe, FIRST_ADVENTURE_PLAYER_RECIPE_KEY, readAdventurePlayerRecipe,
} from '../src/runtime/adventurePlayerPictureRecipe.js';
import { BOOST_EXHAUST, FITTED_BURN } from '../src/render/thruster/recipes/plasmaStreamRecipe.js';
import { PlasmaStreamSystem } from '../src/render/thruster/systems/plasmaStream.js';

function rig(t) {
  const stream = new PlasmaStreamSystem(THREE);
  stream.attach(new THREE.Scene());
  t.after(() => stream.dispose());
  const owner = { id: 7, radius: 16, hull: 100, hullMax: 100, boost: { energy: 100, max: 100 } };
  const bells = [-3, 3].map(z => ({ x: 0, y: 0, z, ax: 1, az: 0, bellRadiusWU: 1 }));
  const profile = 'engine_ion_twin';
  const { uniforms } = stream._ribbons.material;
  let time = 0;
  function fly(boost = 1, a11y = {}, frames = 45) {
    let result;
    for (let i = 0; i < frames; i++) {
      time += 1/60;
      for (const bell of bells) bell.x += 2;
      result = stream.update(1/60, bells, { throttle: 1, drive: 1, speed: 120, boost }, a11y, owner, time, profile);
    }
    return result;
  }
  return { stream, bells, owner, fly, profile, uniforms, pressure: uniforms.uPressure.value };
}

test('a real worker fit colours both engine mouths, forge, gas, light and wake without replacing hardware', t => {
  const { stream, bells, owner, fly, profile, uniforms, pressure } = rig(t);
  const fittings = fittingsFromDefaultModules('ship_ironback', ['mod_engine_fusion_m', 'mod_afterburner_m']);
  const ship = makeShipEntitySpec('ship_ironback', {
    fittings, isPlayer: true, team: 0, factionId: 'faction_free', legacyWeaponFallback: false,
  });
  const recipe = createAdventurePlayerRecipe(ship, FIRST_ADVENTURE_PLAYER_RECIPE_KEY);
  owner.data = readAdventurePlayerRecipe(JSON.parse(JSON.stringify(recipe))).data;
  assert.ok(owner.data.fittings.includes('mod_afterburner_m'));
  const { geometry, material, mesh } = stream._ribbons;
  const children = stream.group.children.length;
  const glow = MODULE_BY_ID.get('mod_engine_fusion_m').visuals.glow;
  stream.presentIdleBells({ entity: owner, profileId: profile, plume: { poses: bells, count: 2 } });
  assert.equal(stream._throat.material.uniforms.uColor.value.getHexString(), glow.slice(1));
  assert.equal(stream.eventLightSource(), null);
  assert.equal(mesh.visible, false);
  fly();
  for (const color of [uniforms.uMidColor, stream._throat.material.uniforms.uColor,
    stream._forge.material.uniforms.uEdgeColor, ...stream._trails.map(trail => trail.material.uniforms.uMidColor)]) {
    assert.equal(color.value.getHexString(), glow.slice(1));
  }
  assert.equal(stream.eventLightSource().plumeCore, glow);
  const burnerCells = pressure.w;
  const signatures = new Set();
  for (const id of Object.keys(FITTED_BURN)) {
    owner.data = { defId: 'ship_ironback', fittings: [id] };
    fly();
    if (id === 'mod_engine_fusion_m') assert.ok(pressure.w < burnerCells);
    assert.equal(uniforms.uMidColor.value.getHexString(), MODULE_BY_ID.get(id).visuals.glow.slice(1));
    assert.ok(pressure.y <= BOOST_EXHAUST[profile].spread);
    assert.equal(mesh.count, 2);
    signatures.add(pressure.toArray().slice(1).join());
  }
  assert.equal(signatures.size, Object.keys(FITTED_BURN).length);
  owner.data.fittings = ['mod_engine_ion_m'];
  fly();
  assert.equal(stream.eventLightSource().plumeCore, null);
  const { spread, twist, cells } = BOOST_EXHAUST[profile];
  assert.deepEqual(pressure.toArray().slice(1), [spread, twist, cells]);
  assert.ok(mesh.geometry === geometry && mesh.material === material);
  assert.equal(stream.group.children.length, children);
});

test('low charge narrows the outer burn continuously and leaves the jet length and reduced-motion path intact', t => {
  const { owner, fly, pressure } = rig(t);
  owner.data = { fittings: ['mod_engine_fusion_m'] };
  const fullLength = fly(1, {}, 120).jetLengthWU; // settle the initial gas slug
  const full = pressure.x;
  let last = full;
  for (let energy = 30; energy >= 0; energy--) {
    owner.boost.energy = energy;
    const result = fly(1, {}, 1);
    assert.ok(pressure.x <= last + 0.001 && pressure.x > last - 0.03);
    assert.ok(Math.abs(result.jetLengthWU - fullLength) < 0.1);
    last = pressure.x;
  }
  assert.ok(last > full * 0.6 && last < full * 0.65);
  fly(1, { reducedMotion: true, reducedFlash: true });
  assert.ok(pressure.x < last * 0.6);
  fly(0, {}, 120);
  assert.ok(pressure.x < 0.001);
});
