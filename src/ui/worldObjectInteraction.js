import { isSwarmGlass } from './swarmGlass.js';
import { fightGlassOn } from './fightGlass.js';
import { isAdventureFlight } from './attentionGlass.js';
import { throwActionCue } from './throwCue.js';
import { verbChip } from './controlPrompts.js';
import { getPromptDevice } from './bindings.js';
import { resolvePlottedSeamWorkpoint, resolveWaypointPresentationEntity } from './navigationWaypoint.js';
import { isLocalGate } from '../presentation/gateIdentity.js';
import { calloutVoiceLive } from './calloutVoice.js';
import { collectPresentedBodyLeaves, createWorldObjectPicker, isSelectableWorldObject, matchesPresentedOwner } from '../render/worldObjectPicking.js';
import { readAsteroidDraw } from '../render/instanceLayer/instanceLayer.js';
import { entityVisualCullRadius, visualCameraRadius } from '../render/visualCullRadius.js';
import { createWorldObjectHoverPresentation, readPresentedWorldPosition } from '../render/objectHoverFeedback.js';
import { frameViewOf, presentedCamera, presentedRaycast } from '../render/frameView.js';
import { lightAtPointer } from '../core/battle/lightGrab.js';
import { resolveWorldPresentationEntity } from '../world/presentationSources.js';
import { isMasslineObstructed } from '../world/asteroidField.js';
import { indexedTypeScan } from '../world/livingWorldViews.js';
import { occupantGenerationOf } from '../core/entity.js';
import { isBeamTargetEligible, beamRangeFor } from '../systems/miningBeamTargetingRead.js';
import { initialMouseToolLane, isHeldPointerTarget } from './pointerToolLane.js';
import { interactionClassLine, interactionDisplayName, presentationStatusWord } from '../data/entityInteractionProfiles.js';
import { isHostileToPlayer } from '../systems/scannerReadModel.js';
import { loadCrucibleMeta } from '../systems/survivalRecords.js';
import { DENIAL, intentDenial } from '../combat/contactClassifier.js';
import { isConfirmOpen } from './confirm.js';
import { targetDisplayName } from './targetPanel.js';
import { createHoverTag, placeHoverTag, paintHoverTagVitals } from './orrery/hoverTag.js';
import { setText } from './kit/bind.js';
import { collectLiveHudPanelRects, placeBracketWords } from './masslineHud.js';
import { laneInputWrite, laneSetComponentSelection, reconcileLaneComponentSelection } from '../core/simLaneCommands.js';
import { formatDistance } from './units.js';
import { lineRelationWord, lineBodyMassT } from '../core/flight/lineRelation.js';
import { isSwarmControls } from '../data/swarmControls.js';
import { openingHushesLatchVerb } from './openingLatchVerbRule.js';
import { verbBindingLabel } from '../onboarding/verbSpeech.js';
import { LINE_EDGE_PX, buildAcquisitionSnapshot, lessonRockForPress, playerTetherSpoolOut } from '../systems/tetherAcquisition.js';
import { createMasslineRankScratch } from '../combat/masslineTargetScoring.js';
import {
  STANDARD_LINE, OUT_OF_REACH, bracketPaintText, latchTargetWithinReach, lineAcquisition, publishedLineAcquisition, resolveMasslineBracketRead,
} from './line/model.js';
import { displayedPlayerLine } from '../core/inputCapture.js';

// Use the renderer's frame-local matrices throughout. In particular, an
// instanced rock's proxy may still be parked at an old world position.
// Limit the detailed ray and projected edge tests to the cursor neighbourhood.
function createPointerPicker(state, viewport) {
  const nearby = new Map();
  const poses = new WeakMap();
  const reach = [0];
  const tracks = new WeakMap();
  let crossingUntil = 0;
  // Match a fast crossing against its recent positions on the glass. This
  // includes camera motion. An actual surface hit always wins.
  function crossingDistance(root, entity, x, y, sx, sy, now) {
    let track = tracks.get(root);
    const life = occupantGenerationOf(entity);
    if (!track || track.id !== entity.id || track.life !== life || now - track.time > 190) {
      tracks.set(root, { id: entity.id, life, x: sx, y: sy, time: now, px: sx, py: sy, start: now });
      return Infinity;
    }
    if (now - track.time >= 75) {
      track.px = track.x; track.py = track.y; track.start = track.time;
      track.x = sx; track.y = sy; track.time = now;
    }
    const dx = sx - track.px, dy = sy - track.py;
    const span = dx * dx + dy * dy;
    if (span < 9 || span > 200 ** 2 || now - track.start > 190) return Infinity;
    const t = Math.max(0, Math.min(1, ((x - track.px) * dx + (y - track.py) * dy) / span));
    return Math.hypot(x - track.px - t * dx, y - track.py - t * dy) + (1 - t) * 12;
  }
  const ray = createWorldObjectPicker({
    state,
    surfaceOnly: true,
    getViewport: () => viewport,
    getMeshes: () => nearby,
    // Pick against the picture on the glass, not a camera prepared for a newer frame.
    getCamera: () => presentedCamera(state) || state.render?.camera,
  });
  const projectedLeaves = new WeakMap();
  const corners = Array.from({ length: 8 }, () => ({ x: 0, y: 0 }));
  let view, draw, clip, point;

  function edgeDistance(leaf, matrix, x, y) {
    const geo = leaf.geometry;
    if (!geo.boundingBox) geo.computeBoundingBox();
    const box = geo.boundingBox;
    if (!box || box.isEmpty()) return Infinity;
    const { width, height } = viewport;
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    let best = Infinity;
    clip.multiplyMatrices(view, matrix);
    // The silhouette of a projected box is bounded by its twelve edges.
    // A point outside it is closest to one of these segments, never its centre.
    for (let i = 0; i < 8; i++) {
      point.set((i & 1 ? box.max : box.min).x, (i & 2 ? box.max : box.min).y,
        (i & 4 ? box.max : box.min).z).applyMatrix4(clip);
      if (point.z < -1 || point.z > 1) return Infinity;
      const a = corners[i];
      a.x = (1 + point.x) * width / 2;
      a.y = (1 - point.y) * height / 2;
      minX = Math.min(a.x, minX); maxX = Math.max(a.x, maxX);
      minY = Math.min(a.y, minY); maxY = Math.max(a.y, maxY);
    }
    // Most leaves are nowhere near the mouse even with the root under it.
    if (maxX < 0 || minX > width || maxY < 0 || minY > height
        || x < minX - LINE_EDGE_PX || x > maxX + LINE_EDGE_PX
        || y < minY - LINE_EDGE_PX || y > maxY + LINE_EDGE_PX) return Infinity;
    for (let i = 1; i < 8; i++) {
      const a = corners[i];
      for (let bit = 1; bit <= 4; bit *= 2) {
        if (!(i & bit)) continue;
        const b = corners[i ^ bit];
        const dx = b.x - a.x, dy = b.y - a.y;
        const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1)));
        best = Math.min(best, (x - a.x - t * dx) ** 2 + (y - a.y - t * dy) ** 2);
      }
    }
    return best;
  }

  // Even with the camera parked a ship can fly into a stationary ray. Check
  // just the activity owner's moving bodies against the previous projection.
  // No leaf tests or static mesh walk until the cursor moves relative to one.
  function movedHull(matrix, previous, radius, pxPerUnit, slop) {
    const a = matrix.elements, b = previous.elements;
    const dx = a[12] - b[12], dy = a[13] - b[13], dz = a[14] - b[14];
    if ((dx * dx + dy * dy + dz * dz) * pxPerUnit * pxPerUnit >= slop * slop) return true;
    // A bow can cross the ray while the ship turns about a fixed centre. Compare
    // the axes from the last actual pick, so many small turns accumulate too.
    const turn = Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]),
      Math.abs(a[4] - b[4]), Math.abs(a[5] - b[5]), Math.abs(a[6] - b[6]),
      Math.abs(a[8] - b[8]), Math.abs(a[9] - b[9]), Math.abs(a[10] - b[10]));
    return turn > 0 && turn * radius * pxPerUnit >= slop * previous.getMaxScaleOnAxis();
  }

  function crossed(x, y, pxPerUnit, slop) {
    const { meshes, activityFrame } = state.render;
    if (!view || !meshes || x < 0 || y < 0 || x >= viewport.width || y >= viewport.height) return false;
    const moving = activityFrame?.exactDynamicEntities || indexedTypeScan(state, 'shipLike');
    for (const e of moving) {
      const id = e?.id;
      if (id == null || id === state.playerId) continue;
      const root = meshes.get(id);
      if (!root?.visible || (state.render.scene && !root.parent)) continue;
      const body = root.userData?.asteroidInstanceBody;
      const member = body ? readAsteroidDraw(body, draw) : undefined;
      if (member === null || (member && (member.entityId !== id || member.ownerRoot !== root))) continue;
      const matrix = member ? draw : root.matrixWorld;
      const prev = nearby.get(id) === root && poses.get(root);
      if (prev && !movedHull(matrix, prev, e.radius || 0, pxPerUnit, slop)) continue;
      point.setFromMatrixPosition(matrix);
      point.applyMatrix4(view);
      const reach = root.userData?.visualBounds || root.userData?.drawnCullRadius
        ? visualCameraRadius(root, e.radius || 0, e) : e.radius || 0;
      const radius = LINE_EDGE_PX + reach * pxPerUnit;
      // Only a crossing can invalidate the ray. Leave the live selection
      // flags alone for everything else, especially offscreen movers.
      if (Math.abs((1 + point.x) * viewport.width / 2 - x) <= radius
        && Math.abs((1 - point.y) * viewport.height / 2 - y) <= radius
        && isSelectableWorldObject(e)) return true;
    }
    return false;
  }

  const surface = { x: 0, y: 0, z: 0, id: null };
  function pick(x, y) {
    surface.id = null;
    crossingUntil = 0;
    const { camera: liveCamera, meshes, scene } = state.render;
    const camera = presentedCamera(state) || liveCamera;
    const { width, height } = viewport;
    if (!camera || !meshes || x < 0 || y < 0 || x >= width || y >= height) return null;
    view ||= camera.projectionMatrix.clone();
    draw ||= camera.matrixWorld.clone();
    clip ||= camera.projectionMatrix.clone();
    point ||= camera.position.clone();
    view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    const focal = Math.max(width * camera.projectionMatrix.elements[0], height * camera.projectionMatrix.elements[5]) / 2;
    const ortho = camera.isOrthographicCamera;
    const inv = camera.matrixWorldInverse.elements;
    nearby.clear();
    const now = performance.now();
    const team = state.entities?.get(state.playerId)?.team;
    let crossing = null, expiry = 0, miss = LINE_EDGE_PX;
    for (const [id, root] of meshes) {
      if (!root?.visible || id === state.playerId || (scene && !root.parent)) continue;
      const body = root.userData?.asteroidInstanceBody;
      const member = body ? readAsteroidDraw(body, draw) : undefined;
      if (member === null || (member && (member.entityId !== id || member.ownerRoot !== root))) continue;
      const entity = resolveWorldPresentationEntity(state, id);
      if (!isSelectableWorldObject(entity)) continue;
      if (!matchesPresentedOwner(root, entity)
        || (member?.generation != null && member.generation !== entity.occupantGeneration)) continue;
      const matrix = member ? draw : root.matrixWorld;
      // The same view-projection as the leaf tests below gives screen
      // position in one transform. Depth still belongs to the view matrix.
      const world = matrix.elements;
      const depth = -(inv[2] * world[12] + inv[6] * world[13] + inv[10] * world[14] + inv[14]);
      point.setFromMatrixPosition(matrix).applyMatrix4(view);
      const sx = (1 + point.x) * width / 2, sy = (1 - point.y) * height / 2;
      // Invert the projected span once. If the centre and the collision
      // disc already admit the ray, the larger fitted envelope will too.
      const edge = Math.max(Math.abs(sx - x), Math.abs(sy - y)) - LINE_EDGE_PX;
      const least = edge <= 0 ? 0 : ortho ? Math.min(depth, edge / focal)
        : depth * edge / (edge + focal * (1 + Math.max(Math.abs(point.x), Math.abs(point.y))));
      const r = entity.radius;
      let near = r > 0 && depth + r >= camera.near && depth - r <= camera.far && r >= least;
      if (!near) {
        // The flight-plane footprint misses masts and raised tools in
        // chase. Take both dimensions from the same moving fit.
        const footprint = entityVisualCullRadius(entity, root, reach);
        const fitted = reach[0] || (root.userData?.drawnCullRadius && visualCameraRadius(root, footprint, entity));
        const radius = Math.max(footprint, fitted || 0,
          (body || root).geometry?.boundingSphere?.radius * matrix.getMaxScaleOnAxis() || 0);
        if (depth + radius < camera.near || depth - radius > camera.far) continue;
        near = !(radius > 0 && radius < least);
      }
      if ((entity.type === 'ship' || entity.type === 'drone') && Math.abs(point.x) <= 1 && Math.abs(point.y) <= 1
          && isHostileToPlayer(entity, team, state)) {
        const d = crossingDistance(root, entity, x, y, sx, sy, now);
        if (d < miss) { crossing = entity; expiry = tracks.get(root).start + 190; miss = d; }
      }
      if (!near) continue;
      nearby.set(id, root);
      let leaves = projectedLeaves.get(root);
      if (!leaves) projectedLeaves.set(root, leaves = []);
      collectPresentedBodyLeaves(root, leaves);
      const pose = poses.get(root);
      if (pose) pose.copy(matrix);
      else poses.set(root, matrix.clone());
    }
    // The renderer's leaf picker resolves the nearest visible surface in depth order.
    const hit = ray.pick(x, y, projectedLeaves);
    if (hit) {
      if (hit.point && hit.entity.id !== state.playerId) {
        const origin = frameViewOf(state)?.origin;
        surface.id = hit.entity.id;
        surface.x = hit.point.x + (origin?.x || 0);
        surface.y = hit.point.y;
        surface.z = hit.point.z + (origin?.z || 0);
      }
      return hit.entity;
    }
    let best = null, distance = LINE_EDGE_PX ** 2;
    for (const [id, root] of nearby) {
      let parent = root.parent;
      while (parent?.visible && parent !== scene) parent = parent.parent;
      if (scene && parent !== scene) continue;
      for (const leaf of projectedLeaves.get(root)) {
        const member = readAsteroidDraw(leaf, draw);
        if (member === null || (member && (member.entityId !== id || member.ownerRoot !== root))) continue;
        const d = edgeDistance(leaf, member ? draw : leaf.matrixWorld, x, y);
        if (d < distance || (d === distance && (best == null || id < best))) {
          distance = d;
          best = id;
        }
      }
    }
    const closest = best == null ? null : resolveWorldPresentationEntity(state, best);
    if (crossing && (!closest || (distance > 12 ** 2 && !isHostileToPlayer(closest, team, state)))) {
      crossingUntil = expiry;
      return crossing;
    }
    return closest;
  }
  return { pick, surface, crossed, expired: () => crossingUntil > 0 && performance.now() >= crossingUntil };
}

// The world tag now says `<key> · Rope` while the acquisition bracket may say `<key> · ANCHOR` on the
// same body. Both name one press of the Line, so they are the same chip for the one-voice rule; the
// tag must not print a second copy of the instruction the bracket already gives.
// LATCH stays in the set so a tag still wearing the old word dedupes against a bracket that moved on.
const LINE_PRESS_VERBS = new Set(['ROPE', 'LATCH', 'ANCHOR', 'TOW', 'TUG']);
function sameLinePressChip(a, b) {
  const read = (text) => {
    if (typeof text !== 'string') return null;
    const at = text.indexOf(' · ');
    if (at <= 0) return null;
    return LINE_PRESS_VERBS.has(text.slice(at + 3).trim().toUpperCase()) ? text.slice(0, at).trim() : null;
  };
  const left = read(a), right = read(b);
  return !!(left && right && left === right);
}

function beamVerbWord(entity) {
  if (entity && entity.data && entity.data.worldSiteTargetable === true) return 'work site';
  const t = entity && entity.type;
  if (t === 'asteroid') return 'mine';
  if (t === 'wreck' || t === 'derelict') return 'salvage';
  if (t === 'payload') return 'split';
  if (t === 'ship' || t === 'drone') return 'weld';
  return 'beam';
}

function workToolHint(state, label, directAction, touchText) {
  const device = state.input?.promptDevice || getPromptDevice();
  if (device === 'touch') return touchText;
  // The wheel route is phrased here ("Hold Q → Site Beam"), so ask for a direct seat only.
  const options = { keyboardFallback: false, wheelRoute: false };
  const direct = verbBindingLabel(state, directAction, device, options);
  if (direct) return `${direct} · ${label}`;
  const wheel = verbBindingLabel(state, 'contextWheel', device, options);
  return wheel ? `Hold ${wheel} → ${label}` : label;
}

// A receipt only speaks for the life it names, while it is still current.
export function ropeVerdictWord(state, entity, player) {
  const receipt = state && lineAcquisition(state);
  const sel = receipt && receipt.selected;
  if (!entity || !sel || sel.targetId !== entity.id) return '';
  const life = occupantGenerationOf(entity);
  if (sel.occupantGeneration != null && life != null && sel.occupantGeneration !== life) return '';
  if (Number.isFinite(receipt.validUntil) && Number.isFinite(state.simTime) && state.simTime > receipt.validUntil) return '';
  if (sel.status !== 'ready') return '';
  return lineRelationWord(entity, lineBodyMassT(player)) || 'ROPE';
}

export function classWord(entity) {
  const line = interactionClassLine(entity);
  if (line) return line;
  const t = entity && entity.type;
  if (t === 'station') return entity.data && entity.data.isGate ? 'Jump Gate' : 'Station';
  if (t === 'asteroid') return 'Asteroid';
  if (t === 'ship') return 'Ship';
  if (t === 'drone') return 'Drone';
  if (typeof t === 'string' && t) {
    return t.replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  }
  return 'Contact';
}

function presentableSubject(state, id) {
  if (id == null) return null;
  const entity = resolveWorldPresentationEntity(state, id);
  if (!entity || entity.alive === false) return null;
  return entity;
}

export function applyWorldObjectSelection(state, entity, source) {
  if (!state || !entity || entity.id == null) return false;
  if (!state.player) state.player = {};
  const prevId = state.player.targetId;
  if (prevId !== entity.id) laneSetComponentSelection(state, null, null);
  laneInputWrite(state, 'player.targetId', entity.id);
  laneInputWrite(state, 'ui.objectSelection', {
    targetId: entity.id,
    source: source || 'pointer',
    stableKey: entity.stableKey != null ? entity.stableKey : entity.id,
    // The pick binds the occupant, not the number: when the id recycles, a recorded token that
    // no longer matches the resolved subject tells the sweep the picked body is gone.
    occupantGeneration: occupantGenerationOf(entity),
  });
  if (state.input) laneInputWrite(state, 'input.targetAssistDisabled', false);
  return true;
}

export function clearWorldObjectSelection(state) {
  if (!state || !state.player) return;
  laneInputWrite(state, 'player.targetId', null);
  laneSetComponentSelection(state, null, null);
  laneInputWrite(state, 'ui.objectSelection', null);
  laneInputWrite(state, 'input.targetAssistDisabled', true);
}

export function createWorldObjectInteraction(ctx, screenManager) {
  const state = ctx.state;
  const bus = ctx.bus || null;
  let canvas = null;
  const hudRoot = (typeof document !== 'undefined') ? document.getElementById('hud') : null;
  const hoverProjection = { x: 0, y: 0, onScreen: false };
  const hoverWorld = { x: 0, y: 0, z: 0 };
  const listeners = [];
  const unsubs = [];
  let destroyed = false;

  // Canvas bounds are measured once per layout change, not once per pick: a live
  // getBoundingClientRect forces layout after the previous frame's DOM writes. The record is
  // refreshed when the observer or a resize/scroll marks it dirty; hosts where no observer can
  // attach re-measure on every pick so the cached bounds can never go stale.
  const viewport = { width: 1, height: 1, left: 0, top: 0 };
  let viewportDirty = true;
  let viewportObserved = false;
  let viewportObserver = null;

  const picker = createPointerPicker(state, viewport);
  const lineHost = {
    _rankScratch: createMasslineRankScratch(),
    helpers: {
      isMasslineObstructed(request) {
        if (ctx.helpers?.isMasslineObstructed) return ctx.helpers.isMasslineObstructed(request);
        // A named pick only needs hull blockers. Skip gathering every dormant
        // rock for a ranking report the pointer path never reads.
        request.obstacles = indexedTypeScan(state, 'stations');
        return isMasslineObstructed(request);
      },
    },
  };
  const playerWorld = { x: 0, y: 0, z: 0 };
  const rowNdc = { x: 0, y: 0 }, rowPoint = { x: 0, z: 0 }, pointerRows = [];
  let sampled = null;

  const hoverPresentation = createWorldObjectHoverPresentation(state);

  let hoverId = null;
  let hoverEntity = null;
  let hoverGeneration = null;
  let hoverKey = null;
  let hoverRoot = null;
  let hoverTintPublished = null;
  let insideCanvas = false;
  let lastPoint = null;
  // The massline preview elements live under the persistent #sf-ml2 mount. Keep each found
  // element while it stays connected — the document queries ran on every hovered-entity frame.
  let ml2ThrowCueEl = null;
  let ml2LatchCueEl = null;
  function ml2ThrowCueElement() {
    if (typeof document === 'undefined') return null;
    if (ml2ThrowCueEl && ml2ThrowCueEl.isConnected
        && ml2ThrowCueEl.getAttribute?.('data-throw-cue') === '1') return ml2ThrowCueEl;
    ml2ThrowCueEl = document.querySelector?.('#sf-ml2 .ml2-preview[data-throw-cue="1"]') || null;
    return ml2ThrowCueEl;
  }
  function ml2LatchCueElement() {
    if (typeof document === 'undefined') return null;
    if (ml2LatchCueEl && ml2LatchCueEl.isConnected
        && ml2LatchCueEl.hasAttribute?.('data-target-id')) return ml2LatchCueEl;
    ml2LatchCueEl = document.querySelector?.('#sf-ml2 .ml2-preview[data-target-id]') || null;
    return ml2LatchCueEl;
  }

  let tag = null;
  const hoverBounds = { x: 0, y: 0, w: 0, h: 0 };
  if (hudRoot && typeof document !== 'undefined') {
    tag = createHoverTag(document);
    if (tag) hudRoot.appendChild(tag.el);
  }

  function listen(target, type, fn, options) {
    if (!target || typeof target.addEventListener !== 'function') return;
    target.addEventListener(type, fn, options);
    listeners.push({ target, type, fn, options });
  }

  function screenOpen() {
    if (!screenManager) return false;
    if (typeof screenManager.isOpen === 'function' && screenManager.isOpen()) return true;
    if (typeof screenManager.isLiveOverlay === 'function' && screenManager.isLiveOverlay()) return true;
    return false;
  }

  function modalClass() {
    const body = typeof document !== 'undefined' ? document.body : null;
    return !!(body && body.classList
      && (body.classList.contains('ui-modal-open') || body.classList.contains('ui-live-screen')));
  }

  function acceptingInput() {
    return !!(state && state.mode === 'flight'
      && !(state.ui && state.ui.docked === true)
      && !(state.ui && state.ui.fulfillmentBlackoutActive === true)
      && !(state.input && state.input.blocked === true)
      && !screenOpen() && !modalClass() && !isConfirmOpen() && !destroyed);
  }

  function pointerLocked() {
    return !!(typeof document !== 'undefined' && canvas && document.pointerLockElement === canvas);
  }

  function pointerPoint(e) {
    const inp = state && state.input;
    const ps = inp && inp.pointerScreen;
    const autoAim = !!(inp && inp.autoFire);
    if (ps && ps.active && (pointerLocked() || autoAim || !e || !Number.isFinite(e.clientX))) {
      return { x: ps.x, y: ps.y };
    }
    if (e && Number.isFinite(e.clientX) && Number.isFinite(e.clientY)) {
      return { x: e.clientX, y: e.clientY };
    }
    if (ps && ps.active) return { x: ps.x, y: ps.y };
    return null;
  }

  function clearSelectionMeta() {
    laneSetComponentSelection(state, null, null);
    const sel = state.ui && state.ui.objectSelection;
    if (sel && state.player && state.player.targetId === sel.targetId) {
      laneInputWrite(state, 'player.targetId', null);
    }
    laneInputWrite(state, 'ui.objectSelection', null);
  }

  function setHover(entity) {
    hoverEntity = entity || null;
    hoverId = hoverEntity ? hoverEntity.id : null;
    hoverGeneration = occupantGenerationOf(entity);
    hoverKey = entity?.stableKey ?? entity?.data?.worldRecordId;
    hoverRoot = entity && state.render.meshes?.get(entity.id);
  }

  function hoverTint() {
    const player = state.entities && typeof state.entities.get === 'function'
      ? state.entities.get(state.playerId) : null;
    if (!hoverEntity || !player) return 'neutral';
    if (isHostileToPlayer(hoverEntity, player.team, state)) return 'hostile';
    if ((player.team !== 0 && hoverEntity.team === player.team) || (hoverEntity.data && hoverEntity.data.ownerId === player.id)) return 'friendly';
    return 'neutral';
  }

  function publishHover() {
    // What you already hold needs no light to say the pointer found it: the tint only washed it pale.
    const subject = hoverEntity && acceptingInput() && displayedPlayerLine(state)?.targetId !== hoverId ? hoverEntity : null;
    if (subject !== hoverTintPublished) {
      hoverTintPublished = subject;
      if (subject) hoverPresentation.setTint(hoverTint());
    }
    hoverPresentation.setEntity(subject);
  }

  function hidePreview() {
    if (!tag || tag.el.hidden) return;
    tag.el.hidden = true;
    setText(tag.nameEl, '');
    setText(tag.metaEl, '');
    setText(tag.hintEl, '');
    tag.el.dataset.refused = '0';
  }

  function cancelAll(reason, { dropSelection = false } = {}) {
    clearPointer();
    if (dropSelection) {
      insideCanvas = false;
      lastPoint = null;
      clearSelectionMeta();
    }
    setHover(null);
    publishHover();
    hidePreview();
  }

  // Input rays and hull picks share one CSS rectangle, including a docked or inset canvas.
  function pointerViewport() {
    if (!viewportDirty && viewportObserved) return viewport;
    const rect = (canvas && typeof canvas.getBoundingClientRect === 'function')
      ? canvas.getBoundingClientRect() : null;
    if (rect && rect.width > 0 && rect.height > 0) {
      viewport.width = rect.width;
      viewport.height = rect.height;
      viewport.left = rect.left || 0;
      viewport.top = rect.top || 0;
    } else {
      viewport.width = (typeof innerWidth === 'number' ? innerWidth : 1) || 1;
      viewport.height = (typeof innerHeight === 'number' ? innerHeight : 1) || 1;
      viewport.left = 0;
      viewport.top = 0;
    }
    viewportDirty = false;
    return viewport;
  }

  function markViewportDirty() {
    if (destroyed) return;
    viewportDirty = true;
    sampled = null;
  }

  // Cache the ray, including a miss, against the last pose actually picked.
  // Small camera shake is sub-pixel noise; a slow pan must accumulate. Scale
  // the tolerance to the flight plane so zooming in never makes picks sticky.
  const pickSlopPx = 3;
  let lastPose, lastProjection;
  function movedSincePick(camera, entity) {
    if (!camera || camera !== sampled.camera) return true;
    const pose = camera.matrixWorld.elements;
    const proj = camera.projectionMatrix.elements;
    const prev = lastPose.elements;
    const lens = lastProjection.elements;
    const half = Math.max(viewport.width, viewport.height) / 2;
    const focal = Math.max(viewport.width * proj[0], viewport.height * proj[5]) / 2;
    const pxPerUnit = camera.isOrthographicCamera ? focal : focal / Math.max(1, Math.abs(prev[13]));
    const shift = Math.max(Math.abs(pose[12] - prev[12]), Math.abs(pose[13] - prev[13]), Math.abs(pose[14] - prev[14]));
    const turn = Math.max(Math.abs(pose[0] - prev[0]), Math.abs(pose[1] - prev[1]), Math.abs(pose[2] - prev[2]),
      Math.abs(pose[8] - prev[8]), Math.abs(pose[9] - prev[9]), Math.abs(pose[10] - prev[10]));
    const zoom = Math.max(Math.abs(proj[0] / lens[0] - 1), Math.abs(proj[5] / lens[5] - 1),
      Math.abs(proj[8] - lens[8]), Math.abs(proj[9] - lens[9]));
    if (shift * pxPerUnit + turn * (camera.isOrthographicCamera ? half : focal) + zoom * half >= pickSlopPx) return true;
    if (sampled.meshId != null) {
      const root = state.render.meshes?.get(sampled.meshId);
      if (!isSelectableWorldObject(entity) || occupantGenerationOf(entity) !== sampled.meshGeneration
        || !root?.visible || root !== sampled.root || !matchesPresentedOwner(root, entity)
        || (state.render.scene && !root.parent)) return true;
      readPresentedWorldPosition(state, entity, hoverWorld);
      if (Math.max(Math.abs(hoverWorld.x - sampled.hitX), Math.abs(hoverWorld.y - sampled.hitY),
        Math.abs(hoverWorld.z - sampled.hitZ)) * pxPerUnit >= pickSlopPx) return true;
    }
    // A stationary rock can keep its pose while a ship flies across the ray.
    // Check challengers on cached hits as well as misses, once per picture.
    return picker.crossed(sampled.x - viewport.left, sampled.y - viewport.top, pxPerUnit, pickSlopPx);
  }

  // The submitted HUD, the worker's cursor projection and a key edge share a
  // hit. The range and receipt still describe the current submission.
  let pickCount = 0;
  function pointerPick(x, y) {
    const { worldSubmittedFrames: frame, meshes } = state.render;
    const camera = presentedCamera(state) || state.render.camera;
    // PointerEvent carries subpixels. The compatibility mousemove consumed
    // by the sim lane floors the same coordinates. Share that CSS pixel so
    // the two callers cannot keep evicting each other's stationary ray.
    const samePixel = sampled && Math.floor(sampled.x) === Math.floor(x) && Math.floor(sampled.y) === Math.floor(y);
    if (samePixel && frame != null && sampled.frame === frame) return sampled.pick;
    pointerViewport();
    let entity = samePixel && sampled.meshId != null ? presentableSubject(state, sampled.meshId) : null;
    if (!samePixel || sampled.meshes !== meshes || picker.expired() || movedSincePick(camera, entity)) {
      pickCount++;
      entity = picker.pick(x - viewport.left, y - viewport.top);
      if (camera) {
        lastPose = (lastPose || camera.matrixWorld.clone()).copy(camera.matrixWorld);
        lastProjection = (lastProjection || camera.projectionMatrix.clone()).copy(camera.projectionMatrix);
      }
      if (entity?.pos) readPresentedWorldPosition(state, entity, hoverWorld);
      sampled = { x, y, camera, meshes, root: entity && meshes.get(entity.id),
        hitX: hoverWorld.x, hitY: hoverWorld.y, hitZ: hoverWorld.z,
        meshId: entity?.id ?? null, meshGeneration: occupantGenerationOf(entity), pick: null };
    }
    // Resolve the instanced pack on the picture the pilot can see. A Wasp
    // crossing a stationary mouse need not invalidate a cached mesh ray.
    const rows = state.render.rowsNear;
    if (rows && picker.surface.id == null) {
      rowNdc.x = (x - viewport.left) / viewport.width * 2 - 1;
      rowNdc.y = 1 - (y - viewport.top) / viewport.height * 2;
      if (Math.abs(rowNdc.x) <= 1 && Math.abs(rowNdc.y) <= 1) {
        const point = presentedRaycast(state, rowNdc, rowPoint);
        entity = lightAtPointer(point, entity, rows, pointerRows);
        if (entity?.lightRow) readPresentedWorldPosition(state, entity, hoverWorld);
      }
    }
    sampled.frame = frame;
    sampled.entity = entity;
    const id = entity?.id ?? null, generation = occupantGenerationOf(entity);
    if (!sampled.pick || sampled.pick.pickId !== id || sampled.pick.pickGeneration !== generation) {
      sampled.pick = { pickId: id, pickGeneration: generation };
    }
    const pick = sampled.pick;
    const player = entity && state.entities?.get?.(state.playerId);
    if (entity?.pos && player?.pos) {
      readPresentedWorldPosition(state, player, playerWorld);
      pick.pickDistance = Math.hypot(hoverWorld.x - playerWorld.x, hoverWorld.z - playerWorld.z);
    }
    return pick;
  }

  function clearPointer() {
    sampled = null;
    if (state.render) state.render.linePointerAcquisition = null;
  }

  function onPointerMove(e) {
    insideCanvas = true;
    const pt = pointerPoint(e);
    if (pt) lastPoint = pt;
  }

  function onCanvasLeave() {
    insideCanvas = false;
    lastPoint = null;
    clearPointer();
    setHover(null);
    publishHover();
    hidePreview();
  }

  function onBlur() {
    insideCanvas = false;
    lastPoint = null;
    cancelAll('window-blur');
  }

  function onVisibility() {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
      cancelAll('visibility');
    }
  }

  const usePointer = typeof window !== 'undefined' && 'PointerEvent' in window;
  const canvasEvents = [
    [usePointer ? 'pointermove' : 'mousemove', onPointerMove],
    [usePointer ? 'pointerover' : 'mouseover', onPointerMove],
    ['pointerleave', onCanvasLeave],
    ['mouseleave', onCanvasLeave],
  ];

  function disconnectViewportObserver() {
    try { viewportObserver?.disconnect(); } catch (_) {}
    viewportObserver = null;
    viewportObserved = false;
  }

  function bindCanvas(nextCanvas) {
    if (canvas === nextCanvas) return;
    disconnectViewportObserver();
    for (const [type, handler, options] of canvasEvents) {
      canvas?.removeEventListener?.(type, handler, options);
    }
    canvas = nextCanvas;
    for (const [type, handler, options] of canvasEvents) {
      canvas?.addEventListener?.(type, handler, options);
    }
    markViewportDirty();
    try {
      if (canvas && typeof ResizeObserver === 'function') {
        viewportObserver = new ResizeObserver(markViewportDirty);
        viewportObserver.observe(canvas);
        viewportObserved = true;
      }
    } catch (_) {
      disconnectViewportObserver();
    }
  }

  bindCanvas(typeof document !== 'undefined' ? document.getElementById('gl-canvas') : null);
  const windowTarget = typeof window !== 'undefined' ? window : null;
  listen(windowTarget, 'blur', onBlur);
  if (typeof document !== 'undefined') listen(document, 'visibilitychange', onVisibility);

  listen(windowTarget, 'resize', markViewportDirty);
  // Scroll does not bubble — the captured listener catches offsets moved by nested scrollers.
  if (typeof document !== 'undefined') listen(document, 'scroll', markViewportDirty, true);

  if (bus && typeof bus.on === 'function') {
    unsubs.push(bus.on('render:canvas-replaced', ({ previousCanvas, canvas: nextCanvas } = {}) => {
      if (destroyed || previousCanvas !== canvas || !nextCanvas || nextCanvas === canvas) return;
      insideCanvas = false;
      lastPoint = null;
      cancelAll('canvas-replaced');
      bindCanvas(nextCanvas);
    }));
    unsubs.push(bus.on('mining:start', (payload) => {
      if (!payload || payload.minerId !== state.playerId) return;
      const entity = resolveWorldPresentationEntity(state, payload.targetId);
      if (entity && entity.alive !== false) applyWorldObjectSelection(state, entity, 'beam');
    }));
    for (const name of ['sector:exit', 'sector:enter']) {
      unsubs.push(bus.on(name, () => cancelAll(name, { dropSelection: true })));
    }
    for (const name of ['save:loaded', 'game:new', 'game:started']) {
      unsubs.push(bus.on(name, () => cancelAll(name, { dropSelection: true })));
    }
    unsubs.push(bus.on('dock:docked', () => cancelAll('dock:docked', { dropSelection: true })));
  }

  function sweepDeadSubjects() {
    const component = state.ui?.componentSelection;
    if (component) {
      reconcileLaneComponentSelection(state);
      if (!state.ui.componentSelection) laneSetComponentSelection(state, null, null);
    }
    const sel = state.ui && state.ui.objectSelection;
    if (sel && sel.targetId != null) {
      const subject = presentableSubject(state, sel.targetId);
      // Recycled id: the pick recorded one occupant token and the resolved body carries a
      // different one — the picked body is dead even though the id still presents. Only a
      // present-vs-present mismatch proves that; a ledger row without a token stays honest.
      const generation = subject ? occupantGenerationOf(subject) : null;
      const recycled = !!(subject && sel.occupantGeneration != null && generation != null
        && generation !== sel.occupantGeneration);
      if (!subject || recycled) {
        laneSetComponentSelection(state, null, null);
        laneInputWrite(state, 'ui.objectSelection', null);
        if (state.player && state.player.targetId === sel.targetId) laneInputWrite(state, 'player.targetId', null);
      }
    }
    if (hoverId != null) {
      const subject = presentableSubject(state, hoverId);
      const root = state.render.meshes?.get(hoverId);
      if (!isSelectableWorldObject(subject) || occupantGenerationOf(subject) !== hoverGeneration
        || (subject.stableKey ?? subject.data?.worldRecordId) !== hoverKey
        || root !== hoverRoot || (root && (!root.visible || (state.render.scene && !root.parent)
          || !matchesPresentedOwner(root, subject)))) {
        // A recycled id or rebound draw invalidates the card even between submissions.
        setHover(null);
        clearPointer();
        publishHover();
        hidePreview();
      } else hoverEntity = subject;
    }
  }

  function ropeVerbText(entity, player) {
    if (displayedPlayerLine(state)) return '';
    const receipt = lineAcquisition(state);
    const denial = receipt?.cardDenial;
    if (denial?.targetId === entity.id) {
      const read = resolveMasslineBracketRead('invalid', denial.reason);
      if (read.state !== 'OUT OF RANGE') return bracketPaintText(read);
      return Number.isFinite(denial.reach) && !fightGlassOn(state) ? `${OUT_OF_REACH} · rope ${formatDistance(denial.reach)}` : OUT_OF_REACH;
    }
    const lineWord = ropeVerdictWord(state, entity, player);
    if (!lineWord) return '';
    // A stick or locked pointer can use a worker preview between submissions.
    if (!receipt.presentedPointer && !latchTargetWithinReach(state, player, entity, playerWorld, hoverWorld)) return '';
    // OPENING-1b's hush: before the first throw lands, a body you would only swing round stays unlabelled
    // so the light lesson rock is the one thing that speaks.
    const hushed = !state.render?.linePointerAcquisition && openingHushesLatchVerb(state, entity);
    // The world tag names the press: `F · ROPE` on any body the Line can take, with the live key.
    // Who moves (TOW / TUG / ANCHOR) is the acquisition bracket's line, not this chip's.
    return hushed ? '' : verbChip(state, 'tether', 'ROPE');
  }
  // The rope verb (who moves) and the work-tool / wheel guidance are separate segments of one hint.
  function beamHint(entity, player, scanLesson) {
    const hint = beamHintBase(entity, player, scanLesson);
    if (hint.sling) return hint;
    const lineText = ropeVerbText(entity, player);
    const wheelText = hint.text;
    return { ...hint, lineText, wheelText, text: lineText && wheelText ? lineText + ' · ' + wheelText : (lineText || wheelText) };
  }

  function beamHintBase(entity, player, scanLesson) {
    const lane = initialMouseToolLane(state, entity && entity.id);
    if (lane === 'sling') {
      return { sling: true, text: throwActionCue(state), beam: false };
    }
    if (lane !== 'beam' || isSwarmControls(state)) {
      // The acquisition verdict adds the Line verb for this body separately from selection.
      return { sling: false, text: '', beam: false };
    }
    if (scanLesson || intentDenial(state, entity, null) === DENIAL.UNOBSERVED) {
      return { sling: false, text: workToolHint(state, 'Scan', 'scanPulse', 'Powers → Flight → Scan'), beam: true };
    }
    if (!isBeamTargetEligible(entity, state)) {
      const depleted = !!(entity && entity.data && entity.data.respawnAt != null);
      return {
        sling: false,
        text: depleted ? 'Ore depleted' : '',
        beam: false,
      };
    }
    const range = beamRangeFor(player, state);
    if (range != null && player && player.pos && entity.pos) {
      if (sampled.pick.pickDistance > range + (entity.radius || 0)) {
        return { sling: false, text: `${beamVerbWord(entity)} range · ${formatDistance(range)}`, beam: false };
      }
    }
    const site = entity.data?.worldSiteTargetable === true;
    const label = site ? 'Site Beam' : 'Mine Beam';
    return {
      sling: false,
      text: workToolHint(state, label, site ? 'siteBeam' : 'mine', site ? label : 'Hold Mine'),
      beam: true,
    };
  }

  // Asked once a catch: has this pilot let a load go before?
  let letGoCatch = null, letGoKnown = false;
  function knowsLetGo() {
    const { attachmentId = null, targetId } = displayedPlayerLine(state);
    const caught = attachmentId ?? targetId;
    if (letGoCatch !== caught) {
      letGoCatch = caught;
      letGoKnown = Number(loadCrucibleMeta().toolsSeen?.letGo) > 0;
    }
    return letGoKnown;
  }

  function previewFor(entity, hostileContext) {
    if (!tag || !entity) return;
    const player = state.entities && typeof state.entities.get === 'function'
      ? state.entities.get(state.playerId) : null;
    // Your own hull never wears a hover card. The picker already refuses it; this second gate
    // covers fixture/legacy paths and the autopilot frame where the camera holds the ship under
    // the resting cursor ("Hitch / Ship · You · 0 m" over your own tug, FRAME-QA-4 row 6).
    if (player && entity.id === player.id) return hidePreview();
    // The charge banner identifies this gate. Keep the moving field visible
    // even when the chart closes under a stationary mouse. Picking stays live.
    if (state.jump?.via === 'gate' && state.jump.targetSectorId && isLocalGate(state, entity, state.jump.targetSectorId)
        && (state.jump.state === 'CHARGING' || state.jump.state === 'JUMPING')) return hidePreview();
    // The centre callout and the held body's throw tag each own the moment while visible.
    const fight = isSwarmGlass(state);
    if (fight && calloutVoiceLive()) return hidePreview();
    // `F · LET GO` lies across the ball he is aiming, so it goes for good once he has done it.
    if (fight && isHeldPointerTarget(state, entity) && knowsLetGo()) return hidePreview();
    const adventure = isAdventureFlight(state);
    const heldHere = adventure && isHeldPointerTarget(state, entity);
    const throwCue = heldHere ? ml2ThrowCueElement() : null;
    if (throwCue && throwCue.style.display !== 'none') return hidePreview();
    const ob = state.onboarding;
    const workpoint = ob?.active && !ob.finished
      ? resolvePlottedSeamWorkpoint(state) || state.nav?.waypoint : null;
    const seam = workpoint?.markerId === 'onboarding:seam' && workpoint.presentationEntityGeneration != null
      && resolveWaypointPresentationEntity(state, workpoint) === entity;
    const relation = !player || entity.id === player.id
      ? 'You'
      : (hostileContext ?? isHostileToPlayer(entity, player.team, state))
        ? 'Hostile'
        : (player.team !== 0 && entity.team === player.team) || entity.data?.ownerId === player.id
          ? 'Ally'
          : 'Neutral';
    const rawHint = beamHint(entity, player, seam && !ob.firedFollowups?.['seam:scan:hit']);
    const selected = state.player?.targetId === entity.id;
    // Landmarks still own their ray and deliberate inspection. A name alone
    // on a passing scenery row is no reason to open a floating card.
    const scenery = entity.dressingResident || entity.data?.worldDressing
      || entity.type === 'fx' || entity.type === 'landmark';
    if (scenery && !selected && !rawHint.text && relation !== 'Hostile'
      && !entity.data?.worldSiteTargetable) return hidePreview();
    const disabledRaider = entity.data?.onboardingRaid === true && entity.data?.ai?.passive === true;
    const masslineVisor = document.documentElement?.dataset?.sfMobileFlight !== '1';
    const desktopVisor = adventure && masslineVisor;
    const latchCue = !state.render?.linePointerAcquisition && (disabledRaider || masslineVisor || fight) && !rawHint.sling
      ? ml2LatchCueElement() : null;
    const duplicateLatch = latchCue && latchCue.style.display !== 'none' && latchCue.dataset.targetId === String(entity.id)
      && (latchCue.textContent === rawHint.text
        || sameLinePressChip(latchCue.textContent, rawHint.lineText)
        || sameLinePressChip(latchCue.textContent, rawHint.text)
        || latchCue.classList.contains('ml2-visor-latch') && !rawHint.beam);
    // A bracket that already names the rope verb keeps only the work-tool guidance on the hover tag.
    const hint = relation === 'You' ? { sling: false, beam: false, text: '' }
      : duplicateLatch ? (rawHint.beam && rawHint.wheelText ? { ...rawHint, text: rawHint.wheelText } : { sling: false, beam: false, text: '' })
      : rawHint;
    // The projected range changes continuously. Bind each visible field independently and
    // skip the inspector copy entirely when Swarm shows only the action and vitals.
    let name = '', meta = '';
    if (!fight) {
      name = String((seam && workpoint.label) || targetDisplayName(entity) || interactionDisplayName(entity) || '');
      const cls = classWord(entity);
      if (cls && cls.toLowerCase() !== name.toLowerCase()) meta = cls;
      if (entity.type === 'ship' || entity.type === 'station' || entity.type === 'drone'
        || relation === 'You' || disabledRaider) {
        meta += (meta ? ' · ' : '') + (disabledRaider ? 'Disabled' : relation);
      }
      const distance = sampled.pick.pickDistance;
      if (Number.isFinite(distance)) meta += (meta ? ' · ' : '') + formatDistance(distance);
    }
    setText(tag.nameEl, name);
    setText(tag.metaEl, meta);
    setText(tag.hintEl, hint.text);
    const data = tag.el.dataset;
    const beam = hint.beam ? '1' : '0', sling = hint.sling ? '1' : '0';
    const selection = selected ? '1' : '0', compact = fight ? '1' : '0';
    const side = relation.toLowerCase();
    if (data.beam !== beam) data.beam = beam;
    if (data.sling !== sling) data.sling = sling;
    if (data.selected !== selection) data.selected = selection;
    if (data.relation !== side) data.relation = side;
    if (data.compact !== compact) data.compact = compact;
    const refused = state.render?.linePointerAcquisition?.cardDenial ? '1' : '0';
    if (data.refused !== refused) data.refused = refused;
    const bars = paintHoverTagVitals(tag, entity) ? '1' : '0';
    if (data.bars !== bars) data.bars = bars;
    const width = globalThis.window?.innerWidth || viewport.width;
    const height = globalThis.window?.innerHeight || viewport.height;
    const projected = desktopVisor && entity.pos
      ? ctx.helpers?.worldToScreen?.(hoverWorld, hoverProjection) : null;
    const anchored = projected?.onScreen && projected.x >= 155 && projected.x <= width - 155
      && projected.y >= 128 && projected.y <= height - 20;
    const anchorMode = anchored ? '1' : '0';
    if (tag.el.dataset.visorAnchor !== anchorMode) tag.el.dataset.visorAnchor = anchorMode;
    const pointer = lastPoint || pointerPoint(null);
    const pt = anchored ? projected : pointer;
    if (!pt) return hidePreview();
    // The same solver seats the caption, its short leader and the press result.
    // Bound the type without forcing layout after each range update. Only move
    // the glass: the original pick and its world coordinates still go to F.
    const panels = collectLiveHudPanelRects(ctx.registry?.get?.('ui')?.hud?.getFlightTextObstacles?.());
    const chars = Math.max(name.length, meta.length, hint.text.length);
    const w = Math.min(width - 24, anchored ? 316 : 56 + chars * 12);
    const h = fight ? 74 : 132;
    if (anchored && pointer && Math.hypot(pointer.x - pt.x, pointer.y - pt.y) > 20) {
      panels.push({ x: pointer.x - 20, y: pointer.y - 20, w: 40, h: 40 });
    }
    const seat = placeBracketWords(pt, { x: pt.x - 3, y: pt.y - 3, w: 6, h: 6 },
      { w, h, leader: true }, { w: width, h: height }, panels, false, Infinity);
    if (seat.hidden) return hidePreview();
    Object.assign(hoverBounds, seat);
    placeHoverTag(tag.el, pt.x, pt.y, width, height, seat);
  }

  function pointerLatchReason(player, entity, aim) {
    if (playerTetherSpoolOut(state, player)) return 'spool_out';
    // The first lesson's F goes to its rock, so a hull the cursor only passes near wears no mark.
    const lessonRock = lessonRockForPress(lineHost, player, STANDARD_LINE, state,
      { ...state.input?.aimWorld, active: true }, entity.id);
    if (lessonRock && lessonRock !== entity) return 'lesson-rock';
    // Even a same-tick worker answer can precede the pose on this picture.
    if (!latchTargetWithinReach(state, player, entity, playerWorld, hoverWorld)) return 'out-of-range';
    // The worker also knows about cooldowns and occupied sockets. Reuse its
    // answer for this exact pick, never the previous frame's local hover.
    const published = publishedLineAcquisition(state);
    if (published?.aim?.active && published.validUntil >= state.simTime
      && (!published.selected || (published.selected.targetId === aim.pickId
        && (published.selected.occupantGeneration ?? null) === aim.pickGeneration))
      && published.aim.pickId === aim.pickId && published.aim.pickGeneration === aim.pickGeneration) {
      const reason = published.selected?.reason || published.reason || (published.selected ? null : 'no-target');
      // F checks geometry again at the press, even inside the preview window.
      if (published.publishedTick === state.tick || reason === 'cooldown' || reason === 'target_socket_unavailable') {
        return reason;
      }
    }
    // Between worker samples F resolves the submitted pick by id and generation.
    // Give its pointer branch a world point so it never runs the no-pointer search.
    const snapshot = buildAcquisitionSnapshot(lineHost, player, STANDARD_LINE, state, {}, null,
      { ...aim, x: hoverWorld.x, z: hoverWorld.z });
    return snapshot.denial;
  }

  function presentLinePointer(heldTargetId = null) {
    if (destroyed || !acceptingInput()) {
      clearPointer();
      setHover(null);
      publishHover();
      hidePreview();
      return null;
    }
    const inp = state.input;
    const physical = insideCanvas && !pointerLocked() && !inp?.autoFire && !inp?.aimFromStick;
    // The worker's pointerScreen may still describe an earlier frame. Mouse
    // input uses the raw canvas event, just like captureTetherPointer.
    const pt = physical && state.render.worldSubmittedFrames != null ? lastPoint
      : insideCanvas || pointerLocked() ? pointerPoint(null) : null;
    if (!pt) {
      onCanvasLeave();
      return null;
    }
    const pick = pointerPick(pt.x, pt.y);
    const entity = sampled.entity;
    setHover(entity);
    const player = state.entities?.get?.(state.playerId);
    let receipt = null;
    if (physical && player?.pos && !displayedPlayerLine(state)) {
      const aim = { ...pick, active: true, screenX: pt.x, screenY: pt.y };
      receipt = { aim, selected: null, id: 'pointer:' + sampled.frame, publishedTick: state.tick,
        validUntil: state.simTime, presentedPointer: true };
      if (entity?.pos) {
        const reason = pointerLatchReason(player, entity, aim);
        // The ray is still the input to F on an ineligible body. Only an actual
        // failed press can give it denial words or a denied accessibility mark.
        const denial = state.masslineDenial;
        if (reason && tag && denial?.asked && denial.reason === reason && denial.targetId === entity.id
          && (denial.occupantGeneration ?? denial.aim?.pickGeneration ?? null) === pick.pickGeneration
          && state.simTime < denial.untilSimTime) receipt.cardDenial = denial;
        if (!reason || receipt.cardDenial) {
          receipt.selected = { targetId: entity.id, occupantGeneration: pick.pickGeneration, pointerPick: true,
            hostileContext: isHostileToPlayer(entity, player.team, state),
            status: reason || 'ready', reason };
        }
      }
    }
    state.render.linePointerAcquisition = receipt;
    publishHover();
    if (!entity || entity.id === heldTargetId) hidePreview();
    else previewFor(entity, receipt?.selected?.hostileContext);
    if (receipt?.cardDenial && tag.el.hidden) {
      delete receipt.cardDenial; // The HUD's press pill takes over.
      receipt.selected = null;
    }
    return receipt;
  }

  function tick() {
    if (destroyed) return;
    hoverPresentation.update();
    sweepDeadSubjects();
    // The submitted Line pass owns the pick once the renderer is running.
    if (state.render?.worldSubmittedFrames == null) {
      presentLinePointer();
    } else if (!acceptingInput()) cancelAll('inactive');
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    clearPointer();
    laneSetComponentSelection(state, null, null);
    bindCanvas(null);
    for (const { target, type, fn, options } of listeners) {
      try { target.removeEventListener(type, fn, options); } catch (_) {}
    }
    listeners.length = 0;
    for (const off of unsubs) {
      try { typeof off === 'function' && off(); } catch (_) {}
    }
    unsubs.length = 0;
    try { hoverPresentation.dispose(); } catch (_) {}
    if (tag && tag.el.parentNode) tag.el.parentNode.removeChild(tag.el);
  }

  return {
    tick,
    pointerPick,
    pointerViewport,
    // Only a real hull contact can supply depth. An acquisition margin may
    // offer a convenient rope catch, but never bends a manually aimed bolt.
    pointerSurface(x, y) {
      if (!sampled || sampled.frame !== state.render.worldSubmittedFrames
          || Math.floor(sampled.x) !== Math.floor(x) || Math.floor(sampled.y) !== Math.floor(y)
          || picker.surface.id == null || sampled.entity?.id !== picker.surface.id) return null;
      return picker.surface;
    },
    presentLinePointer,
    hoverCardBounds: () => tag && !tag.el.hidden ? hoverBounds : null,
    destroy,
    diagnostics() {
      return {
        hoverId,
        picks: pickCount,
        hoverName: hoverEntity ? interactionDisplayName(hoverEntity) : null,
        presentationAdmission: hoverEntity?.presentationAdmission ?? null,
        presentationStatus: presentationStatusWord(hoverEntity),
        insideCanvas,
        objectSelection: state.ui ? state.ui.objectSelection || null : null,
      };
    },
  };
}
