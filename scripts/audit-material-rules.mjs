// Answer the texture/performance rule set over every shipped render package, naming the part.
//
// A package's material list is a screening aid; this reads the actual packaged bytes (glTF JSON,
// KTX2 headers, accessor bounds) so each verdict is about the shipped surface, not a catalogue
// guess. Rules that need a camera (silhouette, faceting, z-fighting, detail at distance) come from
// the captured frames and are answered in the review event; everything measurable from bytes is
// answered here.
//
//   node scripts/audit-material-rules.mjs
//   node scripts/audit-material-rules.mjs --json=out.json [--key=<package>]
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const PACKAGES = 'assets/ships/release/render-packages';
const jsonArg = process.argv.find((a) => a.startsWith('--json='));
const keyArg = process.argv.find((a) => a.startsWith('--key='));
const ONLY = keyArg ? keyArg.slice(6) : null;

// A material that is legitimately untextured: the surface *is* the absence of detail, or the
// emission is the read. Every other opaque structural surface needs albedo + relief.
const BARE_BY_DESIGN = [
  { re: /canopy|_glass$|^glass|glass__dead$/i, why: 'transmission/specular carries the read; grain fights the reflection (rule 1)' },
  { re: /emissive|^glow_|_light_|^esk_light|^Material_slit|^Material_lamp|^Material_Thruster/i, why: 'emission is the surface; albedo and normal have nothing to modulate (rules 1, 13)' },
  { re: /__dead$/i, why: 'extinguished lamp/lens role on a derelict: a dead lamp is a dark flat panel (rule 1)' },
  { re: /hazard_stripe|hazard_volatile/i, why: 'warning markings must stay clean and legible; wear reads as a bug (rule 1)' },
  { re: /solar_cell/i, why: 'photovoltaic face has an authored look, not a worn industrial one (rule 1)' },
  { re: /deck_grate/i, why: 'the grate pattern is the detail; a wear tile muddies it (rule 1)' },
  { re: /VoidDisc|VoidPlane|FractureMouth/i, why: 'narrative absence, meant to read as a featureless void (rule 1)' },
];
function bareReason(name) {
  for (const entry of BARE_BY_DESIGN) if (entry.re.test(name)) return entry.why;
  return null;
}

const KTX2_ID = [0xab, 0x4b, 0x54, 0x58, 0x20, 0x32, 0x30, 0xbb, 0x0d, 0x0a, 0x1a, 0x0a];

// KTX2 header + data-format descriptor. transferFunction 1 = linear, 2 = sRGB. Basis payloads
// still declare it, and KHR_texture_basisu requires the declared space to match the glTF slot.
function readKtx2(buf) {
  for (let i = 0; i < 12; i++) if (buf[i] !== KTX2_ID[i]) return null;
  const out = {
    vkFormat: buf.readUInt32LE(12),
    width: buf.readUInt32LE(20),
    height: buf.readUInt32LE(24),
    levels: buf.readUInt32LE(40),
    scheme: buf.readUInt32LE(44),
    dfdOffset: buf.readUInt32LE(48),
    dfdLength: buf.readUInt32LE(52),
    bytes: buf.length,
    transfer: null,
    model: null,
  };
  // DFD: totalSize(4) vendorId(4) descriptorType(4) version(4) descriptorBlockSize(4) then the
  // colour-model block: colorModel(1) primaries(1) transferFunction(1) flags(1)...
  const base = out.dfdOffset;
  if (buf.length > base + 24) {
    out.model = buf[base + 20];
    out.transfer = buf[base + 22];
  }
  return out;
}

function readGlb(p) {
  const b = fs.readFileSync(p);
  if (b.toString('ascii', 0, 4) !== 'glTF') throw new Error('not a GLB');
  const jsonLength = b.readUInt32LE(12);
  const jsonPadded = jsonLength % 4 === 0 ? jsonLength : Math.ceil(jsonLength / 4) * 4;
  const json = JSON.parse(b.subarray(20, 20 + jsonLength).toString('utf8'));
  const binOffset = 20 + jsonPadded + 8;
  return { bytes: b, json, binOffset, totalBytes: b.length };
}

function imageBytes(glb, imageIndex) {
  const image = (glb.json.images || [])[imageIndex];
  if (!image || image.bufferView === undefined) return null;
  const view = glb.json.bufferViews[image.bufferView];
  const start = glb.binOffset + (view.byteOffset || 0);
  return glb.bytes.subarray(start, start + view.byteLength);
}

// Which texture indices resolve to which image, and which slots each image is bound to.
function textureIndexMap(json) {
  const byIndex = new Map();
  (json.textures || []).forEach((texture, index) => {
    byIndex.set(index, texture.source ?? texture.extensions?.KHR_texture_basisu?.source ?? null);
  });
  return byIndex;
}

const SLOT_SPACE = { baseColor: 'srgb', emissive: 'srgb', normal: 'linear', orm: 'linear', occlusion: 'linear' };

function materialSlots(material) {
  const pbr = material.pbrMetallicRoughness || {};
  const slots = [];
  if (pbr.baseColorTexture) slots.push({ role: 'baseColor', index: pbr.baseColorTexture.index });
  if (material.normalTexture) slots.push({ role: 'normal', index: material.normalTexture.index });
  if (pbr.metallicRoughnessTexture) slots.push({ role: 'orm', index: pbr.metallicRoughnessTexture.index });
  if (material.occlusionTexture) slots.push({ role: 'occlusion', index: material.occlusionTexture.index });
  if (material.emissiveTexture) slots.push({ role: 'emissive', index: material.emissiveTexture.index });
  return slots;
}

function triangleCount(json) {
  let total = 0, prims = 0;
  for (const mesh of json.meshes || []) {
    for (const prim of mesh.primitives || []) {
      prims++;
      if (prim.indices === undefined) {
        const count = json.accessors?.[prim.attributes?.POSITION]?.count || 0;
        total += Math.floor(count / 3);
      } else total += Math.floor((json.accessors?.[prim.indices]?.count || 0) / 3);
    }
  }
  return { triangles: total, prims };
}

function lodLevelOf(names) {
  const found = new Set();
  for (const name of names) {
    const match = /^LOD(\d+)_/i.exec(String(name || ''));
    if (match) found.add(Number(match[1]));
  }
  return [...found].sort((a, b) => a - b);
}

function nodeNameOfNode(json, nodeIndex) {
  return json.nodes?.[nodeIndex]?.name || `node[${nodeIndex}]`;
}

function meshNodeNames(json) {
  const names = [];
  (json.nodes || []).forEach((node, index) => {
    if (node.mesh !== undefined) names.push(node.name || `node[${index}]`);
  });
  return names;
}

const dirs = fs.readdirSync(PACKAGES, { withFileTypes: true })
  .filter((d) => d.isDirectory() && d.name !== '_shared')
  .map((d) => d.name)
  .filter((name) => !ONLY || name === ONLY)
  .filter((name) => fs.existsSync(path.join(PACKAGES, name, 'render.glb')))
  .sort();

const report = [];
for (const key of dirs) {
  const pkgPath = path.join(PACKAGES, key, 'render.glb');
  const glb = readGlb(pkgPath);
  const json = glb.json;
  const texToImage = textureIndexMap(json);
  const imageCache = new Map();
  const imageInfo = (index) => {
    if (imageCache.has(index)) return imageCache.get(index);
    const bytes = imageBytes(glb, index);
    const info = bytes ? readKtx2(bytes) : null;
    const record = { index, name: json.images?.[index]?.name || '', mime: json.images?.[index]?.mimeType || '', ...(info || {}) };
    imageCache.set(index, record);
    return record;
  };

  const findings = [];
  const add = (rule, part, detail) => findings.push({ rule, part, detail });

  const materials = json.materials || [];
  const meshNames = meshNodeNames(json);
  const lods = lodLevelOf(meshNames);
  const { triangles, prims } = triangleCount(json);

  // Which node/material each primitive uses, so a finding can name the part.
  const partByMaterial = new Map();
  for (const node of json.nodes || []) {
    if (node.mesh === undefined) continue;
    const mesh = json.meshes?.[node.mesh];
    for (const prim of mesh?.primitives || []) {
      const mat = materials[prim.material];
      if (!mat) continue;
      const list = partByMaterial.get(mat.name) || new Set();
      list.add(node.name || `node[${json.nodes.indexOf(node)}]`);
      partByMaterial.set(mat.name, list);
    }
  }

  // Rule 4/6/8 bookkeeping: how large is the body, and how large are its maps.
  const positionAccessors = [];
  for (const mesh of json.meshes || []) for (const prim of mesh.primitives || []) {
    const accessor = json.accessors?.[prim.attributes?.POSITION];
    if (accessor?.min && accessor?.max) positionAccessors.push(accessor);
  }
  const extent = (() => {
    if (!positionAccessors.length) return null;
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (const accessor of positionAccessors) for (let axis = 0; axis < 3; axis++) {
      min[axis] = Math.min(min[axis], accessor.min[axis]);
      max[axis] = Math.max(max[axis], accessor.max[axis]);
    }
    return Math.max(max[0] - min[0], max[1] - min[1], max[2] - min[2]);
  })();

  for (const material of materials) {
    const name = material.name || '(unnamed)';
    const pbr = material.pbrMetallicRoughness || {};
    const slots = materialSlots(material);
    const roleByImage = new Map();
    for (const slot of slots) {
      const image = texToImage.get(slot.index);
      if (image === null || image === undefined) continue;
      const list = roleByImage.get(image) || new Set();
      list.add(slot.role);
      roleByImage.set(image, list);
    }
    const hasAlbedo = slots.some((s) => s.role === 'baseColor');
    const hasNormal = slots.some((s) => s.role === 'normal');
    const hasOrm = slots.some((s) => s.role === 'orm');
    const emissiveFactor = material.emissiveFactor || [0, 0, 0];
    const emissive = emissiveFactor.some((v) => v > 0) || slots.some((s) => s.role === 'emissive');
    const parts = [...(partByMaterial.get(name) || [])];

    // Rule 1 / 2: a large opaque structural surface needs albedo, and albedo alone is not enough.
    const bare = bareReason(name);
    if (!emissive && !bare) {
      if (!hasAlbedo) add(1, name, `no albedo map on ${parts.join(', ')}`);
      else if (!hasNormal) add(2, name, `albedo but no relief map on ${parts.join(', ')}`);
    }

    // Rule 3: a placeholder map is a constant. 4x4 or a 32px sheet with no information is not a map.
    for (const slot of slots) {
      const image = texToImage.get(slot.index);
      const info = image === null || image === undefined ? null : imageInfo(image);
      if (!info) continue;
      if (/neutral|placeholder|blank|_flat$|^SF_rough_flat/i.test(info.name || '')) {
        add(3, name, `${slot.role} binds placeholder image "${info.name}"`);
        continue;
      }
      const texels = (info.width || 0) * (info.height || 0);
      if (texels > 0 && texels <= 16) add(3, name, `${slot.role} binds a ${info.width}x${info.height} constant (${info.name || 'unnamed'})`);
    }

    // Rule 4: a tinted albedo multiplies the map; anything far from white crushes the baked colour.
    const factor = pbr.baseColorFactor || [1, 1, 1, 1];
    if (hasAlbedo) {
      const maxChannel = Math.max(factor[0], factor[1], factor[2]);
      if (maxChannel < 0.8) add(4, name, `albedo texture multiplied by tint ${factor.slice(0, 3).map((v) => v.toFixed(3)).join('/')}`);
    }

    // Rule 7: an ORM map whose channels barely vary is a scalar pair, not data.
    if (hasOrm) {
      const image = texToImage.get(slots.find((s) => s.role === 'orm').index);
      const info = image === null || image === undefined ? null : imageInfo(image);
      if (info && info.bytes && info.width * info.height) {
        const bytesPerKTexel = (info.bytes * 1000) / (info.width * info.height);
        // A varying 512px ORM sheet lands well above 3 B/ktex; a flat one and its mip chain do not.
        if (bytesPerKTexel < 2.5) add(7, name, `ORM ${info.width}x${info.height} carries ${bytesPerKTexel.toFixed(2)} B/ktex — scalar rough/metal, not a map`);
      }
    }

    // Rule 9: the same image must not be bound in both a colour and a data space.
    for (const [image, roles] of roleByImage) {
      const spaces = new Set([...roles].map((role) => SLOT_SPACE[role]));
      if (spaces.size > 1) add(9, name, `image ${imageInfo(image).name || image} bound as both ${[...roles].join(' + ')}`);
      const info = imageInfo(image);
      if (info?.transfer) {
        for (const role of roles) {
          const want = SLOT_SPACE[role] === 'srgb' ? 2 : 1;
          if (info.transfer !== want) {
            add(9, name, `${role} image ${info.name || image} declares transfer ${info.transfer === 1 ? 'linear' : info.transfer === 2 ? 'sRGB' : info.transfer}`);
          }
        }
      }
    }

    // Rule 10: glTF normal maps are +Y (OpenGL). A DirectX-flipped sheet is only detectable in the
    // authored pipeline, so record the declared convention the exporter stamped.
    const contract = json.asset?.extras?.spacefaceAsset;
    if (hasNormal && contract?.normalConvention && !/opengl/i.test(contract.normalConvention)) {
      add(10, name, `asset declares normalConvention "${contract.normalConvention}"`);
    }

    // Rule 13: emissive needs neither albedo nor normal.
    if (emissive && (hasAlbedo || hasNormal)) add(13, name, `emissive material also binds ${[hasAlbedo ? 'albedo' : null, hasNormal ? 'normal' : null].filter(Boolean).join(' + ')}`);

    // Rule 16: a full six-map set on a small body is waste.
    if (extent !== null && extent <= 2.5 && slots.length >= 3) {
      add(16, name, `body ${extent.toFixed(2)} WU across carries ${slots.length} map slots`);
    }
  }

  // Rule 5/6: map resolution against what the camera can resolve for this body.
  const uniqueImages = [...new Set(materials.flatMap((m) => materialSlots(m).map((s) => texToImage.get(s.index))))]
    .filter((v) => v !== null && v !== undefined);
  const materialNamesBindingImage = (image) => materials
    .filter((m) => materialSlots(m).some((s) => texToImage.get(s.index) === image))
    .map((m) => m.name || '(unnamed)');
  for (const image of uniqueImages) {
    const info = imageInfo(image);
    if (!info?.width) continue;
    const texels = info.width * info.height;
    const boundBy = materialNamesBindingImage(image).join(', ');
    if (extent !== null && extent <= 3 && info.width > 512) {
      add(5, boundBy, `${info.width}px ${info.name || 'image'} on a ${extent.toFixed(2)} WU prop`);
    }
    if (texels <= 256) add(6, boundBy, `${info.width}x${info.height} ${info.name || 'image'} is below 128px on the closest framing`);
  }

  // Rule 14/15: draw structure.
  if (materials.length > 6) add(15, '(package)', `${materials.length} materials on one prop`);
  if (prims > materials.length * 3 && prims > 12) add(14, '(package)', `${prims} primitives across ${materials.length} materials`);

  // Rule 17/18: LODs must cut triangles.
  if (lods.length > 1) {
    const byLod = new Map();
    for (const node of json.nodes || []) {
      if (node.mesh === undefined) continue;
      const lod = /^LOD(\d+)_/i.exec(String(node.name || ''))?.[1];
      if (lod === undefined) continue;
      const key2 = Number(lod);
      const mesh = json.meshes[node.mesh];
      let count = 0;
      for (const prim of mesh?.primitives || []) {
        count += prim.indices === undefined
          ? Math.floor((json.accessors?.[prim.attributes?.POSITION]?.count || 0) / 3)
          : Math.floor((json.accessors?.[prim.indices]?.count || 0) / 3);
      }
      byLod.set(key2, (byLod.get(key2) || 0) + count);
    }
    const ordered = [...byLod.entries()].sort((a, b) => a[0] - b[0]);
    for (let i = 1; i < ordered.length; i++) {
      const [prevLod, prevTris] = ordered[i - 1];
      const [thisLod, thisTris] = ordered[i];
      if (thisTris >= prevTris) add(17, `LOD${thisLod}`, `${thisTris} triangles vs LOD${prevLod} ${prevTris} — the switch cannot reduce cost`);
    }
    for (let i = 1; i < ordered.length; i++) {
      const [prevLod, prevTris] = ordered[i - 1];
      const [thisLod, thisTris] = ordered[i];
      if (prevTris > 0 && thisTris / prevTris > 0.75) add(17, `LOD${thisLod}`, `${thisTris} tris is ${(100 * thisTris / prevTris).toFixed(0)}% of LOD${prevLod} — too little reduction`);
    }
  }

  // Rule 19: tiny props casting shadows nobody sees.
  for (const node of json.nodes || []) {
    if (node.mesh === undefined) continue;
    if (extent !== null && extent <= 1.5) {
      add(19, node.name || '(mesh)', `body ${extent.toFixed(2)} WU across${node.extras?.spaceface?.castShadow === false ? ' already non-casting' : ''}`);
      break;
    }
  }

  // Rule 20: stacked transparent layers.
  const blendMaterials = materials.filter((m) => m.alphaMode === 'BLEND').map((m) => m.name);
  if (blendMaterials.length > 1) add(20, '(package)', `${blendMaterials.length} blend materials: ${blendMaterials.join(', ')}`);

  // Rule 21: unique big maps that siblings could share.
  const bigImages = uniqueImages.filter((i) => (imageInfo(i).width || 0) >= 1024);
  if (bigImages.length >= 3) add(21, '(package)', `${bigImages.length} maps at 1024px or above`);

  // Rule 22: meshopt on every primitive.
  const uncompressed = (json.bufferViews || []).filter((view) => !view.extensions?.EXT_meshopt_compression
    && !view.extensions?.KHR_meshopt_compression);
  if (uncompressed.length) add(22, '(package)', `${uncompressed.length}/${json.bufferViews.length} buffer views are not meshopt-compressed`);

  // Rule 23: unused UV sets and attributes.
  const usedUvSets = new Set();
  for (const material of materials) for (const slot of materialSlots(material)) {
    const texture = json.textures?.[slot.index];
    usedUvSets.add(texture?.source !== undefined ? slot.index : slot.index);
  }
  for (const mesh of json.meshes || []) for (const prim of mesh.primitives || []) {
    const uvNames = Object.keys(prim.attributes || {}).filter((a) => a.startsWith('TEXCOORD_'));
    const material = materials[prim.material];
    const needsUv = material && materialSlots(material).length > 0;
    if (!needsUv && uvNames.length) add(23, mesh.name || '(mesh)', `UV set present on an untextured primitive`);
    if (uvNames.length > 1) add(23, mesh.name || '(mesh)', `${uvNames.length} UV sets: ${uvNames.join(', ')}`);
    for (const attribute of Object.keys(prim.attributes || {})) {
      if (/^(_|COLOR_1|JOINTS_1|WEIGHTS_1)/.test(attribute)) add(23, mesh.name || '(mesh)', `unused vertex attribute ${attribute}`);
    }
  }

  // Rule 33: a degenerate/degenerate-area triangle is a hole or a z-fight waiting to happen. The
  // release repair removes them; a package that still has the marker means it was bypassed.
  const degenerateNote = (json.accessors || []).some((a) => a.extras?.spacefaceDegenerateRemoved);

  // Rule 34: collision must match what the player sees — record whether the package declares one.
  const hasCollision = (json.nodes || []).some((n) => /COLLISION/i.test(String(n.name || '') || JSON.stringify(n.extras || {})));
  if (!hasCollision) add(34, '(package)', 'no collision reference node in the package');

  report.push({
    key,
    bytes: glb.totalBytes,
    materials: materials.length,
    prims,
    triangles,
    extent: extent === null ? null : Number(extent.toFixed(2)),
    lods,
    images: uniqueImages.length,
    findings,
    degenerateMarker: degenerateNote,
  });
}

const byRule = new Map();
for (const row of report) for (const finding of row.findings) {
  const list = byRule.get(finding.rule) || [];
  list.push({ key: row.key, ...finding });
  byRule.set(finding.rule, list);
}

const failing = report.filter((r) => r.findings.length);
console.log(`packages scanned: ${report.length} | with findings: ${failing.length}`);
console.log('\nrule  findings  packages');
for (const rule of [...byRule.keys()].sort((a, b) => a - b)) {
  const list = byRule.get(rule);
  console.log(`  ${String(rule).padStart(2)}  ${String(list.length).padStart(8)}  ${new Set(list.map((r) => r.key)).size}`);
}

if (process.argv.includes('--detail')) {
  for (const row of failing) {
    console.log(`\n== ${row.key} (${row.materials} materials, ${row.prims} prims, ${row.triangles} tris, ${row.extent} WU)`);
    for (const finding of row.findings) console.log(`   R${String(finding.rule).padStart(2)}  ${finding.part}: ${finding.detail}`);
  }
}

if (jsonArg) {
  fs.writeFileSync(jsonArg.slice(7), JSON.stringify({
    scannedAt: new Date().toISOString(),
    packages: report.length,
    byRule: Object.fromEntries([...byRule.entries()].map(([rule, list]) => [rule, list])),
    rows: report,
  }, null, 2));
  console.log(`\nwrote ${jsonArg.slice(7)}`);
}
