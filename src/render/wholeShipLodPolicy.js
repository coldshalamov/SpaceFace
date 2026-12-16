// Whole-ship separate-file LOD policy. Geometry lives in the family catalog; this module only
// decides whether a non-player ship may demote, and which resident file to admit first.
//
// Player ships stay LOD0. Distant traffic may spawn at LOD1/LOD2 so the opening cohort does not
// upload every authored triangle for a speck. Hysteresis stays in lod.js; spawn uses a one-shot
// projected-pixel pick without hysteresis.

import { createShipLodState, SHIP_LOD_THRESHOLDS } from './lod.js';

// Runtime demotion is on for ordinary whole-ship families (DRAW-COST-1). The first rollout was
// disabled in 9505170f18 after visible on-screen rebuilds: the selector demoted a presented body
// before its sibling was resident, so ships played "box then ship" on the glass. The controller
// now composes and compiles the sibling hidden and swaps in a single frame, so that failure mode
// cannot recur — the flag records that the safe-swap machinery is the only path a demotion takes.
export const WHOLE_SHIP_LOD_RUNTIME_DEMOTION = true;

// Keep the player, bosses, framed contacts and interactive mission ships at full detail.
export function shipMayStepDown(entity) {
  if (!entity || entity.type !== 'ship' || entity.isPlayer || entity.alive === false) return false;
  const d = entity.data || {}, ai = d.ai || {}, flags = entity.flags || {};
  return !(d.boss || d.encounterBoss || ai.isBoss || ai.encounterRole === 'boss' || flags.boss
    || d.interactive || d.missionCritical || flags.interactive || flags.missionCritical || flags.hero);
}

// A missing, stale or invalid projection must never choose a cheap initial body — the fail-safe
// first admission is always LOD0. A ship that spawns small or far admits the tier the live
// selector would put it on, so a speck never uploads full authored geometry nobody can read.
export function initialShipLodFromProjection(px, protectedBody = false) {
  if (protectedBody || !Number.isFinite(px) || px <= 0) return 'lod0';
  return selectSpawnLodLevel(px, SHIP_LOD_THRESHOLDS);
}

// A separate-file body must keep drawing the resident sibling until the new
// one is ready. Embedded tiers are already resident. Pick their first visible
// leaves from the actual view, then apply the same hysteresis to both paths.
export function resolvePresentedShipLod(data, px, nowS, protectedBody) {
  const selection = data.shipLodSelection ||= createShipLodState(
    data.inFileShipTiers && !data.wholeShipLodFamilyInstalled
      ? initialShipLodFromProjection(px, protectedBody)
      : data.wholeShipLodActiveLevel,
  );
  return selection.resolve(px, nowS, protectedBody);
}

// Publish-time recheck for the initial pick: if the ship grew past the promote boundary while
// admission ran, the cheap tier is stale — publishing it would resolve a promotion (and a wasted
// load) on the ship's first visible frames.
export function initialShipLodStillSafe(level, px, protectedBody = false) {
  if (level === 'lod0') return true;
  if (protectedBody || !Number.isFinite(px) || px <= 0) return false;
  return level === 'lod2' ? px <= SHIP_LOD_THRESHOLDS.LOD2_ABOVE : px <= SHIP_LOD_THRESHOLDS.LOD0_ABOVE;
}

export function normalizeRequestedLod(level) {
  if (level === 'lod1' || level === 'lod2' || level === 'lod0') return level;
  return 'lod0';
}

export function hasWholeShipLodFamily(selection) {
  const family = selection && selection.lodFamily;
  if (!family || !family.lod0) return false;
  // A usable family is the complete authored tier set. Demotion swaps whole bodies, so a
  // lod1-only family would strand a ship that dives past the lod2 band with nowhere valid
  // to go; refuse the family (and keep lod0) instead of half-installing it.
  return !!(family.lod1 && family.lod2);
}

function wholeshipRelative(file) {
  const token = String(file || '').replace(/\\/g, '/');
  const marker = '/wholeships/';
  const idx = token.lastIndexOf(marker);
  return idx >= 0 ? token.slice(idx + 1) : token;
}

/**
 * A sibling tier belongs to this body only when it is the authored variant of the lod0 file:
 * same directory, same stem, `_<level>` suffix (the naming build-wholeship-lod.mjs writes).
 * Tiers generated from one source body share pivots, livery anchors and hardpoints; a tier
 * named for another stem is a different body, and swapping to it mid-flight would change the
 * silhouette under a live hit volume. lod0 always matches itself.
 */
export function wholeShipTierMatchesFamily(family, level) {
  if (!family || !family.lod0) return false;
  const key = normalizeRequestedLod(level);
  if (key === 'lod0') return true;
  const sibling = family[key];
  if (!sibling) return false;
  const lod0 = wholeshipRelative(family.lod0);
  const stem = lod0.replace(/\.[^./]+$/, '');
  return wholeshipRelative(sibling) === `${stem}_${key}.glb` || wholeshipRelative(sibling) === `${stem}_${key}.gltf`;
}

/** Any non-player ship with a complete, matched LOD1/2 sibling set may demote. Wasp is no special case. */
export function canInstallWholeShipLodFamily(entity, selection) {
  if (!entity || entity.isPlayer === true) return false;
  if (!hasWholeShipLodFamily(selection)) return false;
  const family = selection.lodFamily;
  return wholeShipTierMatchesFamily(family, 'lod1') && wholeShipTierMatchesFamily(family, 'lod2');
}

export function lodFileFromFamily(family, level, fallback = null) {
  if (!family) return fallback;
  const key = normalizeRequestedLod(level);
  // Only a matched sibling may leave lod0. A missing or foreign-stem tier resolves to the
  // previous valid body (lod0), never to another hull's file.
  if (key !== 'lod0' && wholeShipTierMatchesFamily(family, key)) return family[key];
  return family.lod0 || fallback;
}

/**
 * Separate-file LOD family swap. An in-flight demotion must not commit after the ship has already
 * returned to a resident level (close pass after a distant lod2 request).
 */
export function resolveWholeShipLodTransition(activeLevel, requestedLevel, options = {}) {
  const requested = normalizeRequestedLod(requestedLevel);
  const active = normalizeRequestedLod(activeLevel);
  if (options.attached === false) {
    return { action: 'drop', level: active, pendingLevel: null };
  }
  if (requested === active) {
    return { action: 'keep', level: active, pendingLevel: null };
  }
  if (options.residentReady === true) {
    return { action: 'swap', level: requested, pendingLevel: null };
  }
  const pending = options.pendingLevel == null ? null : normalizeRequestedLod(options.pendingLevel);
  if (pending === requested) {
    return { action: 'wait', level: requested, pendingLevel: pending };
  }
  return { action: 'load', level: requested, pendingLevel: requested };
}

/**
 * The live controller's transition: identical to resolveWholeShipLodTransition except that a
 * 'load' becomes 'keep' unless the caller explicitly owns a prepared family transition.
 * Swapping between levels that are ALREADY resident stays allowed.
 */
export function resolveLiveWholeShipLodTransition(activeLevel, requestedLevel, options = {}) {
  const transition = resolveWholeShipLodTransition(activeLevel, requestedLevel, options);
  if (transition.action === 'load' && options.allowLoad !== true) {
    return { action: 'keep', level: normalizeRequestedLod(activeLevel), pendingLevel: null };
  }
  return transition;
}

export function shouldCommitWholeShipLodLoad(pendingLevel, requestedLevel, attached) {
  return attached === true
    && pendingLevel != null
    && normalizeRequestedLod(pendingLevel) === normalizeRequestedLod(requestedLevel);
}

/** One-shot spawn/resident pick. Near contacts stay LOD0 so close quality does not change.
 *  An unknown projection (behind the camera, unmeasured) fails safe to lod0: a body that can
 *  be hit must be identifiable on its first active frame, never a speck tier chosen blind. */
export function selectSpawnLodLevel(projectedPx, thresholds = SHIP_LOD_THRESHOLDS) {
  const px = Number(projectedPx);
  if (!Number.isFinite(px) || px <= 0) return 'lod0';
  if (px < Number(thresholds.LOD2_BELOW)) return 'lod2';
  if (px < Number(thresholds.LOD1_BELOW)) return 'lod1';
  return 'lod0';
}

/**
 * The level sector prewarm decodes for a live ship: the tier admission will actually build for
 * this projection. An unknown projection still decodes LOD0 — that is what the fail-safe initial
 * pick admits — so a stale sample never pays a file nobody will draw.
 */
export function selectPrewarmLodLevel(projectedPx, thresholds = SHIP_LOD_THRESHOLDS) {
  const px = Number(projectedPx);
  if (WHOLE_SHIP_LOD_RUNTIME_DEMOTION !== true || !Number.isFinite(px) || px <= 0) return 'lod0';
  return selectSpawnLodLevel(px, thresholds);
}

export function wholeShipFamilyDefIds(familyByDefId = {}) {
  return Object.keys(familyByDefId).filter((defId) => hasWholeShipLodFamily({
    lodFamily: familyByDefId[defId],
  }));
}

// ---------------------------------------------------------------------------------------------
// Package-carried ship tiers
//
// A hull render package can carry all three authored detail tiers in one file (LOD0/LOD1/LOD2
// leaves next to each other). The runtime may only flip those leaves when the package actually
// carries a complete, self-consistent tier contract: every tier has visible geometry, a finite
// range, material grouping, its driven parts, the socket transforms survive, and the conservative
// motion bounds cover every tier. This derivation reads only the compiled package metadata so the
// compiler, the package build and the shipping loader all arrive at the same answer, including for
// packages cooked before the explicit contract was written into runtime metadata.
// ---------------------------------------------------------------------------------------------
export const SHIP_TIER_LEVELS = Object.freeze(['lod0', 'lod1', 'lod2']);
export const SHIP_TIER_CONTRACT_SCHEMA = 'spaceface.shipTierContract.v1';
const SHIP_TIER_NODE_RE = /^LOD([012])_/i;

export function shipTierLevelForNodeName(nodeName) {
  const match = SHIP_TIER_NODE_RE.exec(String(nodeName || ''));
  return match ? `lod${match[1]}` : null;
}

function finiteVector3(value) {
  return Array.isArray(value) && value.length === 3 && value.every(Number.isFinite);
}

function validBounds(value) {
  return !!value && finiteVector3(value.min) && finiteVector3(value.max);
}

function finiteMatrix(value) {
  return Array.isArray(value) && value.length === 16 && value.every(Number.isFinite);
}

function expandBounds(min, max, bounds) {
  if (!validBounds(bounds)) return false;
  for (let axis = 0; axis < 3; axis++) {
    if (bounds.min[axis] < min[axis]) min[axis] = bounds.min[axis];
    if (bounds.max[axis] > max[axis]) max[axis] = bounds.max[axis];
  }
  return true;
}

function boundsRecord(min, max) {
  return { min: min.slice(), max: max.slice() };
}

function compareText(left, right) {
  return left < right ? -1 : left > right ? 1 : 0;
}

export function deriveShipTierContract(metadata) {
  const source = metadata && typeof metadata === 'object' ? metadata : {};
  const nodes = Array.isArray(source.nodes) ? source.nodes : [];
  const geometry = Array.isArray(source.geometry) ? source.geometry : [];
  const anchors = Array.isArray(source.anchors) ? source.anchors : [];
  const dynamicGroups = Array.isArray(source.dynamicGroups) ? source.dynamicGroups : [];
  const materialNames = new Map();
  for (const material of Array.isArray(source.materials) ? source.materials : []) {
    if (material && typeof material.hash === 'string') {
      materialNames.set(material.hash, typeof material.name === 'string' ? material.name : '');
    }
  }
  const geometryByNode = new Map();
  for (const record of geometry) {
    if (!record || typeof record.nodeId !== 'string') continue;
    let list = geometryByNode.get(record.nodeId);
    if (!list) geometryByNode.set(record.nodeId, (list = []));
    list.push(record);
  }
  const dynamicByNode = new Map();
  for (const group of dynamicGroups) {
    if (group && typeof group.nodeId === 'string') {
      dynamicByNode.set(group.nodeId, typeof group.kind === 'string' ? group.kind : 'dynamic');
    }
  }

  const tiers = new Map(SHIP_TIER_LEVELS.map((level) => [level, {
    nodeIds: [],
    range: null,
    min: [Infinity, Infinity, Infinity],
    max: [-Infinity, -Infinity, -Infinity],
    materials: new Map(),
    drivenParts: [],
    explicitPrimitiveCount: 0,
    primitiveCount: 0,
    vertexCount: 0,
    indexCount: 0,
    triangleCount: 0,
  }]));
  const motionMin = [Infinity, Infinity, Infinity];
  const motionMax = [-Infinity, -Infinity, -Infinity];

  for (const node of nodes) {
    if (!node || typeof node.id !== 'string') continue;
    const nodeName = String(node.nodeName || '');
    const level = shipTierLevelForNodeName(nodeName);
    const levels = level ? [level] : SHIP_TIER_LEVELS;
    const allGeometry = geometryByNode.get(node.id) || [];
    // Conservative envelope: every geometry record in the package, including non-renderers.
    for (const record of allGeometry) {
      if (record && record.bounds) expandBounds(motionMin, motionMax, record.bounds);
    }
    const renderGeometry = allGeometry.filter((record) => (
      record && record.materialPipelineKey !== 'non-render' && node.materialPipelineKey !== 'non-render'
    ));
    const isDriven = dynamicByNode.has(node.id) || node.role === 'dynamic'
      || /(?:^|_)HOOK_/i.test(nodeName);
    const drivenKind = dynamicByNode.get(node.id)
      || (node.role === 'dynamic' ? 'dynamic' : 'driven');
    for (const tierName of levels) {
      const tier = tiers.get(tierName);
      if (renderGeometry.length > 0) tier.nodeIds.push(node.id);
      for (const record of renderGeometry) {
        tier.primitiveCount++;
        if (level) tier.explicitPrimitiveCount++;
        const vertices = Number(record.vertexCount) || 0;
        const indices = Number(record.indexCount) || 0;
        tier.vertexCount += vertices;
        tier.indexCount += indices;
        tier.triangleCount += Math.floor((record.indexed ? indices : vertices) / 3);
        expandBounds(tier.min, tier.max, record.bounds);
        const hash = typeof record.materialHash === 'string' ? record.materialHash : null;
        const pipelineKey = String(record.materialPipelineKey || 'unknown');
        const materialKey = hash ? `material:${hash}` : `pipeline:${pipelineKey}`;
        let group = tier.materials.get(materialKey);
        if (!group) {
          group = {
            hash,
            name: hash ? (materialNames.get(hash) || null) : null,
            pipelineKey,
            primitives: 0,
            vertexCount: 0,
            indexCount: 0,
            triangleCount: 0,
          };
          tier.materials.set(materialKey, group);
        }
        group.primitives++;
        group.vertexCount += vertices;
        group.indexCount += indices;
        group.triangleCount += Math.floor((record.indexed ? indices : vertices) / 3);
      }
      if (isDriven) {
        tier.drivenParts.push({ nodeId: node.id, nodeName, kind: drivenKind });
      }
    }
  }

  const sockets = [];
  for (const anchor of anchors) {
    if (!anchor || typeof anchor !== 'object') continue;
    const nodeName = String(anchor.nodeName || '');
    if (anchor.kind !== 'socket' && !/^SOCKET_/i.test(nodeName)) continue;
    const localTransform = Array.isArray(anchor.localTransform) ? [...anchor.localTransform] : [];
    const worldTransform = Array.isArray(anchor.worldTransform) ? [...anchor.worldTransform] : [];
    sockets.push({
      id: typeof anchor.id === 'string' ? anchor.id : '',
      nodeName,
      localTransform,
      worldTransform,
    });
    if (finiteMatrix(worldTransform)) {
      for (let axis = 0; axis < 3; axis++) {
        const value = worldTransform[12 + axis];
        if (value < motionMin[axis]) motionMin[axis] = value;
        if (value > motionMax[axis]) motionMax[axis] = value;
      }
    }
  }
  sockets.sort((left, right) => compareText(left.nodeName, right.nodeName) || compareText(left.id, right.id));

  const tierRecords = {};
  let complete = true;
  for (const level of SHIP_TIER_LEVELS) {
    const tier = tiers.get(level);
    const range = validBounds({ min: tier.min, max: tier.max })
      ? boundsRecord(tier.min, tier.max)
      : null;
    const materials = [...tier.materials.values()]
      .map((group) => ({ ...group }))
      .sort((left, right) => compareText(left.hash || '', right.hash || '')
        || compareText(left.pipelineKey, right.pipelineKey));
    const drivenParts = [...tier.drivenParts]
      .sort((left, right) => compareText(left.nodeName, right.nodeName) || compareText(left.nodeId, right.nodeId));
    tierRecords[level] = {
      level,
      range,
      materials,
      drivenParts,
      nodeIds: [...new Set(tier.nodeIds)].sort(compareText),
      primitiveCount: tier.primitiveCount,
      vertexCount: tier.vertexCount,
      indexCount: tier.indexCount,
      triangleCount: tier.triangleCount,
    };
    if (!range || tier.primitiveCount === 0 || tier.explicitPrimitiveCount === 0 || materials.length === 0) {
      complete = false;
    }
  }
  const motionBounds = validBounds({ min: motionMin, max: motionMax })
    ? boundsRecord(motionMin, motionMax)
    : null;
  const socketsValid = sockets.every((socket) => (
    finiteMatrix(socket.localTransform) && finiteMatrix(socket.worldTransform)
  ));
  if (!socketsValid || !motionBounds) complete = false;
  if (complete) {
    for (const level of SHIP_TIER_LEVELS) {
      const range = tierRecords[level].range;
      for (let axis = 0; axis < 3; axis++) {
        if (range.min[axis] < motionBounds.min[axis] || range.max[axis] > motionBounds.max[axis]) {
          complete = false;
        }
      }
    }
  }
  return Object.freeze({
    schema: SHIP_TIER_CONTRACT_SCHEMA,
    complete,
    levels: [...SHIP_TIER_LEVELS],
    tiers: Object.freeze(tierRecords),
    sockets: Object.freeze(sockets),
    motionBounds: motionBounds && Object.freeze(motionBounds),
  });
}

/** True only for a complete, schema-matched tier contract produced by deriveShipTierContract. */
export function hasCompleteShipTierContract(contract) {
  if (!contract || typeof contract !== 'object') return false;
  if (contract.schema !== SHIP_TIER_CONTRACT_SCHEMA || contract.complete !== true) return false;
  if (!validBounds(contract.motionBounds)) return false;
  if (!Array.isArray(contract.sockets)) return false;
  for (const level of SHIP_TIER_LEVELS) {
    const tier = contract.tiers && contract.tiers[level];
    if (!tier || !validBounds(tier.range) || !(tier.primitiveCount > 0)
        || !Array.isArray(tier.materials) || tier.materials.length === 0
        || !Array.isArray(tier.drivenParts) || !Array.isArray(tier.nodeIds)) return false;
  }
  return true;
}
