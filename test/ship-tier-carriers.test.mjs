import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'meshoptimizer';
import { createRenderPackageLoader } from '../src/render/renderPackageLoader.js';
import { prepareRenderPackageBlueprint, assembleRenderPackageRecord } from '../src/render/assetLoader.js';
import { loadMotionBank } from '../src/render/motionBank.js';
import { resolvePresentedShipLod } from '../src/render/wholeShipLodPolicy.js';
import {
  buildComposedShip, getFlightRootTemplateCacheDiagnostics, installWholeShipLodFamilyController,
  releaseOwnerInstances,
} from '../src/render/partsLibrary.js';

const pilots = JSON.parse(readFileSync('assets/ships/render-packages/pilots.json')).pilots;

// Keep the real package graph, tier tags, material roles and motion bank.
// Only the GPU texture transcode is replaced for this CPU fixture.
async function loadShip(pilot, t) {
  const loader = createRenderPackageLoader({
    async loadGlb() {
      await MeshoptDecoder.ready;
      const decoder = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
      decoder.register(parser => ({
        name: 'KHR_texture_basisu',
        async loadTexture(index) {
          const texture = new THREE.Texture({ width: 1024, height: 1024 });
          parser.associations.set(texture, { textures: index });
          return texture;
        },
      }));
      const bytes = readFileSync(pilot.outputDir + '/render.glb');
      return decoder.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
    },
    async prepareDecoded(decoded, doc, url, plan) {
      const blueprint = prepareRenderPackageBlueprint(pilot, decoded, doc, { plan });
      if (!doc.runtime.motionBank) return blueprint;
      const motionBank = await loadMotionBank(doc.runtime.motionBank, async uri => new Response(readFileSync(uri)));
      return Object.freeze({ ...blueprint, motionBank });
    },
  });
  const pkg = await loader.load(JSON.parse(readFileSync(pilot.metadataUrl)));
  t.after(() => { pkg.release(); loader.dispose(); });
  return assembleRenderPackageRecord(pkg, pilot.sourceUrl);
}

for (const [key, data] of [
  ['swarm-warden', { defId: 'ship_wasp', lootTableId: 'warden_escort', enemyTypeId: 'warden_escort' }],
  ['helios-span', { defId: 'ship_mule', trafficRole: 'hauler' }],
]) {
  test(key + ' shows exactly the selected tier through transform parents, template reuse and damage', async t => {
    const record = await loadShip(pilots.find(p => p.key === key), t);
    const scene = new THREE.Scene();
    for (const mode of ['fresh', 'reuse', 'uncooked']) {
      // A copied primitive table takes the generic tree binding route.
      // A different radius prevents an earlier template from masking it.
      const source = mode === 'uncooked' ? { ...record, primitives: [...record.primitives] } : record;
      const entity = {
        id: key, type: 'ship', alive: true, team: 1, hull: 100, hullMax: 100,
        radius: mode === 'uncooked' ? 12.25 : 12, pos: { x: 0, z: 0 },
        factionId: data.trafficRole ? 'faction_free' : 'faction_reach', data: { ...data },
      };
      const boundary = new THREE.Group();
      boundary.userData.kind = 'ship';
      const options = { releaseMode: true, requiredWholeShip: true };
      const refs = getFlightRootTemplateCacheDiagnostics().liveInstanceRefs;
      const body = buildComposedShip(entity, new Map([['hull', [source]]]), scene, boundary, options);
      boundary.add(body.root);
      scene.add(boundary);
      entity.mesh = boundary;
      try {
        if (mode === 'reuse') assert.equal(getFlightRootTemplateCacheDiagnostics().liveInstanceRefs, refs + 1);
        assert.equal(body.cookedHull, mode !== 'uncooked');
        installWholeShipLodFamilyController(boundary, entity, null, { ...options, committedAuthored: body });
        assert.equal(boundary.userData.inFileShipTiers, true);
        for (const [now, pixels, expected] of [[0, 72, 'lod2'], [1, 210, 'lod2'], [2, 210, 'lod1'],
          [3, 420, 'lod0'], [4, 215, 'lod0'], [5, 215, 'lod1'], [12, 80, 'lod1'], [13, 80, 'lod2']]) {
          const level = resolvePresentedShipLod(boundary.userData, pixels, now, false);
          assert.equal(level, expected);
          body.root.userData.updateLod(level);
          if (now >= 3 && data.trafficRole) {
            entity.hull = 5;
            body.root.userData.updateDamageState(entity, now);
            assert.equal(body.root.userData.damageState, 'critical');
            assert.ok(body.root.userData.damageParts.secondary.length);
          }
          const visible = [];
          boundary.traverseVisible(n => {
            if ((!n.isMesh && !n.userData.spacefaceInstanceProxy) || !n.userData.spacefaceTags?.lod) return;
            assert.equal(n.userData.spacefaceTags.lod, expected, n.name);
            if (entity.hull === 5) assert.notEqual(n.userData.spacefaceTags.damageRole, 'secondary');
            visible.push(n.name);
          });
          assert.ok(visible.some(name => name.includes('HOOK_DRIVE_CORE')), expected + ' exhaust');
          if (!data.trafficRole) {
            for (const side of ['PORT', 'STARBOARD']) {
              assert.ok(visible.some(name => name.includes('SHIELD_' + side + '_Hull')), side + ' wing');
              assert.ok(visible.some(name => name.includes('HOOK_NAV_' + side)), side + ' nav lamp');
            }
          }
        }
      } finally {
        scene.remove(boundary);
        body.root.userData.detachAuthoredMotion?.();
        await releaseOwnerInstances(boundary);
        for (const instance of body.renderPackageInstances) instance.dispose();
        body.releaseFlightTemplate?.('test complete');
      }
    }
  });
}
