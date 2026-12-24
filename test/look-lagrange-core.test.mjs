import assert from 'node:assert/strict';
import test from 'node:test';
import { DirectionalLight, Scene } from 'three';
import { LAGRANGE_CORE } from '../src/data/lagrangeLevel.js';
import { resolveLookLighting, resolveLookMoodId } from '../src/data/lookMoods.js';
import {
  resolveBackgroundPaintedSky, resolveBackgroundSky, resolveSectorVisualProfile,
} from '../src/data/sectorVisualProfiles.js';
import { arenaStageRunForEntry } from '../src/render/arenaSets/arenaStageSet.js';
import { arenaLookProfile } from '../src/render/look.js';
import { render } from '../src/render/renderer.js';

test('the Lagrange Swarm entry selects its own cold sky and core lights', () => {
  const run = arenaStageRunForEntry('swarm:arenaEntered', 'lagrange_crucible', null);
  const sectorProfile = resolveSectorVisualProfile(null);
  const profile = arenaLookProfile(sectorProfile, run.arenaId);
  const lighting = resolveLookLighting(profile);

  assert.equal(resolveLookMoodId(profile), 'lagrange_core');
  assert.equal(lighting.key, sectorProfile.lighting.key * 1.6);
  assert.equal(lighting.keyColor, 0xe4eeff, 'one hard white star');
  assert.equal(lighting.rimColor, 0x7cc4ff, 'Lagrange rim is the cool edge that separates hulls from the sun (dir.punk-layer.md section 2)');
  assert.equal(lighting.rim, 0.9);
  assert.equal(lighting.ambient, 0.12);
  assert.equal(lighting.ambientColor, 0x1a2a4a);
  assert.equal(profile.skyPalette, 'AZURE');
  assert.equal(profile.background.nebulaOpacity, 0);
  assert.equal(arenaLookProfile(sectorProfile, 'cryo_drift').look, 'cryo_graveyard');
  assert.equal(arenaLookProfile(sectorProfile, 'cinder_sluice'), sectorProfile);
  assert.equal(arenaLookProfile(sectorProfile, null), sectorProfile);
});

test('the mounted Lagrange stage aims the rig at the authored core and releases it on exit', async (t) => {
  const key = new DirectionalLight();
  const rim = new DirectionalLight();
  key.position.set(60, 140, 40);
  rim.position.set(-70, 50, -60);
  const at = { x: 6000, z: 9000 };
  const origin = { x: 4800, z: 8700 };
  const owner = {
    state: { playerId: 1, entities: new Map([[1, { pos: at }]]), camera: { focus: {} } },
    scene: new Scene(),
    _keyLight: key,
    _sectorPaletteRig: { lights: { key, rim } },
    _frameMembrane: {
      origin,
      toLocal(pos, out) {
        out.x = pos.x - origin.x;
        out.z = pos.z - origin.z;
        return out;
      },
    },
  };
  const run = arenaStageRunForEntry('swarm:arenaEntered', 'lagrange_crucible', null);
  assert.equal(render._syncArenaStageSet.call(owner, 'swarm:arenaEntered', run), true);
  t.after(() => render._syncArenaStageSet.call(owner, 'sector:enter', null));
  await owner._arenaStageSet?.ready; // Tethys stands no stage of its own

  const core = { x: at.x + LAGRANGE_CORE.x, z: at.z + LAGRANGE_CORE.z };
  const viewpoints = [
    { x: core.x + 600, z: core.z },
    { x: core.x - 500, z: core.z + 400 },
    { x: core.x, z: core.z - 800 },
  ];
  for (const point of viewpoints) {
    Object.assign(owner.state.camera.focus, { x: point.x - origin.x, z: point.z - origin.z });
    render._updateSectorPaletteTransition.call(owner, 1 / 60);
    const dx = core.x - point.x;
    const dz = core.z - point.z;
    const distance = Math.hypot(dx, dz);
    for (const light of [key, rim]) {
      assert.ok(Math.abs(light.position.x / 160 - dx / distance) < 1e-12);
      assert.ok(Math.abs(light.position.z / 160 - dz / distance) < 1e-12);
    }
  }

  key.castShadow = true;
  owner.renderer = { shadowMap: { enabled: true } };
  owner._shadowOrthoExtent = 300;
  owner._shadowReceiverCount = 0;
  owner.state.camera.focus.x += 100;
  render._updateSectorPaletteTransition.call(owner, 1 / 60);
  assert.ok(key.position.x < 0, 'the key tracks with Shadows On and no receivers');

  owner._shadowReceiverCount = 1;
  owner.state.camera.focus.x -= 100;
  render._updateSectorPaletteTransition.call(owner, 1 / 60);
  assert.equal(render._updateShadowFollow.call(owner), true);
  const shadowKey = key.position.clone().sub(key.target.position);
  assert.equal(shadowKey.x, 0);
  assert.equal(shadowKey.z, 160);

  assert.equal(render._syncArenaStageSet.call(owner, 'sector:enter', null), true);
  render._updateSectorPaletteTransition.call(owner, 1 / 60);
  assert.deepEqual(key.position.clone().sub(key.target.position).toArray(), [60, 140, 40]);
  assert.deepEqual(rim.position.toArray(), [-70, 50, -60]);
});

test('a Swarm room change retargets the look even when both rooms share Helios', async (t) => {
  const sectorId = 'sector_helios_prime';
  const looks = [];
  const owner = {
    state: { mode: 'flight', world: { currentSectorId: sectorId }, entities: new Map() },
    scene: new Scene(),
    _syncFoundrySet: render._syncFoundrySet,
    _syncArenaStageSet: render._syncArenaStageSet,
    _applySectorLook: render._applySectorLook,
    _beginSectorPaletteTransition() {},
    setSectorPostProfile() {},
    spaceBg: { onSectorEnter: (sector, profile) => looks.push([sector.id, resolveLookMoodId(profile),
      resolveBackgroundSky(profile)?.plate ?? null, resolveBackgroundPaintedSky(profile)?.plate ?? null]) },
  };
  t.after(() => render._syncArenaStageSet.call(owner, 'sector:enter', null));

  for (const arenaId of ['lagrange_crucible', 'cryo_drift', 'tethys_hub']) {
    owner.state.run = { kind: 'survival', ...arenaStageRunForEntry('swarm:arenaEntered', arenaId, null) };
    assert.equal(render._reconcileFoundrySetWithRun.call(owner), true);
    await owner._arenaStageSet?.ready; // Tethys stands no stage of its own
  }
  // Cryo owns its sky too: the split ice shelf replaces Helios's painting, and leaving Cryo for an ordinary room hands Helios's own sky back.
  assert.deepEqual(looks, [
    ['lagrange_crucible', 'lagrange_core', null, null],
    ['cryo_drift', 'cryo_graveyard', 'sky-cryo-ice-shelf', null],
    [sectorId, 'arcade', 'sky-helios-sunward-limb', null],
  ]);
});
