// Production-owned visual selection readers for the comparison tape.
// The resolver deliberately imports the renderer's selector functions instead of
// inventing a parallel art mapping. Unsupported rows fail the capture; they are
// never replaced by placeholder geometry.

import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = process.cwd();
const releaseManifest = JSON.parse(readFileSync(join(ROOT, 'assets/ships/release/release_manifest.json'), 'utf8'));
const partsManifest = JSON.parse(readFileSync(join(ROOT, 'assets/ships/parts/parts_manifest.json'), 'utf8'));
const releaseBySource = new Map();
const releaseByRelease = new Map();
for (const row of releaseManifest.assets || []) {
  if (row.source) releaseBySource.set(row.source, row);
  if (row.release) releaseByRelease.set(row.release, row);
}
const partsByFile = new Map();
for (const row of partsManifest.parts || []) if (row.file) partsByFile.set(row.file, row);

const {
  wholeShipVisualForEntity,
  wholeShipHullPlacement,
  paletteFor,
  authoredPayloadFileForEntity,
  resolvePlaceFileForEntity,
} = await import('../../src/render/partsLibrary.js');
const { wreckPackagedFile } = await import('../../src/render/visualFactory.js');
const { resolveWeaponRecipe, flightColorsForEntity } = await import('../../src/render/weapons/recipes.js');
const { authoredRockPlaceId } = await import('../../src/data/rockSubstances.js');
const { foundryFurnitureShape } = await import('../../src/data/foundryFurniture.js');
const { asteroidVisual } = await import('./procedural-geometry.mjs');

export function sha256File(path) {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

export function stableStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(',')}}`;
}

export function stableHash(value) {
  return createHash('sha256').update(stableStringify(value)).digest('hex');
}

function shortHash(value) {
  return stableHash(value).slice(0, 12);
}

function finiteNumber(value, fallback = 0) {
  return Number.isFinite(Number(value)) ? Number(value) : fallback;
}

function sanitizePalette(palette) {
  if (!palette || typeof palette !== 'object') return null;
  const out = {};
  for (const key of Object.keys(palette).sort()) {
    const value = palette[key];
    if (typeof value === 'string' || Number.isFinite(value) || typeof value === 'boolean') out[key] = value;
  }
  return out;
}

function fileSha(path) {
  try { return sha256File(join(ROOT, path)); } catch (_) { return null; }
}

function glbEntry(file, visualKey, extra = {}) {
  const defaultSourcePath = `assets/ships/parts/${file}`;
  const releasePath = `assets/ships/release/parts/${file}`;
  const release = releaseBySource.get(defaultSourcePath) || releaseByRelease.get(releasePath) || null;
  const sourcePath = release?.source && existsSync(join(ROOT, release.source)) ? release.source : defaultSourcePath;
  const part = partsByFile.get(file) || null;
  const sourceSha256 = release?.sourceSha256 || fileSha(sourcePath);
  const releaseSha256 = release?.releaseSha256 || fileSha(releasePath);
  if (!sourceSha256) throw new Error(`visual ${visualKey}: missing source GLB ${sourcePath}`);
  return {
    kind: 'glb',
    path: sourcePath,
    releasePath,
    sourceSha256,
    sha256: sourceSha256,
    releaseSha256,
    stagedPath: `res://assets/parts/${file}`,
    coordinateSystem: '+X forward, +Y up, +Z starboard; metres/world units',
    bounds: part?.bounds || null,
    sourceLength: finiteNumber(part?.bounds?.dimensionsM?.[0], 1),
    authoredEnvelope: part?.bounds?.dimensionsM
      ? Math.max(...part.bounds.dimensionsM.map((v) => finiteNumber(v, 0))) : 1,
    ...extra,
  };
}

function appearanceIdentity(entity, palette, file) {
  const data = entity?.data || {};
  return {
    file,
    factionId: entity?.factionId || null,
    team: entity?.team ?? null,
    defId: data.defId || null,
    archetypeId: data.archetypeId || data.hostileId || null,
    palette,
    decalId: palette?.decalId || null,
  };
}

function shipVisual(entity) {
  const selection = wholeShipVisualForEntity(entity, { requiredWholeShip: true });
  if (!selection || !selection.file) return null;
  const palette = sanitizePalette(paletteFor(entity));
  const identity = appearanceIdentity(entity, palette, selection.file);
  const revision = shortHash(identity);
  const visualKey = `ship:${selection.file.replace(/^wholeships\/|\.glb$/g, '')}:${revision}`;
  const part = partsByFile.get(selection.file) || null;
  const placement = part ? wholeShipHullPlacement({
    assetId: selection.assetId || part.id,
    bounds: { size: part.bounds?.dimensionsM || [1, 1, 1] },
  }) : { targetLength: 1.72 };
  return {
    visualKey,
    appearanceRevision: revision,
    manifest: glbEntry(selection.file, visualKey, {
      assetId: selection.assetId || part?.assetId || part?.id || null,
      fit: 'ship-radius-normalized-length',
      normalizedTargetLength: finiteNumber(placement.targetLength, 1.72),
      palette,
      scale: 1,
      transforms: {
        hullGroupScale: 'entity.radius / 1',
        partScale: 'normalizedTargetLength / sourceLength',
        yaw: 'rotation.y = -entity.rot',
      },
    }),
  };
}

function placeVisual(entity, file, keyPrefix = 'place') {
  if (!file) return null;
  const palette = sanitizePalette(paletteFor(entity));
  const data = entity?.data || {};
  const identity = {
    file,
    factionId: entity?.factionId || null,
    team: entity?.team ?? null,
    placeId: data.placeId || null,
    authoredGeologySkin: data.authoredGeologySkin === true,
    palette,
  };
  const revision = shortHash(identity);
  const stem = file.replace(/^places\/|\.glb$/g, '');
  const visualKey = `${keyPrefix}:${stem}:${revision}`;
  const targetRadius = finiteNumber(data.placeTargetRadius, finiteNumber(entity?.radius, 1));
  return {
    visualKey,
    appearanceRevision: revision,
    manifest: glbEntry(file, visualKey, {
      fit: data.authoredGeologySkin === true || data.poi === true ? 'place-radius-envelope' : 'place-authored-scale',
      targetRadius,
      placeScale: Number.isFinite(Number(data.placeScale)) ? Number(data.placeScale) : null,
      palette,
      scale: 1,
      transforms: {
        partScale: 'fit==place-radius-envelope ? targetRadius*2/authoredEnvelope : (placeScale || 1)',
        recenter: 'x/z center to entity origin; authored y origin preserved unless recipe overrides',
        yaw: 'rotation.y = -entity.rot',
      },
    }),
  };
}

function projectileVisual(entity) {
  const data = entity?.data || {};
  const recipe = resolveWeaponRecipe(data.weaponId, data);
  const colors = flightColorsForEntity(recipe, entity, {});
  const identity = {
    weaponId: data.weaponId || null,
    variant: recipe.variant,
    team: entity?.team ?? null,
    colors,
    flight: recipe.flight,
  };
  const revision = shortHash(identity);
  return {
    visualKey: `bolt:${recipe.variant}:${revision}`,
    appearanceRevision: revision,
    manifest: {
      kind: 'procedural-bolt',
      path: 'src/render/weapons/recipes.js',
      sha256: shortHash(recipe),
      stagedPath: null,
      fit: 'projectile-energy-card',
      variant: recipe.variant,
      boltVariant: recipe.flight.boltVariant,
      mode: recipe.flight.mode,
      dashLength: recipe.flight.dashLength,
      width: recipe.flight.width,
      intensity: recipe.flight.intensity,
      pixelFloor: recipe.flight.pixelFloor,
      ribbon: recipe.flight.ribbon === true,
      ribbonWidth: recipe.flight.ribbonWidth,
      ribbonLinger: recipe.flight.ribbonLinger,
      ribbonProfile: recipe.flight.ribbonProfile,
      colors,
      scale: 1,
      transforms: { orientation: '+X along velocity; tape rows carry sim rot and positions' },
    },
  };
}

function foundryPlateVisual(entity) {
  const data = entity?.data || {};
  const plate = data.foundryPlate || {};
  const identity = {
    roomToyId: data.roomToyId || null,
    halfWidth: plate.halfWidth || 48,
    halfDepth: plate.halfDepth || 16.9,
    halfHeight: plate.halfHeight || 2.08,
  };
  const revision = shortHash(identity);
  return {
    visualKey: `foundry-plate:${identity.roomToyId || 'bank'}:${revision}`,
    appearanceRevision: revision,
    manifest: {
      kind: 'procedural-foundry-plate',
      path: 'src/render/arenaSets/foundrySet.js',
      sha256: shortHash(identity),
      stagedPath: null,
      fit: 'authored-room-bank-assembly',
      shape: identity,
      scale: 1,
      transforms: { yaw: 'entity.rot; local assembly follows installBanks exactly' },
    },
  };
}


function proceduralAsteroidVisual(entity) {
  const baked = asteroidVisual(entity);
  const revision = shortHash(baked.identity);
  return {
    visualKey: `asteroid:${baked.identity.meshKey}:${revision}`,
    appearanceRevision: revision,
    manifest: {
      kind: 'procedural-mesh',
      path: 'src/render/visualFactory.js + src/render/opticCellPresentation.js',
      sha256: revision,
      stagedPath: null,
      fit: 'entity-radius-unit-mesh',
      mesh: baked.mesh,
      material: baked.material,
      detail: baked.detail,
      identity: baked.identity,
      scale: 1,
      transforms: { scale: 'entity.radius on unit captured mesh', yaw: 'rotation.y = -entity.rot' },
      notes: baked.notes,
    },
  };
}

function foundryFurnitureVisual(entity) {
  const shape = foundryFurnitureShape(entity);
  if (!shape) return null;
  const revision = shortHash(shape);
  return {
    visualKey: `foundry-furniture:${shape.kind}:${revision}`,
    appearanceRevision: revision,
    manifest: {
      kind: 'procedural-foundry-furniture',
      path: 'src/data/foundryFurniture.js + src/render/visualFactory.js',
      sha256: revision,
      stagedPath: null,
      fit: 'authored-room-furniture-assembly',
      shape,
      scale: 1,
      transforms: { scale: 'shape.scale / normalized body dimensions', yaw: 'rotation.y = -entity.rot' },
    },
  };
}


function pickupVisual(entity) {
  const data = entity?.data || {};
  const kind = data.kind === 'credits' ? 'credit_chip' : data.kind || 'pickup';
  if (!['credit_chip', 'swarm_drop'].includes(kind)) return null;
  const revision = shortHash({ kind, dropId: data.dropId || null });
  return {
    visualKey: `pickup:${kind}:${data.dropId || 'plain'}:${revision}`,
    appearanceRevision: revision,
    manifest: {
      kind: 'procedural-pickup',
      path: 'src/render/visualFactory.js',
      sha256: revision,
      stagedPath: null,
      fit: 'entity-radius-authored-primitive-assembly',
      pickupKind: kind,
      dropId: data.dropId || null,
      scale: 1,
      transforms: { scale: 'entity.radius on unit authored pickup assembly', yaw: 'rotation.y = -entity.rot' },
    },
  };
}

function beaconVisual(entity) {
  const data = entity?.data || {};
  const revision = shortHash({ storyPropKind: data.storyPropKind || null, dead: data.laneBeaconDead === true });
  return {
    visualKey: `beacon:route:${revision}`,
    appearanceRevision: revision,
    manifest: {
      kind: 'procedural-beacon',
      path: 'src/render/visualFactory.js buildBeacon',
      sha256: revision,
      stagedPath: null,
      fit: 'entity-radius-authored-primitive-assembly',
      dead: data.laneBeaconDead === true,
      scale: 1,
      transforms: { scale: 'entity.radius on unit beacon assembly', yaw: 'rotation.y = -entity.rot' },
    },
  };
}

function packagedPropVisual(entity) {
  const data = entity?.data || {};
  const file = typeof data.packagedPropFile === 'string' ? data.packagedPropFile.replace(/^[\\/]+/, '') : null;
  if (!file) return null;
  const radius = Number.isFinite(Number(data.packagedPropRadius)) ? Number(data.packagedPropRadius) : finiteNumber(entity?.radius, 1);
  const revision = shortHash({ file, radius, slot: data.packagedPropSlot || null, kind: data.kind || null });
  const stem = file.replace(/\.glb$/i, '').replace(/[^A-Za-z0-9_/-]+/g, '_');
  return {
    visualKey: `packaged:${stem}:${revision}`,
    appearanceRevision: revision,
    manifest: glbEntry(file, `packaged:${stem}:${revision}`, {
      fit: 'packaged-radius-envelope',
      targetRadius: radius,
      slot: data.packagedPropSlot || null,
      scale: 1,
      transforms: { partScale: 'packagedPropRadius*2/authoredEnvelope', yaw: 'rotation.y = -entity.rot' },
    }),
  };
}

export function resolveEntityVisual(entity) {
  if (!entity || entity.alive === false) return null;
  const data = entity.data || {};
  if (data.roomKind === 'plate' && data.foundryPlate) return foundryPlateVisual(entity);
  if (entity.type === 'ship') return shipVisual(entity);
  if (entity.type === 'projectile') return projectileVisual(entity);
  if (entity.type === 'asteroid') {
    const placeId = data.placeId || authoredRockPlaceId(data.substance, entity.radius);
    if (placeId) return placeVisual({ ...entity, data: { ...data, authoredGeologySkin: true, placeTargetRadius: entity.radius } }, `places/${placeId}.glb`, 'rock');
    return proceduralAsteroidVisual(entity);
  }
  if (entity.type === 'wreck') {
    const file = wreckPackagedFile(entity);
    return file ? placeVisual(entity, file, 'wreck') : null;
  }
  if (entity.type === 'payload') {
    const file = authoredPayloadFileForEntity(entity);
    return file ? placeVisual(entity, file, 'payload') : null;
  }
  if (entity.type === 'station' && ['gate', 'furnace', 'shutter'].includes(data.roomKind)) return foundryFurnitureVisual(entity);
  if ((entity.type === 'pickup' || entity.type === 'payload' || entity.type === 'container' || entity.type === 'beacon' || entity.type === 'station' || entity.type === 'place' || entity.type === 'prop') && data.packagedPropFile) return packagedPropVisual(entity);
  if (entity.type === 'pickup') return pickupVisual(entity);
  if (entity.type === 'beacon') return beaconVisual(entity);
  if (entity.type === 'station' || entity.type === 'place' || entity.type === 'prop') {
    const file = resolvePlaceFileForEntity(entity) || (data.placeId ? `places/${data.placeId}.glb` : null);
    return file ? placeVisual(entity, file, 'place') : null;
  }
  return null;
}

export function staticGlbVisual(file, keyPrefix = 'scenery') {
  const stem = file.replace(/^places\/|\.glb$/g, '');
  return {
    visualKey: `${keyPrefix}:${stem}`,
    appearanceRevision: 'authored-static-v1',
    manifest: glbEntry(file, `${keyPrefix}:${stem}`, {
      fit: 'static-fit-longest-axis',
      scale: 1,
      transforms: { partScale: 'fit / max(bounds.dimensionsM)' },
    }),
  };
}

export function releaseAssetIndex() {
  return {
    schemaVersion: releaseManifest.schemaVersion,
    releaseRoot: releaseManifest.releaseRoot,
    assetCount: (releaseManifest.assets || []).length,
  };
}
