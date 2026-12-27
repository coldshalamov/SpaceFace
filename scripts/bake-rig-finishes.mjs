// node scripts/bake-rig-finishes.mjs
// Use the live synchronous finish recipes without a renderer or game boot.
import { mkdirSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';
import { MeshStandardMaterial, Texture } from 'three';
import { rigFinishPath } from '../src/render/ships/rigFinishSheets.js';
import { hitchFinish } from '../src/render/ships/hitchFinish.js';
import { mulePlateFinish } from '../src/render/ships/mulePlateFinish.js';
import { hawserFinish } from '../src/render/ships/hawserFinish.js';
import { crusherFinish } from '../src/render/ships/ironbackFinish.js';
import { drifterFinish } from '../src/render/ships/drifterFinish.js';

const finishes = {
  ship_kestrel: hitchFinish, ship_mule: mulePlateFinish, ship_hawser: hawserFinish,
  ship_ironback: crusherFinish, ship_drifter: drifterFinish,
};

export function* rigFinishSources() {
  for (const [id, finish] of Object.entries(finishes)) {
    // The Mule only replaces channels present on the donor.
    const map = new Texture();
    const donor = new MeshStandardMaterial({ map, normalMap: map, roughnessMap: map, emissiveMap: map });
    const material = finish(donor);
    const planes = [material.map, material.normalMap, material.roughnessMap, material.emissiveMap];
    yield { id, planes, path: new URL('../' + rigFinishPath(id), import.meta.url) };
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  for (const { planes, path } of rigFinishSources()) {
    const rgba = Buffer.concat(planes.map(texture => texture.image.data));
    mkdirSync(new URL('.', path), { recursive: true });
    writeFileSync(path, gzipSync(rgba, { level: 9 }));
  }
}
