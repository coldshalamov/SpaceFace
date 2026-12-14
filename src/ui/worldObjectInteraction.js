import { isSwarmGlass } from './swarmGlass.js';
import { isAdventureFlight } from './attentionGlass.js';
import { throwActionCue } from './throwCue.js';
import { verbChip } from './controlPrompts.js';
import { getPromptDevice } from './bindings.js';
import { resolvePlottedSeamWorkpoint, resolveWaypointPresentationEntity } from './navigationWaypoint.js';
import { calloutVoiceLive } from './calloutVoice.js';
import { collectPresentedBodyLeaves, createWorldObjectPicker, isSelectableWorldObject } from '../render/worldObjectPicking.js';
import { readAsteroidDraw } from '../render/instanceLayer/instanceLayer.js';
import { entityVisualCullRadius } from '../render/visualCullRadius.js';
import { createWorldObjectHoverPresentation, readPresentedWorldPosition } from '../render/objectHoverFeedback.js';
import { resolveWorldPresentationEntity } from '../world/presentationSources.js';
import { isMasslineObstructed } from '../world/asteroidField.js';
import { indexedTypeScan } from '../world/livingWorldViews.js';
import { occupantGenerationOf } from '../core/entity.js';
import { isBeamTargetEligible, beamRangeFor } from '../systems/miningBeamTargetingRead.js';
import { initialMouseToolLane } from './pointerToolLane.js';
import { interactionClassLine, interactionDisplayName, presentationStatusWord } from '../data/entityInteractionProfiles.js';
import { isHostileToPlayer } from '../systems/scanner.js';
import { DENIAL, denialText, intentDenial } from '../combat/contactClassifier.js';
import { isConfirmOpen } from './confirm.js';
import { targetDisplayName } from './targetPanel.js';
import { createHoverTag, placeHoverTag, paintHoverTagVitals } from './orrery/hoverTag.js';
import { collectLiveHudPanelRects, placeBracketWords } from './masslineHud.js';
import { laneInputWrite, laneSetComponentSelection, reconcileLaneComponentSelection } from '../core/simLaneCommands.js';
import { formatDistance } from './units.js';
import { lineRelationWord, lineBodyMassT } from './lineRelation.js';
import { isSwarmControls } from '../data/swarmControls.js';
import { openingHushesLatchVerb } from './openingLatchVerbRule.js';
import { verbBindingLabel } from '../onboarding/verbSpeech.js';
import { LINE_EDGE_PX, buildAcquisitionSnapshot, playerTetherSpoolOut } from '../systems/tetherGameplay.js';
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
  const ray = createWorldObjectPicker({ state, getViewport: () => viewport, getMeshes: () => nearby });
  const leaves = [];
  const corners = Array.from({ length: 8 }, () => ({ x: 0, y: 0 }));
  let view, draw, point;

  function edgeDistance(leaf, matrix, x, y) {
    const geo = leaf.geometry;
    if (!geo.boundingBox) geo.computeBoundingBox();
    const box = geo.boundingBox;
    if (!box || box.isEmpty()) return Infinity;
    const { width, height } = viewport;
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    let best = Infinity;
    // The silhouette of a projected box is bounded by its twelve edges.
    // A point outside it is closest to one of these segments, never its centre.
    for (let i = 0; i < 8; i++) {
      point.set((i & 1 ? box.max : box.min).x, (i & 2 ? box.max : box.min).y,
        (i & 4 ? box.max : box.min).z).applyMatrix4(matrix).applyMatrix4(view);
      if (point.z < -1 || point.z > 1) return Infinity;
      const a = corners[i];
      a.x = (1 + point.x) * width / 2;
      a.y = (1 - point.y) * height / 2;
      minX = Math.min(a.x, minX); maxX = Math.max(a.x, maxX);
      minY = Math.min(a.y, minY); maxY = Math.max(a.y, maxY);
      for (let bit = 1; bit <= 4; bit *= 2) {
        if (!(i & bit)) continue;
        const b = corners[i ^ bit];
        const dx = b.x - a.x, dy = b.y - a.y;
        const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1)));
        best = Math.min(best, (x - a.x - t * dx) ** 2 + (y - a.y - t * dy) ** 2);
      }
    }
    return maxX < 0 || minX > width || maxY < 0 || minY > height ? Infinity : best;
  }

  // Even with the camera parked a ship can fly into a stationary ray. Check
  // just the activity owner's moving bodies against the previous projection.
  // No leaf tests or static mesh walk until the cursor moves relative to one.
  function crossed(x, y, pxPerUnit, slop) {
    const { meshes, activityFrame } = state.render;
    if (!view || !meshes || x < 0 || y < 0 || x >= viewport.width || y >= viewport.height) return false;
    const moving = activityFrame?.exactDynamicEntities || indexedTypeScan(state, 'shipLike');
    for (const e of moving) {
      if (!e || e.id === state.playerId || !isSelectableWorldObject(e)) continue;
      const root = meshes.get(e.id);
      if (!root?.visible || (state.render.scene && !root.parent)) continue;
      const body = root.userData?.asteroidInstanceBody;
      const member = body ? readAsteroidDraw(body, draw) : undefined;
      if (member === null || (member && (member.entityId !== e.id || member.ownerRoot !== root))) continue;
      const matrix = member ? draw : root.matrixWorld;
      const prev = nearby.get(e.id) === root && poses.get(root);
      point.setFromMatrixPosition(matrix);
      if (prev && point.distanceToSquared(prev) * pxPerUnit * pxPerUnit < slop * slop) continue;
      point.applyMatrix4(view);
      const radius = LINE_EDGE_PX + (e.radius || 0) * pxPerUnit;
      if (Math.abs((1 + point.x) * viewport.width / 2 - x) <= radius
        && Math.abs((1 - point.y) * viewport.height / 2 - y) <= radius) return true;
    }
    return false;
  }

  function pick(x, y) {
    const { camera, meshes, scene } = state.render;
    const { width, height } = viewport;
    if (!camera || !meshes || x < 0 || y < 0 || x >= width || y >= height) return null;
    view ||= camera.projectionMatrix.clone();
    draw ||= camera.matrixWorld.clone();
    point ||= camera.position.clone();
    view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    const focal = Math.max(width * camera.projectionMatrix.elements[0], height * camera.projectionMatrix.elements[5]) / 2;
    nearby.clear();
    for (const [id, root] of meshes) {
      if (!root?.visible || id === state.playerId || (scene && !root.parent)) continue;
      const body = root.userData?.asteroidInstanceBody;
      const member = body ? readAsteroidDraw(body, draw) : undefined;
      if (member === null || (member && (member.entityId !== id || member.ownerRoot !== root))) continue;
      const entity = resolveWorldPresentationEntity(state, id);
      if (!isSelectableWorldObject(entity)) continue;
      const generation = member?.generation ?? root.userData?.presentationOccupantGeneration;
      if (generation != null && generation !== entity.occupantGeneration) continue;
      const matrix = member ? draw : root.matrixWorld;
      point.setFromMatrixPosition(matrix).applyMatrix4(camera.matrixWorldInverse);
      const depth = -point.z;
      const radius = Math.max(entityVisualCullRadius(entity, root),
        (body || root).geometry?.boundingSphere?.radius * matrix.getMaxScaleOnAxis() || 0);
      if (depth + radius < camera.near || depth - radius > camera.far) continue;
      if (radius > 0 && depth > radius) {
        point.applyMatrix4(camera.projectionMatrix);
        const scale = camera.isOrthographicCamera ? 1 : (1 + Math.max(Math.abs(point.x), Math.abs(point.y))) / (depth - radius);
        const span = LINE_EDGE_PX + radius * focal * scale;
        if (Math.abs((1 + point.x) * width / 2 - x) > span
          || Math.abs((1 - point.y) * height / 2 - y) > span) continue;
      }
      nearby.set(id, root);
      let pose = poses.get(root);
      if (!pose) poses.set(root, pose = point.clone());
      pose.setFromMatrixPosition(matrix);
    }
    // The renderer's leaf picker resolves the nearest visible surface in depth order.
    const hit = ray.pick(x, y);
    if (hit && !hit.approx) return hit.entity;
    let best = null, distance = LINE_EDGE_PX ** 2;
    for (const [id, root] of nearby) {
      let parent = root.parent;
      while (parent?.visible && parent !== scene) parent = parent.parent;
      if (scene && parent !== scene) continue;
      for (const leaf of collectPresentedBodyLeaves(root, leaves)) {
        const member = readAsteroidDraw(leaf, draw);
        if (member === null || (member && (member.entityId !== id || member.ownerRoot !== root))) continue;
        const d = edgeDistance(leaf, member ? draw : leaf.matrixWorld, x, y);
        if (d < distance || (d === distance && (best == null || id < best))) {
          distance = d;
          best = id;
        }
      }
    }
    return best == null ? null : resolveWorldPresentationEntity(state, best);
  }
  return { pick, crossed };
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
  if (sel.status !== 'ready') {
    if (!sel.reason) return '';
    const read = resolveMasslineBracketRead(sel.status, sel.reason);
    return read.state === 'OUT OF RANGE' ? OUT_OF_REACH : bracketPaintText(read);
  }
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
  let sampled = null;

  const hoverPresentation = createWorldObjectHoverPresentation(state);

  let hoverId = null;
  let hoverEntity = null;
  let hoverGeneration = null;
  let hoverTintPublished = null;
  let insideCanvas = false;
  let lastPoint = null;
  let previewTextKey = '';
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
    hoverGeneration = entity ? occupantGenerationOf(entity) : null;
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
    const subject = hoverEntity && acceptingInput() ? hoverEntity : null;
    if (subject !== hoverTintPublished) {
      hoverTintPublished = subject;
      if (subject) hoverPresentation.setTint(hoverTint());
    }
    hoverPresentation.setEntity(subject);
  }

  function hidePreview() {
    // tick() calls this every idle frame; re-setting [hidden] would invalidate style each time.
    if (tag && !tag.el.hidden) tag.el.hidden = true;
    previewTextKey = '';
  }

  function cancelAll(reason, { dropSelection = false } = {}) {
    clearPointer();
    if (dropSelection) clearSelectionMeta();
    setHover(null);
    publishHover();
    hidePreview();
  }

  function refreshViewport() {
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
    // A moving or retired subject must not drag its card (or the F pick)
    // away from a stationary cursor. Only inspect the one cached occupant.
    if (sampled.pick.pickId == null) {
      return picker.crossed(sampled.x - viewport.left, sampled.y - viewport.top, pxPerUnit, pickSlopPx);
    }
    const root = state.render.meshes?.get(sampled.pick.pickId);
    if (!isSelectableWorldObject(entity) || occupantGenerationOf(entity) !== sampled.pick.pickGeneration
      || !root?.visible || root !== sampled.root || (state.render.scene && !root.parent)) return true;
    readPresentedWorldPosition(state, entity, hoverWorld);
    return Math.max(Math.abs(hoverWorld.x - sampled.hitX), Math.abs(hoverWorld.z - sampled.hitZ)) * pxPerUnit >= pickSlopPx;
  }

  // The submitted HUD, the worker's cursor projection and a key edge share a
  // hit. The range and receipt still describe the current submission.
  let pickCount = 0;
  function pointerPick(x, y) {
    const { worldSubmittedFrames: frame, camera, meshes } = state.render;
    // PointerEvent carries subpixels. The compatibility mousemove consumed
    // by the sim lane floors the same coordinates. Share that CSS pixel so
    // the two callers cannot keep evicting each other's stationary ray.
    const samePixel = sampled && Math.floor(sampled.x) === Math.floor(x) && Math.floor(sampled.y) === Math.floor(y);
    if (samePixel && frame != null && sampled.frame === frame) return sampled.pick;
    if (viewportDirty || !viewportObserved) refreshViewport();
    let entity = samePixel && sampled.pick.pickId != null ? presentableSubject(state, sampled.pick.pickId) : null;
    if (!samePixel || sampled.meshes !== meshes || movedSincePick(camera, entity)) {
      pickCount++;
      entity = picker.pick(x - viewport.left, y - viewport.top);
      if (camera) {
        lastPose = (lastPose || camera.matrixWorld.clone()).copy(camera.matrixWorld);
        lastProjection = (lastProjection || camera.projectionMatrix.clone()).copy(camera.projectionMatrix);
      }
      if (entity?.pos) readPresentedWorldPosition(state, entity, hoverWorld);
      sampled = { x, y, camera, meshes, root: entity && meshes.get(entity.id), hitX: hoverWorld.x, hitZ: hoverWorld.z,
        pick: { pickId: entity?.id ?? null, pickGeneration: occupantGenerationOf(entity) } };
    }
    sampled.frame = frame;
    sampled.entity = entity;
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
      const generation = subject ? occupantGenerationOf(subject) : null;
      if (!subject || (hoverGeneration != null && generation != null && generation !== hoverGeneration)) {
        // A still cursor needs a fresh hit before it can name the new occupant.
        setHover(null);
        clearPointer();
      } else hoverEntity = subject;
    }
  }

  function ropeVerbText(entity, player) {
    if (displayedPlayerLine(state)) return '';
    const lineWord = ropeVerdictWord(state, entity, player);
    if (!lineWord) return '';
    const receipt = lineAcquisition(state);
    if (receipt.selected.status !== 'ready') {
      const reach = receipt.cardDenial?.reach;
      return Number.isFinite(reach) ? `${lineWord} · rope ${formatDistance(reach)}` : lineWord;
    }
    // A stick or locked pointer can use a worker preview between submissions.
    if (!receipt.presentedPointer && !latchTargetWithinReach(state, player, entity, playerWorld, hoverWorld)) return OUT_OF_REACH;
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
        return { sling: false, text: `${beamVerbWord(entity)} · ${denialText(DENIAL.OUT_OF_RANGE)}`, beam: false };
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

  function previewFor(entity) {
    if (!tag || !entity) return;
    const player = state.entities && typeof state.entities.get === 'function'
      ? state.entities.get(state.playerId) : null;
    // Your own hull never wears a hover card. The picker already refuses it; this second gate
    // covers fixture/legacy paths and the autopilot frame where the camera holds the ship under
    // the resting cursor ("Hitch / Ship · You · 0 m" over your own tug, FRAME-QA-4 row 6).
    if (player && entity.id === player.id) { tag.el.hidden = true; return; }
    const ob = state.onboarding;
    const workpoint = ob?.active && !ob.finished
      ? resolvePlottedSeamWorkpoint(state) || state.nav?.waypoint : null;
    const seam = workpoint?.markerId === 'onboarding:seam' && workpoint.presentationEntityGeneration != null
      && resolveWaypointPresentationEntity(state, workpoint) === entity;
    const name = (seam && workpoint.label) || targetDisplayName(entity) || interactionDisplayName(entity);
    const relation = !player || entity.id === player.id
      ? 'You'
      : isHostileToPlayer(entity, player.team, state)
        ? 'Hostile'
        : (player.team !== 0 && entity.team === player.team) || entity.data?.ownerId === player.id
          ? 'Ally'
          : 'Neutral';
    const distance = sampled.pick.pickDistance;
    const rangeTxt = Number.isFinite(distance) ? ' · ' + formatDistance(distance) : '';
    // A Swarm centre callout (LATCHED, a kill word) owns the moment: the world chip steps aside
    // for its few seconds instead of printing over it.
    if (isSwarmGlass(state) && calloutVoiceLive()) { tag.el.hidden = true; return; }
    const heldHere = isAdventureFlight(state) && displayedPlayerLine(state)?.targetId === entity.id;
    const throwCue = heldHere ? ml2ThrowCueElement() : null;
    // The held body's tag already names the let-go press on this body. The hover card is the SAME
    // instruction, so it steps aside entirely while that tag is painted — matching the copy was too
    // fragile (a key-label refresh could leave two tags on one rock).
    if (throwCue && throwCue.style.display !== 'none') { tag.el.hidden = true; return; }
    const rawHint = beamHint(entity, player, seam && !ob.firedFollowups?.['seam:scan:hit']);
    const disabledRaider = entity.data?.onboardingRaid === true && entity.data?.ai?.passive === true;
    const desktopVisor = isAdventureFlight(state) && document.body?.dataset?.hudSkin === 'orrery'
      && document.documentElement?.dataset?.sfMobileFlight !== '1';
    const masslineVisor = document.body?.dataset?.hudSkin === 'orrery'
      && document.documentElement?.dataset?.sfMobileFlight !== '1';
    const latchCue = (disabledRaider || masslineVisor || isSwarmGlass(state)) && !rawHint.sling
      ? ml2LatchCueElement() : null;
    const duplicateLatch = !state.render?.linePointerAcquisition && latchCue && latchCue.style.display !== 'none' && latchCue.dataset.targetId === String(entity.id)
      && (latchCue.textContent === rawHint.text
        || sameLinePressChip(latchCue.textContent, rawHint.lineText)
        || sameLinePressChip(latchCue.textContent, rawHint.text)
        || latchCue.classList.contains('ml2-visor-latch') && !rawHint.beam);
    // A bracket that already names the rope verb keeps only the work-tool guidance on the hover tag.
    const hint = relation === 'You' ? { sling: false, beam: false, text: '' }
      : duplicateLatch ? (rawHint.beam && rawHint.wheelText ? { ...rawHint, text: rawHint.wheelText } : { sling: false, beam: false, text: '' })
      : rawHint;
    // In a Swarm round the glass keeps only the name and the verb on the object (rule 2); the
    // class / relation / range read-out is an inspector's line, not a fight HUD line.
    const fight = isSwarmGlass(state);
    const status = fight ? null : presentationStatusWord(entity);
    const selected = !!(state.player && state.player.targetId === entity.id);
    const relationLabel = disabledRaider ? 'Disabled' : relation;
    const key = [name, classWord(entity), relation, relationLabel, rangeTxt, hint.text, status || '', fight ? 'fight' : '', selected ? 'sel' : ''].join('|');
    if (key !== previewTextKey) {
      previewTextKey = key;
      tag.nameEl.textContent = fight ? '' : name;
      // The meta line adds only what the name does not say: no class word that repeats the name
      // ('Asteroid · Asteroid'), and a relation only for things that can take a side.
      const cls = classWord(entity);
      const sided = entity.type === 'ship' || entity.type === 'station' || entity.type === 'drone'
        || relation === 'You' || disabledRaider;
      const metaParts = [];
      if (cls && cls.toLowerCase() !== String(name || '').toLowerCase()) metaParts.push(cls);
      if (sided) metaParts.push(relationLabel);
      const metaHead = metaParts.join(' · ');
      tag.metaEl.textContent = fight ? '' : (metaHead ? metaHead + rangeTxt : rangeTxt.replace(/^ · /, ''))
        + (status ? ' · ' + status : '');
      tag.hintEl.textContent = hint.text;
      tag.el.dataset.beam = hint.beam ? '1' : '0';
      tag.el.dataset.sling = hint.sling ? '1' : '0';
      tag.el.dataset.selected = selected ? '1' : '0';
      tag.el.dataset.relation = relation.toLowerCase();
      tag.el.dataset.compact = fight ? '1' : '0';
    }
    const refused = state.render?.linePointerAcquisition?.cardDenial ? '1' : '0';
    if (tag.el.dataset.refused !== refused) tag.el.dataset.refused = refused;
    tag.el.dataset.bars = paintHoverTagVitals(tag, entity) ? '1' : '0';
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
    if (!pt) { tag.el.hidden = true; return; }
    // The same solver seats the caption, its short leader and the press result.
    // Bound the type without forcing layout after each range update. Only move
    // the glass: the original pick and its world coordinates still go to F.
    const panels = collectLiveHudPanelRects(ctx.registry?.get?.('ui')?.hud?.getFlightTextObstacles?.());
    const chars = Math.max(tag.nameEl.textContent.length, tag.metaEl.textContent.length, hint.text.length);
    const w = Math.min(width - 24, anchored ? 316 : 56 + chars * 12);
    const h = fight ? 74 : 132;
    if (anchored && pointer && Math.hypot(pointer.x - pt.x, pointer.y - pt.y) > 20) {
      panels.push({ x: pointer.x - 20, y: pointer.y - 20, w: 40, h: 40 });
    }
    const seat = placeBracketWords(pt, { x: pt.x - 3, y: pt.y - 3, w: 6, h: 6 },
      { w, h, leader: true }, { w: width, h: height }, panels, false, Infinity);
    if (seat.hidden) { tag.el.hidden = true; return; }
    Object.assign(hoverBounds, seat);
    placeHoverTag(tag.el, pt.x, pt.y, width, height, seat);
  }

  function pointerLatchReason(player, entity, aim) {
    if (playerTetherSpoolOut(state, player)) return 'spool_out';
    // Even a same-tick worker answer can precede the pose on this picture.
    if (!latchTargetWithinReach(state, player, entity, playerWorld, hoverWorld)) return 'out-of-range';
    // The worker also knows about cooldowns and occupied sockets. Reuse its
    // answer for this exact pick, never the previous frame's local hover.
    const published = publishedLineAcquisition(state);
    if (published?.aim?.active && published.validUntil >= state.simTime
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
      let selected = null;
      if (entity?.pos) {
        const reason = pointerLatchReason(player, entity, aim);
        selected = { targetId: entity.id, occupantGeneration: pick.pickGeneration, pointerPick: true,
          hostileContext: isHostileToPlayer(entity, player.team, state),
          status: reason || 'ready', reason };
      }
      receipt = { aim, selected, id: 'pointer:' + sampled.frame, publishedTick: state.tick,
        validUntil: state.simTime, presentedPointer: true };
    }
    state.render.linePointerAcquisition = receipt;
    publishHover();
    if (!entity || entity.id === heldTargetId) hidePreview();
    else {
      // A refusal on this same body belongs in the card. Keep its identity and
      // distance visible and leave the separate press pill for misses or a new aim.
      const denial = state.masslineDenial;
      if (tag && receipt?.selected?.reason
        && denial?.targetId === entity.id && denial.reason === receipt.selected.reason
        && (denial.occupantGeneration == null || denial.occupantGeneration === pick.pickGeneration)
        && state.simTime < denial.untilSimTime) receipt.cardDenial = denial;
      previewFor(entity);
      if (receipt?.cardDenial && tag.el.hidden) delete receipt.cardDenial;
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
    presentLinePointer,
    hoverCardBounds: () => tag && !tag.el.hidden ? hoverBounds : null,
    destroy,
    diagnostics() {
      return {
        hoverId,
        picks: pickCount,
        hoverName: hoverEntity ? interactionDisplayName(hoverEntity) : null,
        insideCanvas,
        objectSelection: state.ui ? state.ui.objectSelection || null : null,
      };
    },
  };
}
