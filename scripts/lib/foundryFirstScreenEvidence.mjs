import { MASSIVE_ANCHOR_MIN_MASS } from '../../src/combat/masslineTargetScoring.js';
import { FOUNDRY_START_PRESS_ID, planFoundryHall } from '../../src/data/foundryHall.js';
import { FOUNDRY_ARENA_ID } from '../../src/data/swarmArenaLayout.js';

const CLEAR_RECT = Object.freeze({ left: 48, right: 1232, top: 132, bottom: 440 });

export function foundryFirstScreenLandmarks() {
  const hall = planFoundryHall();
  const press = hall.presses.find(row => row.id === FOUNDRY_START_PRESS_ID);
  const hearth = hall.machines.find(row => row.kind === 'hearth');
  return {
    arenaId: FOUNDRY_ARENA_ID,
    anchorMass: MASSIVE_ANCHOR_MIN_MASS,
    gatehouse: { id: hall.gateDoor.id, ...hall.gateDoor.local },
    pressThroat: { id: press.id, ...press.local },
    hearthRim: [
      [-hearth.halfX, -hearth.halfZ], [hearth.halfX, -hearth.halfZ],
      [hearth.halfX, hearth.halfZ], [-hearth.halfX, hearth.halfZ],
    ].map(([dx, dz]) => ({ id: hearth.id, x: hearth.x + dx, y: hall.floorTopY, z: hearth.z + dz })),
  };
}

// Playwright serializes this function. Sample the actual mounted room and projections in one turn.
export function readFoundryFirstScreenProjection(landmarks, browser = window) {
  const game = browser.SF;
  const state = game?.state;
  const owner = game?.registry?.get('render');
  const set = owner?._foundrySet;
  const center = set?.center;
  const run = state?.run;
  const raster = state?.render?.readWorldRaster?.();
  const receipt = {
    observedAtMs: browser.performance.now(),
    simTime: state?.simTime ?? null,
    tick: state?.tick ?? null,
    arenaId: run?.arenaId ?? null,
    round: run?.wave ?? null,
    viewport: { width: browser.innerWidth, height: browser.innerHeight },
    worldRaster: raster ? { width: raster.width, height: raster.height, path: raster.path } : null,
  };
  if (run?.arenaId !== landmarks.arenaId || run?.wave !== 1 || state?.mode !== 'flight') {
    return { ...receipt, error: 'Expected Foundry Round 1 in flight' };
  }
  if (typeof owner?.worldToScreen !== 'function' || !set?.root?.parent || set.root.parent !== owner.scene
    || !Number.isFinite(center?.x) || !Number.isFinite(center?.z)) {
    return { ...receipt, error: 'Foundry render set or its projection is unavailable' };
  }
  const project = (id, { x, y = 0, z }) => {
    const world = { x, y, z };
    const result = owner.worldToScreen(world);
    const screen = Number.isFinite(result?.x) && Number.isFinite(result?.y)
      ? { x: result.x, y: result.y, onScreen: result.onScreen === true, behind: result.behind === true } : null;
    return { id, world, screen };
  };
  const projectLocal = ({ id, x, y, z }) => project(id, { x: center.x + x, y, z: center.z + z });
  const pilot = state.entities?.get?.(state.playerId);
  const points = {
    gatehouse: projectLocal(landmarks.gatehouse),
    pressThroat: projectLocal(landmarks.pressThroat),
    // The placements in the plan may be rejected at spawn. Count only live opening ammunition.
    throwables: (state.entityList ?? []).filter(entity => (entity?.type === 'asteroid' || entity?.type === 'wreck') && entity.alive
      && entity.pos && entity.data?.openingPocket === true && Number(entity.mass) > 0 && Number(entity.mass) < landmarks.anchorMass)
      .map(entity => project(entity.id, entity.pos)),
    hearthRim: landmarks.hearthRim.map(projectLocal),
  };
  const camera = owner.cam?.obj;
  const origin = owner._frameMembrane?.origin;
  return {
    ...receipt,
    hallCenter: { x: center.x, z: center.z },
    pilot: pilot?.pos ? project(pilot.id, pilot.pos) : null,
    camera: camera?.projectionMatrix && camera?.matrixWorldInverse ? {
      projection: Array.from(camera.projectionMatrix.elements),
      worldToCamera: Array.from(camera.matrixWorldInverse.elements),
      frameOrigin: { x: origin?.x ?? 0, z: origin?.z ?? 0 },
    } : null,
    points,
  };
}

// Serialized by Playwright. Read existing scene and linked program state only.
export function readFoundryLightingReceipt(browser = window) {
  const game = browser.SF;
  const state = game?.state;
  const owner = game?.registry?.get('render');
  const set = owner?._foundrySet;
  const finite = value => Number.isFinite(value) ? value : null;
  const receipt = {
    observedAtMs: browser.performance.now(),
    simTime: finite(state?.simTime),
    tick: finite(state?.tick),
    worldFrame: finite(state?.render?.worldSubmittedFrames),
    arenaId: state?.run?.arenaId ?? null,
    round: state?.run?.wave ?? null,
  };
  if (state?.mode !== 'flight' || !set?.root?.parent || set.root.parent !== owner.scene) {
    return { ...receipt, status: 'unavailable', reason: 'Mounted Foundry flight is unavailable' };
  }

  const deck = set.root.children.find(node => node.name === 'Foundry steel plating');
  const material = deck?.material;
  if (!material || Array.isArray(material)) {
    return { ...receipt, status: 'unavailable', reason: 'Foundry steel plating material is unavailable' };
  }

  const properties = owner.renderer?.properties;
  const linked = properties?.has?.(material) ? properties.get(material) : null;
  const uniforms = linked?.uniforms;
  const dials = uniforms?.foundryDials?.value;
  const texture = uniforms?.foundryLayers?.value?.image;
  const bake = set.lightBakeStats;
  return {
    ...receipt,
    status: 'observed',
    gateOpen: finite(set.gateOpen),
    bake: bake ? { width: finite(bake.width), height: finite(bake.height),
      bakeMs: finite(bake.bakeMs), cacheHit: bake.cacheHit === true,
      source: typeof bake.source === 'string' ? bake.source : null } : null,
    deck: {
      name: deck.name,
      materialType: material.type ?? null,
      programKey: String(material.customProgramCacheKey?.() ?? '').slice(0, 120) || null,
      linkedProgramId: finite(linked?.currentProgram?.id),
      storedLayerTexture: texture ? { width: finite(texture.width), height: finite(texture.height) } : null,
      dials: dials ? { house: finite(dials.x), fire: finite(dials.y), gate: finite(dials.z) } : null,
      housePulse: finite(uniforms?.foundryHousePulse?.value),
    },
  };
}

function insideClearRect(screen) {
  return screen?.onScreen === true && screen.behind !== true
    && screen.x >= CLEAR_RECT.left && screen.x <= CLEAR_RECT.right
    && screen.y >= CLEAR_RECT.top && screen.y <= CLEAR_RECT.bottom;
}

function rimEdgeIntersectsClearRect(a, b) {
  if (!a || !b || a.behind || b.behind) return false;
  let start = 0;
  let end = 1;
  for (const [axis, lo, hi] of [
    ['x', CLEAR_RECT.left, CLEAR_RECT.right], ['y', CLEAR_RECT.top, CLEAR_RECT.bottom],
  ]) {
    const delta = b[axis] - a[axis];
    if (delta === 0) {
      if (a[axis] < lo || a[axis] > hi) return false;
      continue;
    }
    const t0 = (lo - a[axis]) / delta;
    const t1 = (hi - a[axis]) / delta;
    start = Math.max(start, Math.min(t0, t1));
    end = Math.min(end, Math.max(t0, t1));
  }
  return start <= end;
}

export function evaluateFoundryFirstScreen(receipt) {
  const { points, viewport, worldRaster } = receipt;
  const throwablesInClear = points?.throwables.filter(point => insideClearRect(point.screen)).length ?? 0;
  const rim = points?.hearthRim ?? [];
  const checks = {
    gatehouse: insideClearRect(points?.gatehouse.screen),
    pressThroat: insideClearRect(points?.pressThroat.screen),
    throwables: throwablesInClear >= 3,
    hearthRim: rim.some((point, index) => rimEdgeIntersectsClearRect(point.screen, rim[(index + 1) % rim.length].screen)),
  };
  const is720p = ({ width, height } = {}) => width === 1280 && height === 720;
  const exact720p = is720p(viewport) && is720p(worldRaster ?? undefined);
  return {
    ...receipt, clearRect: CLEAR_RECT, exact720p, throwablesInClear, checks,
    pass: !receipt.error && exact720p && Object.values(checks).every(Boolean),
  };
}
