// Give everyday-kit structural materials a shared wear map and world-locked UVs.
//
// The everyday space kit was authored with per-material colour factors and almost no UVs: a typical
// asset has 14 primitives and 1 UV set, so 13 surfaces can never carry a texture. The result is the
// inconsistency this pass exists to remove - one textured deck grate beside a dozen flat colour
// blocks (see .devshots/zcode-esk/frames/).
//
// This applies the treatment the existing one-off helper (texture-everyday-parts.mjs) already proved
// on three assets, but as a data-driven pass over any everyday kit GLB:
//   - every primitive gets a TEXCOORD_0 from a world-locked triplanar box projection, so a tile is
//     physically sized and detail density matches across the kit;
//   - structural roles receive one shared albedo wear tile; colour still comes from the material
//     factor, so hull tints, warning colours and lights stay exactly as authored;
//   - emissive, glass and light roles are deliberately left untextured;
//   - no geometry changes, no new materials, no extra draw calls.
//
//   node scripts/texture-everyday-kit.mjs --dry-run
//   node scripts/texture-everyday-kit.mjs --ids utility_module,crusher_module
import fs from 'node:fs';
import path from 'node:path';
import { Accessor, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';

const ROOT = process.cwd();
const SRC_DIR = 'assets/incubator/everyday_space_kit/source';
const WEAR_PNG = 'assets/incubator/everyday_space_kit/textures/parts_rack_wear.png';
// Relief derived from the wear tile's own luminance, so the chips and scuffs the albedo shows are
// also what the light catches. Without this the kit's surfaces have colour but no surface.
const WEAR_NORMAL_PNG = 'assets/incubator/everyday_space_kit/textures/parts_rack_wear_normal.png';
// World-locked projection: one tile covers UV_METERS of surface, matching the forge fleet's
// 4 m panel module closely enough that density reads consistently beside forged hulls.
const UV_METERS = 3.0;

const DRY = process.argv.includes('--dry-run');
const idsArg = process.argv.find((a) => a.startsWith('--ids='));
const ONLY = idsArg ? new Set(idsArg.slice(6).split(',').map((s) => s.trim()).filter(Boolean)) : null;

// Roles that legitimately carry no paint-wear texture. Signal and hazard markings must stay clean
// and legible: a striped warning band or a nav light with paint wear on it reads as a bug, not as
// detail. These keep their authored colour factors and simply gain UVs.
const SKIP = new Set([
  'esk_glass',
  'esk_solar_cell',
  'esk_radiator_hot',
  'esk_hazard_stripe',
  'esk_hazard_volatile',
  'esk_deck_grate',
]);
const SKIP_PATTERN = /(_light_|^esk_light)/;

// Natural-rock roles take the Forge stone surface (albedo + normal + ORM) rather than the paint
// wear tile: paint wear on raw ore reads as painted ore.
const STONE_TILE = 'tools/blender/forge/textures/forge_stone';
const STONE_ROLES = new Set(['Material_Stone', 'Material_Stone_deep', 'Material_Stone_strata',
  'Material_Stone_quarry', 'Material_Stone_vein', 'Material_Stone_moss', 'Material_Stone_mossDeep',
  'esk_ore_raw']);

async function textureAsset(id) {
  const input = path.join(ROOT, SRC_DIR, `${id}.glb`);
  if (!fs.existsSync(input)) throw new Error(`missing ${input}`);
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
  const doc = await io.read(input);
  const root = doc.getRoot();
  const buffer = root.listBuffers()[0];
  if (!buffer) throw new Error(`${id}: no geometry buffer`);

  // Idempotence: clear any wear/stone tile a previous run of this pass attached, so repeated runs
  // cannot accumulate duplicate textures and so this pass is safe to re-run over the whole kit.
  // Only our own textures are touched; authored maps (e.g. forge_panel_normal) are preserved.
  const isOurs = (tex) => !!tex && /_kit_wear$|_kit_wear_normal$|_kit_stone_/.test(tex.getName() || '');
  let cleaned = 0;
  for (const material of root.listMaterials()) {
    if (isOurs(material.getBaseColorTexture())) { material.setBaseColorTexture(null); cleaned++; }
    if (isOurs(material.getNormalTexture())) material.setNormalTexture(null);
  }
  for (const tex of root.listTextures()) {
    if (isOurs(tex)) tex.dispose();
  }

  const wear = doc.createTexture('esk_kit_wear')
    .setMimeType('image/png')
    .setImage(fs.readFileSync(path.join(ROOT, WEAR_PNG)));
  wear.setURI('');
  const wearNormal = doc.createTexture('esk_kit_wear_normal')
    .setMimeType('image/png')
    .setImage(fs.readFileSync(path.join(ROOT, WEAR_NORMAL_PNG)));
  wearNormal.setURI('');

  // Stone surfaces: albedo + normal + ORM as a set, so rock gets relief rather than a flat tint.
  const stoneTex = {};
  for (const kind of ['albedo', 'normal', 'orm']) {
    const tex = doc.createTexture(`esk_kit_stone_${kind}`).setMimeType('image/png')
      .setImage(fs.readFileSync(path.join(ROOT, `${STONE_TILE}_${kind}.png`)));
    tex.setURI('');
    stoneTex[kind] = tex;
  }

  const textured = new Set();
  const skipped = new Set();
  let uvAdded = 0, uvReused = 0, prims = 0;

  for (const mesh of root.listMeshes()) {
    for (const primitive of mesh.listPrimitives()) {
      prims++;
      const material = primitive.getMaterial();
      const name = material?.getName() || '';
      const position = primitive.getAttribute('POSITION');
      const normal = primitive.getAttribute('NORMAL');
      if (!position || !normal) throw new Error(`${id}/${mesh.getName()}: missing POSITION or NORMAL`);

      if (primitive.getAttribute('TEXCOORD_0')) uvReused++;
      else {
        const count = position.getCount();
        const uv = new Float32Array(count * 2);
        const p = [0, 0, 0], n = [0, 0, 0];
        for (let i = 0; i < count; i++) {
          position.getElement(i, p);
          normal.getElement(i, n);
          // World-locked triplanar: pick the dominant normal axis and project the other two.
          const ax = Math.abs(n[0]), ay = Math.abs(n[1]), az = Math.abs(n[2]);
          let u, v;
          if (ay >= ax && ay >= az) [u, v] = [p[0] / UV_METERS, p[2] / UV_METERS];
          else if (ax >= az) [u, v] = [p[2] / UV_METERS, p[1] / UV_METERS];
          else [u, v] = [p[0] / UV_METERS, p[1] / UV_METERS];
          uv[i * 2] = u;
          uv[i * 2 + 1] = v;
        }
        primitive.setAttribute('TEXCOORD_0', doc.createAccessor()
          .setType(Accessor.Type.VEC2).setArray(uv).setBuffer(buffer));
        uvAdded++;
      }

      if (!material) continue;
      material.setExtras({ ...material.getExtras(), spacefaceUseScalarPbr: true });
      const existing = material.getBaseColorTexture();
      const existingIsOurs = isOurs(existing);

      if (STONE_ROLES.has(name)) {
        material.setBaseColorTexture(stoneTex.albedo);
        material.setNormalTexture(stoneTex.normal);
        material.setMetallicRoughnessTexture(stoneTex.orm);
        textured.add(name);
        continue;
      }
      if (SKIP.has(name) || SKIP_PATTERN.test(name)) {
        // Idempotence: a role that must stay clean never keeps a previous pass's wear tile.
        if (existingIsOurs) { material.setBaseColorTexture(null); material.setNormalTexture(null); }
        skipped.add(name);
        continue;
      }
      material.setBaseColorTexture(wear);
      material.setNormalTexture(wearNormal);
      textured.add(name);
    }
  }

  if (!DRY) {
    const out = path.join(ROOT, SRC_DIR, `${id}.glb`);
    await io.write(out, doc);
  }
  return { id, prims, uvAdded, uvReused, cleaned, textured: [...textured], skipped: [...skipped] };
}

const all = fs.readdirSync(path.join(ROOT, SRC_DIR))
  .filter((f) => f.endsWith('.glb'))
  .map((f) => f.replace(/\.glb$/, ''))
  .filter((id) => !ONLY || ONLY.has(id));

console.log(`${DRY ? 'DRY RUN: ' : ''}${all.length} everyday-kit assets, wear tile ${WEAR_PNG}, ${UV_METERS} m per tile`);
for (const id of all) {
  try {
    const r = await textureAsset(id);
    console.log(`  ${r.id.padEnd(30)} prims=${String(r.prims).padStart(2)} uv+${String(r.uvAdded).padStart(2)} uv=`
      + `${String(r.uvReused).padStart(2)} clean=${String(r.cleaned).padStart(2)} textured=${String(r.textured.length).padStart(2)} skipped=[${r.skipped.join(' ')}]`);
  } catch (err) {
    console.log(`  ${id.padEnd(30)} FAILED: ${err.message}`);
  }
}
