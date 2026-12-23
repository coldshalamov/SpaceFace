// Dev-only freeze-frame screenshot annotator & agent telemetry packet builder.
//
// Activated via the out-of-the-way top-right pill button or the backquote hotkey:
//   1. Immediately pauses simulation via core/timeEffects (`dev:agent-feedback`) and freezes flight submit.
//   2. Captures the exact frozen frame (Electron webContents.capturePage in desktop dev, or canvas composite in browser dev).
//   3. Presents a full-screen frozen frame with a far-left 2-mode toggle (Red Marker Draw | Text Box) + Undo/Clear/Save/Cancel.
//   4. On Save, composites markings + text callouts onto the PNG, enriches every annotation with projected world (x, z)
//      coordinates, nearest entities/landmarks, and the last seconds of telemetry/errors/witness logs, writes the packet
//      to `agent-feedback/<timestamp>_<slug>/` (plus `agent-feedback/latest.*`), unfreezes, and shows a copyable toast.

import { createTimeEffects, readTimeEffectsRequests } from '../core/timeEffects.js';
import { registerScreenHandler } from '../core/inputCapture.js';
import { recentRuntimeErrors } from '../core/errorBoundary.js';
import { canvasFont } from './canvasFonts.js';
import { buildDiagnosticsReport, copyTextToClipboard } from './diagnosticsReport.js';
import { isTextEntryTarget } from '../input/textEntry.js';

export const AGENT_FEEDBACK_HOTKEY = Object.freeze({
  code: 'Backquote',
  key: '`',
  label: '`',
});

const TIME_EFFECT_SOURCE = 'dev:agent-feedback';
const MAX_PASSIVE_EVENTS = 80;
const MAX_CONSOLE_ENTRIES = 40;
const MAX_VISIBLE_ENTITIES = 60;
const STYLE_ID = 'sf-agent-feedback-style';

function roundN(value, places = 2) {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  const factor = 10 ** places;
  return Math.round(n * factor) / factor;
}

function safeCall(fn, fallback = null) {
  try {
    const out = fn();
    return out === undefined ? fallback : out;
  } catch {
    return fallback;
  }
}

function compactPayload(value, depth = 0) {
  if (value == null) return value;
  if (depth > 3) return '[depth]';
  const t = typeof value;
  if (t === 'number') return Number.isFinite(value) ? roundN(value, 3) : null;
  if (t === 'string') return value.length > 160 ? `${value.slice(0, 157)}...` : value;
  if (t === 'boolean') return value;
  if (Array.isArray(value)) return value.slice(0, 12).map((item) => compactPayload(item, depth + 1));
  if (t === 'object') {
    if (value.isObject3D || value.isMesh || value instanceof Map || value instanceof Set) return undefined;
    const out = {};
    const keys = Object.keys(value).slice(0, 16);
    for (const k of keys) {
      if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
      const v = compactPayload(value[k], depth + 1);
      if (v !== undefined) out[k] = v;
    }
    return out;
  }
  return undefined;
}

/** True when `ev` is an unmodified press of the agent-feedback hotkey outside text entry. */
export function matchesAgentFeedbackHotkey(ev) {
  if (!ev) return false;
  if (ev.repeat || ev.ctrlKey || ev.altKey || ev.metaKey || ev.shiftKey) return false;
  if (isTextEntryTarget(ev.target)) return false;
  const key = ev.key != null ? String(ev.key) : '';
  const code = ev.code != null ? String(ev.code) : '';
  return code === AGENT_FEEDBACK_HOTKEY.code || key === AGENT_FEEDBACK_HOTKEY.key;
}

/** Convert viewport CSS pixel (x, y) to Three.js normalized device coordinates [-1, 1]. */
export function screenToNdc(x, y, width, height) {
  const w = Math.max(1, Number(width) || 1);
  const h = Math.max(1, Number(height) || 1);
  return {
    x: (Number(x) / w) * 2 - 1,
    y: -(Number(y) / h) * 2 + 1,
  };
}

/** Project a viewport CSS pixel coordinate onto the world XZ plane via helpers.raycastToPlane. */
export function projectScreenPointToWorld(x, y, viewport, helpers) {
  if (!helpers || typeof helpers.raycastToPlane !== 'function') return null;
  if (!Number.isFinite(Number(x)) || !Number.isFinite(Number(y))) return null;
  const w = Math.max(1, Number(viewport?.width) || 1280);
  const h = Math.max(1, Number(viewport?.height) || 720);
  const ndc = screenToNdc(x, y, w, h);
  const hit = safeCall(() => helpers.raycastToPlane(ndc), null);
  if (!hit || !Number.isFinite(Number(hit.x)) || !Number.isFinite(Number(hit.z))) return null;
  return { x: roundN(hit.x, 2), z: roundN(hit.z, 2) };
}

function projectWorldToScreenSafe(pos, helpers) {
  if (!helpers || typeof helpers.worldToScreen !== 'function' || !pos) return null;
  if (!Number.isFinite(Number(pos.x)) || !Number.isFinite(Number(pos.z))) return null;
  const res = safeCall(() => helpers.worldToScreen({ x: Number(pos.x), y: Number(pos.y) || 0, z: Number(pos.z) }), null);
  if (!res || !Number.isFinite(Number(res.x)) || !Number.isFinite(Number(res.y))) return null;
  return {
    x: roundN(res.x, 1),
    y: roundN(res.y, 1),
    onScreen: res.onScreen === true,
    behind: res.behind === true,
  };
}

/** Rank live entities by distance to the annotated world (or screen) point. */
export function findNearestEntitiesForPoint(worldPt, screenPt, entitiesSnapshot, limit = 5) {
  if (!Array.isArray(entitiesSnapshot) || !entitiesSnapshot.length) return [];
  const hasWorld = !!(worldPt && Number.isFinite(Number(worldPt.x)) && Number.isFinite(Number(worldPt.z)));
  const hasScreen = !!(screenPt && Number.isFinite(Number(screenPt.x)) && Number.isFinite(Number(screenPt.y)));
  const scored = [];
  for (const ent of entitiesSnapshot) {
    if (!ent) continue;
    const dWorld = hasWorld && ent.pos && Number.isFinite(Number(ent.pos.x)) && Number.isFinite(Number(ent.pos.z))
      ? Math.hypot(Number(ent.pos.x) - Number(worldPt.x), Number(ent.pos.z) - Number(worldPt.z))
      : null;
    const dScreen = hasScreen && ent.screen && Number.isFinite(Number(ent.screen.x)) && Number.isFinite(Number(ent.screen.y))
      ? Math.hypot(Number(ent.screen.x) - Number(screenPt.x), Number(ent.screen.y) - Number(screenPt.y))
      : null;
    const score = dWorld != null ? dWorld : (dScreen != null ? dScreen : Infinity);
    if (!Number.isFinite(score)) continue;
    scored.push({
      id: ent.id,
      type: ent.type || null,
      name: ent.name || null,
      defId: ent.defId || null,
      factionId: ent.factionId || null,
      pos: ent.pos || null,
      screen: ent.screen || null,
      distanceWorld: dWorld != null ? roundN(dWorld, 1) : null,
      distanceScreen: dScreen != null ? roundN(dScreen, 1) : null,
      _score: score,
    });
  }
  scored.sort((a, b) => a._score - b._score);
  return scored.slice(0, Math.max(1, limit)).map(({ _score, ...row }) => row);
}

/** Rank static/authored sector features (stations, gates, fields, hazards, POIs) near a world point. */
export function findNearestSectorFeatures(worldPt, activeSector, limit = 5) {
  if (!worldPt || !Number.isFinite(Number(worldPt.x)) || !Number.isFinite(Number(worldPt.z))) return [];
  if (!activeSector || typeof activeSector !== 'object') return [];
  const groups = [
    ['station', activeSector.stations],
    ['gate', activeSector.gates],
    ['field', activeSector.fields],
    ['hazard', activeSector.hazards],
    ['poi', activeSector.pois],
  ];
  const scored = [];
  for (const [kind, list] of groups) {
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      if (!item) continue;
      const p = item.pos || (Number.isFinite(Number(item.x)) && Number.isFinite(Number(item.z)) ? item : null);
      if (!p || !Number.isFinite(Number(p.x)) || !Number.isFinite(Number(p.z))) continue;
      const dist = Math.hypot(Number(p.x) - Number(worldPt.x), Number(p.z) - Number(worldPt.z));
      scored.push({
        kind,
        id: item.id || item.stationId || item.targetSectorId || null,
        name: item.name || item.label || item.defId || null,
        pos: { x: roundN(p.x, 1), z: roundN(p.z, 1) },
        distanceWorld: roundN(dist, 1),
      });
    }
  }
  scored.sort((a, b) => a.distanceWorld - b.distanceWorld);
  return scored.slice(0, Math.max(1, limit));
}

function offsetFromPlayer(worldPt, playerPos) {
  if (!worldPt || !playerPos) return null;
  if (!Number.isFinite(Number(worldPt.x)) || !Number.isFinite(Number(worldPt.z))) return null;
  if (!Number.isFinite(Number(playerPos.x)) || !Number.isFinite(Number(playerPos.z))) return null;
  const dx = Number(worldPt.x) - Number(playerPos.x);
  const dz = Number(worldPt.z) - Number(playerPos.z);
  const distance = Math.hypot(dx, dz);
  const bearingDeg = (Math.atan2(dx, -dz) * 180) / Math.PI;
  return {
    dx: roundN(dx, 2),
    dz: roundN(dz, 2),
    distance: roundN(distance, 2),
    bearingDeg: roundN((bearingDeg + 360) % 360, 1),
  };
}

/** Suggest likely repo source files for an agent investigating this snapshot. */
export function suggestCodePointers(snapshot) {
  const ptrs = new Set();
  const mode = snapshot?.mode;
  const screen = snapshot?.ui?.activeScreen;
  const runKind = snapshot?.run?.kind;
  if (mode === 'flight') {
    ptrs.add('src/render/renderer.js');
    ptrs.add('src/ui/hud.js');
    ptrs.add('src/systems/flightV3.js');
  }
  if (snapshot?.sector?.id) {
    ptrs.add('src/data/sectors.js');
    ptrs.add('src/data/authoredPlaces.js');
    ptrs.add('src/world/presentationSources.js');
  }
  if (snapshot?.ui?.docked || screen === 'station') {
    ptrs.add('src/ui/station/stationScreen.js');
    ptrs.add('src/ui/station/stationApp.js');
  }
  if (screen === 'galaxyMap') {
    ptrs.add('src/ui/chart/chartScreen.js');
  } else if (screen === 'pause') {
    ptrs.add('src/ui/screens/pause.js');
  } else if (screen === 'ship') {
    ptrs.add('src/ui/ship/shipScreen.js');
  } else if (screen === 'drill') {
    ptrs.add('src/ui/asteroid/asteroidScreen.js');
  }
  if (runKind === 'survival' || snapshot?.run?.arenaId) {
    ptrs.add('src/systems/survivalRun.js');
    ptrs.add('src/data/swarmMode.js');
  }
  if (Array.isArray(snapshot?.recentErrors) && snapshot.recentErrors.length) {
    ptrs.add('src/core/errorBoundary.js');
  }
  if (snapshot?.ui?.fieldBuildActive) {
    ptrs.add('src/ui/fieldBuild/fieldBuildMode.js');
  }
  return [...ptrs];
}

function serializeSectorFeature(item, kind) {
  if (!item) return null;
  const p = item.pos || (Number.isFinite(Number(item.x)) && Number.isFinite(Number(item.z)) ? item : null);
  return {
    kind,
    id: item.id || item.stationId || item.targetSectorId || null,
    name: item.name || item.label || item.defId || null,
    pos: p ? { x: roundN(p.x, 1), z: roundN(p.z, 1) } : null,
  };
}

/** Collect a read-only, bounded snapshot of game, camera, world, and recent log state. */
export function collectAgentTelemetrySnapshot(ctx, extras = {}) {
  const state = ctx && ctx.state ? ctx.state : null;
  const helpers = ctx && ctx.helpers ? ctx.helpers : null;
  const win = extras.window || (typeof globalThis.window !== 'undefined' ? globalThis.window : null);
  const width = Math.max(1, Number(extras.viewport?.width ?? win?.innerWidth) || 1280);
  const height = Math.max(1, Number(extras.viewport?.height ?? win?.innerHeight) || 720);
  const dpr = roundN(extras.viewport?.dpr ?? win?.devicePixelRatio ?? 1, 2) || 1;
  const viewport = { width: Math.round(width), height: Math.round(height), dpr };

  const playerEnt = state?.entities?.get?.(state.playerId) || null;
  const playerPos = playerEnt?.pos
    ? { x: roundN(playerEnt.pos.x, 2), y: roundN(playerEnt.pos.y || 0, 2), z: roundN(playerEnt.pos.z, 2) }
    : null;

  const entitiesSnapshot = [];
  if (state?.entities && typeof state.entities.values === 'function') {
    for (const ent of state.entities.values()) {
      if (!ent || !ent.pos) continue;
      const pos = { x: roundN(ent.pos.x, 2), z: roundN(ent.pos.z, 2) };
      const distPlayer = playerPos ? Math.hypot(ent.pos.x - playerPos.x, ent.pos.z - playerPos.z) : 0;
      const screen = projectWorldToScreenSafe(ent.pos, helpers);
      if (ent.id !== state.playerId && (!screen || !screen.onScreen) && distPlayer > 3500) continue;
      entitiesSnapshot.push({
        id: ent.id,
        type: ent.type || null,
        name: ent.name || ent.data?.name || null,
        defId: ent.defId || ent.data?.defId || null,
        factionId: ent.factionId || ent.data?.factionId || null,
        pos,
        vel: ent.vel ? { x: roundN(ent.vel.x, 2), z: roundN(ent.vel.z, 2) } : null,
        radius: ent.radius != null ? roundN(ent.radius, 1) : null,
        hp: ent.hp != null ? roundN(ent.hp, 1) : null,
        maxHp: ent.maxHp != null ? roundN(ent.maxHp, 1) : null,
        aiState: ent.data?.aiState || ent.ai?.state || null,
        screen,
        distanceFromPlayer: roundN(distPlayer, 1),
      });
    }
    entitiesSnapshot.sort((a, b) => (a.distanceFromPlayer ?? 0) - (b.distanceFromPlayer ?? 0));
  }

  const stack = Array.isArray(state?.ui?.screenStack) ? state.ui.screenStack.slice() : [];
  const activeScreen = stack.length ? stack[stack.length - 1] : null;
  const activeSector = state?.world?.activeSector || null;
  const sectorId = state?.world?.currentSectorId || null;
  const sectorMeta = sectorId && state?.world?.sectors ? state.world.sectors[sectorId] : null;

  const camObj = state?.camera?.obj || null;
  const cameraCorners = {
    center: projectScreenPointToWorld(width * 0.5, height * 0.5, viewport, helpers),
    topLeft: projectScreenPointToWorld(0, 0, viewport, helpers),
    topRight: projectScreenPointToWorld(width, 0, viewport, helpers),
    bottomLeft: projectScreenPointToWorld(0, height, viewport, helpers),
    bottomRight: projectScreenPointToWorld(width, height, viewport, helpers),
  };

  const telemetryRing = safeCall(() => ctx?.telemetry?.getRecentEvents?.(60), []) || [];
  const passiveBusEvents = Array.isArray(extras.passiveEvents) ? extras.passiveEvents : [];
  const combinedEvents = [...telemetryRing, ...passiveBusEvents]
    .slice(-80)
    .map((ev) => ({
      simTime: roundN(ev?.simTime, 3),
      atMs: ev?.atMs ?? null,
      type: ev?.type || 'unknown',
      data: compactPayload(ev?.data),
    }));

  const witnessHandle = extras.witness || win?.__SF_WITNESS__ || null;
  const recentWitness = witnessHandle ? {
    verdict: safeCall(() => witnessHandle.verdict?.(), null),
    samples: safeCall(() => (witnessHandle.recent?.() || []).slice(-15), []),
    camera: safeCall(() => witnessHandle.cameraSnapshot?.(), null),
  } : null;

  const speed = playerEnt?.vel ? Math.hypot(Number(playerEnt.vel.x) || 0, Number(playerEnt.vel.z) || 0) : null;
  const snapshot = {
    schema: 'spaceface.agentFeedback.v1',
    capturedAt: new Date().toISOString(),
    viewport,
    mode: state?.mode || null,
    sim: {
      tick: state?.tick ?? null,
      simTime: roundN(state?.simTime, 3),
      days: state?.days ?? null,
      simLane: ctx?.simLane || null,
      timeScaleBeforeFreeze: extras.timeScaleBeforeFreeze ?? state?.timeScale ?? null,
      timeEffectRequests: safeCall(() => readTimeEffectsRequests(state), {}),
    },
    run: state?.run ? {
      kind: state.run.kind || null,
      phase: state.run.phase || null,
      arenaId: state.run.arenaId || null,
      wave: state.run.wave ?? null,
      score: state.run.score ?? null,
    } : null,
    ui: {
      screenStack: stack,
      activeScreen,
      docked: state?.ui?.docked === true,
      dockedStationId: state?.ui?.dockedStationId || null,
      fieldBuildActive: state?.ui?.fieldBuildActive === true,
      cargoPanelOpen: state?.ui?.cargoPanelOpen === true,
      commsBacklogOpen: state?.ui?.commsBacklogOpen === true,
      pointerScreen: state?.input?.pointerScreen ? { ...state.input.pointerScreen } : null,
    },
    sector: {
      id: sectorId,
      name: sectorMeta?.name || sectorMeta?.title || null,
      coordinateSchema: state?.world?.coordinateSchema || null,
      frameOrigin: state?.world?.frameOrigin ? { x: roundN(state.world.frameOrigin.x, 1), z: roundN(state.world.frameOrigin.z, 1) } : null,
      entryPoint: state?.world?.entryPoint ? { x: roundN(state.world.entryPoint.x, 1), z: roundN(state.world.entryPoint.z, 1) } : null,
      bounds: state?.bounds ? {
        radius: state.bounds.radius ?? null,
        hardRadius: state.bounds.hardRadius ?? null,
        center: state.bounds.center ? { x: roundN(state.bounds.center.x, 1), z: roundN(state.bounds.center.z, 1) } : null,
      } : null,
      featureCounts: activeSector ? {
        stations: activeSector.stations?.length || 0,
        gates: activeSector.gates?.length || 0,
        fields: activeSector.fields?.length || 0,
        hazards: activeSector.hazards?.length || 0,
        pois: activeSector.pois?.length || 0,
      } : null,
      stations: (activeSector?.stations || []).slice(0, 12).map((s) => serializeSectorFeature(s, 'station')).filter(Boolean),
      gates: (activeSector?.gates || []).slice(0, 12).map((g) => serializeSectorFeature(g, 'gate')).filter(Boolean),
      fields: (activeSector?.fields || []).slice(0, 12).map((f) => serializeSectorFeature(f, 'field')).filter(Boolean),
      pois: (activeSector?.pois || []).slice(0, 16).map((p) => serializeSectorFeature(p, 'poi')).filter(Boolean),
    },
    camera: {
      position: camObj?.position ? {
        x: roundN(camObj.position.x, 2),
        y: roundN(camObj.position.y, 2),
        z: roundN(camObj.position.z, 2),
      } : null,
      tilt: roundN(state?.camera?.tilt, 2),
      zoom: roundN(state?.camera?.zoom, 2),
      fov: roundN(camObj?.fov ?? state?.settings?.video?.fov, 1),
      steeringView: state?.settings?.gameplay?.steeringView || null,
      viewportWorldCorners: cameraCorners,
    },
    player: {
      entityId: state?.playerId ?? null,
      defId: playerEnt?.defId || playerEnt?.data?.defId || null,
      name: playerEnt?.name || null,
      pos: playerPos,
      vel: playerEnt?.vel ? { x: roundN(playerEnt.vel.x, 2), z: roundN(playerEnt.vel.z, 2) } : null,
      speed: roundN(speed, 2),
      rot: roundN(playerEnt?.rot, 3),
      hp: roundN(playerEnt?.hp, 1),
      maxHp: roundN(playerEnt?.maxHp, 1),
      shield: roundN(playerEnt?.shield, 1),
      maxShield: roundN(playerEnt?.maxShield, 1),
      energy: roundN(playerEnt?.energy, 1),
      heat: roundN(playerEnt?.heat, 2),
      fuel: roundN(state?.fuel?.current, 1),
      credits: state?.player?.credits ?? null,
      bounty: state?.player?.bounty ?? null,
      wantedHeat: roundN(state?.player?.heat, 3),
      targetId: state?.player?.targetId ?? null,
      miningTargetId: state?.player?.miningTargetId ?? null,
      tether: state?.player?.tether ? {
        active: state.player.tether.active === true,
        targetId: state.player.tether.targetId ?? null,
      } : null,
      flightMode: state?.flight?.mode || null,
      controlScheme: state?.settings?.gameplay?.controlScheme || null,
      activeMissions: (state?.missions?.active || []).slice(0, 6).map((m) => ({
        id: m?.id ?? m?.missionId ?? null,
        type: m?.type || null,
        title: m?.title || m?.name || null,
        progress: m?.objectiveProgress ?? null,
        target: m?.objectiveTarget ?? null,
      })),
      scenario: state?.scenario?.active ? {
        id: state.scenario.active.id || state.scenario.active.scenarioId || null,
        enteredBeatIds: (state.scenario.enteredBeatIds || []).slice(-8),
      } : null,
    },
    visibleEntities: entitiesSnapshot.slice(0, MAX_VISIBLE_ENTITIES),
    recentEvents: combinedEvents,
    recentWitness,
    recentErrors: safeCall(() => recentRuntimeErrors(), []),
    recentConsole: Array.isArray(extras.recentConsole) ? extras.recentConsole.slice(-MAX_CONSOLE_ENTRIES) : [],
    diagnosticsReport: safeCall(() => buildDiagnosticsReport(state), null),
  };

  snapshot._rawActiveSector = activeSector;
  snapshot._allEntities = entitiesSnapshot;
  snapshot.codePointers = suggestCodePointers(snapshot);
  return snapshot;
}

/** Attach world coordinates, player offset, and nearest entities/landmarks to every annotation. */
export function enrichAnnotationsWithWorld(annotations, snapshot, helpers) {
  const viewport = snapshot?.viewport || { width: 1280, height: 720 };
  const playerPos = snapshot?.player?.pos || null;
  const entities = snapshot?._allEntities || snapshot?.visibleEntities || [];
  const activeSector = snapshot?._rawActiveSector || snapshot?.sector || null;

  const rawNotes = Array.isArray(annotations?.notes) ? annotations.notes : [];
  const notes = rawNotes
    .filter((n) => n && String(n.text || '').trim().length > 0)
    .map((n, idx) => {
      const x = roundN(n.x, 1) ?? 0;
      const y = roundN(n.y, 1) ?? 0;
      const world = projectScreenPointToWorld(x, y, viewport, helpers);
      return {
        index: idx + 1,
        text: String(n.text || '').trim(),
        x,
        y,
        nx: roundN(x / Math.max(1, viewport.width), 4),
        ny: roundN(y / Math.max(1, viewport.height), 4),
        world,
        fromPlayer: offsetFromPlayer(world, playerPos),
        nearestEntities: findNearestEntitiesForPoint(world, { x, y }, entities, 5),
        nearestFeatures: findNearestSectorFeatures(world, activeSector, 4),
      };
    });

  const rawStrokes = Array.isArray(annotations?.strokes) ? annotations.strokes : [];
  const strokes = rawStrokes
    .filter((s) => s && Array.isArray(s.points) && s.points.length > 0)
    .map((s, idx) => {
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      let sumX = 0;
      let sumY = 0;
      for (const pt of s.points) {
        const px = Number(pt.x) || 0;
        const py = Number(pt.y) || 0;
        if (px < minX) minX = px;
        if (py < minY) minY = py;
        if (px > maxX) maxX = px;
        if (py > maxY) maxY = py;
        sumX += px;
        sumY += py;
      }
      const cx = sumX / s.points.length;
      const cy = sumY / s.points.length;
      const centerWorld = projectScreenPointToWorld(cx, cy, viewport, helpers);
      const stride = Math.max(1, Math.ceil(s.points.length / 24));
      const sampled = [];
      for (let i = 0; i < s.points.length; i += stride) {
        const pt = s.points[i];
        sampled.push({ x: roundN(pt.x, 1), y: roundN(pt.y, 1) });
      }
      const lastPt = s.points[s.points.length - 1];
      if (sampled.length && (sampled[sampled.length - 1].x !== roundN(lastPt.x, 1) || sampled[sampled.length - 1].y !== roundN(lastPt.y, 1))) {
        sampled.push({ x: roundN(lastPt.x, 1), y: roundN(lastPt.y, 1) });
      }
      return {
        index: idx + 1,
        color: s.color || '#ff2e3b',
        pointCount: s.points.length,
        centerScreen: { x: roundN(cx, 1), y: roundN(cy, 1) },
        bboxScreen: {
          minX: roundN(minX, 1),
          minY: roundN(minY, 1),
          maxX: roundN(maxX, 1),
          maxY: roundN(maxY, 1),
        },
        centerWorld,
        fromPlayer: offsetFromPlayer(centerWorld, playerPos),
        nearestEntities: findNearestEntitiesForPoint(centerWorld, { x: cx, y: cy }, entities, 5),
        nearestFeatures: findNearestSectorFeatures(centerWorld, activeSector, 4),
        points: sampled,
      };
    });

  return { notes, strokes };
}

function stripTransientSnapshotFields(snapshot) {
  if (!snapshot || typeof snapshot !== 'object') return snapshot;
  const copy = { ...snapshot };
  delete copy._rawActiveSector;
  delete copy._allEntities;
  return copy;
}

function ensureStyles(doc) {
  if (!doc || !doc.head) return null;
  let style = doc.getElementById(STYLE_ID);
  if (style) return style;
  style = doc.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
    .sf-af-trigger {
      position: fixed;
      top: 8px;
      right: 8px;
      z-index: 99990;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      height: 26px;
      padding: 0 9px;
      border-radius: 999px;
      border: 1px solid rgba(255, 76, 88, 0.45);
      background: rgba(11, 18, 32, 0.78);
      color: #d3e6ff;
      font: 600 12px/1 var(--dp-face-read, 'Instrument Sans', 'SpaceFace Symbols', system-ui, sans-serif);
      letter-spacing: 0.03em;
      cursor: pointer;
      opacity: 0.42;
      transition: opacity 120ms ease, transform 120ms ease, border-color 120ms ease;
      user-select: none;
      backdrop-filter: blur(4px);
    }
    .sf-af-trigger:hover {
      opacity: 1;
      border-color: rgba(255, 76, 88, 0.9);
      transform: translateY(-0.5px);
    }
    .sf-af-trigger-dot {
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: #ff2e3b;
      box-shadow: 0 0 6px rgba(255, 46, 59, 0.85);
      flex-shrink: 0;
    }
    .sf-af-trigger-kbd {
      padding: 1px 5px;
      border-radius: 4px;
      background: rgba(255, 255, 255, 0.09);
      color: #84a0c8;
      font: 600 12px/1.2 var(--dp-face-code, 'Spline Sans Mono', 'SpaceFace Symbols', ui-monospace, Consolas, monospace);
    }
    .sf-af-overlay {
      position: fixed;
      inset: 0;
      z-index: 99995;
      visibility: visible;
      opacity: 1;
      background: #05070d;
      overflow: hidden;
      user-select: none;
      font-family: var(--dp-face-read, 'Instrument Sans', 'SpaceFace Symbols', system-ui, sans-serif);
      box-shadow: inset 0 0 0 2px rgba(255, 46, 59, 0.78);
    }
    .sf-af-canvas-base,
    .sf-af-canvas-draw {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      display: block;
    }
    .sf-af-canvas-base { z-index: 0; }
    .sf-af-canvas-draw { z-index: 1; }
    .sf-af-canvas-draw[data-tool="draw"] { cursor: crosshair; }
    .sf-af-canvas-draw[data-tool="text"] { cursor: cell; }
    .sf-af-notes-layer {
      position: absolute;
      inset: 0;
      z-index: 2;
      visibility: visible;
      opacity: 1;
      pointer-events: none;
    }
    .sf-af-banner {
      position: fixed;
      top: 10px;
      left: 50%;
      transform: translateX(-50%);
      z-index: 99997;
      display: inline-flex;
      align-items: center;
      gap: 8px;
      padding: 5px 10px;
      border-radius: 8px;
      border: 1px solid rgba(255, 46, 59, 0.5);
      background: rgba(8, 13, 24, 0.92);
      color: #d3e6ff;
      font-size: 12px;
      box-shadow: 0 8px 28px rgba(0, 0, 0, 0.55);
      backdrop-filter: blur(8px);
    }
    .sf-af-frozen-pill {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 2px 7px;
      border-radius: 999px;
      background: rgba(255, 46, 59, 0.16);
      color: #ff8c94;
      font: 700 12px/1.2 var(--dp-face-code, 'Spline Sans Mono', 'SpaceFace Symbols', ui-monospace, Consolas, monospace);
      letter-spacing: 0.06em;
      text-transform: uppercase;
    }
    .sf-af-kind-group {
      display: inline-flex;
      border-radius: 6px;
      border: 1px solid rgba(255, 255, 255, 0.12);
      overflow: hidden;
    }
    .sf-af-kind-btn {
      border: 0;
      background: transparent;
      color: #84a0c8;
      padding: 4px 8px;
      font: 600 12px/1 var(--dp-face-read, 'Instrument Sans', 'SpaceFace Symbols', system-ui, sans-serif);
      cursor: pointer;
    }
    .sf-af-kind-btn.is-active {
      background: rgba(57, 208, 255, 0.2);
      color: #d3e6ff;
    }
    .sf-af-summary {
      width: 240px;
      height: 24px;
      padding: 0 8px;
      border-radius: 5px;
      border: 1px solid rgba(255, 255, 255, 0.14);
      background: rgba(17, 29, 48, 0.9);
      color: #d3e6ff;
      font: 400 12px/1 var(--dp-face-read, 'Instrument Sans', 'SpaceFace Symbols', system-ui, sans-serif);
      outline: none;
    }
    .sf-af-summary:focus {
      border-color: #39d0ff;
    }
    .sf-af-rail {
      position: fixed;
      left: 12px;
      top: 50%;
      transform: translateY(-50%);
      z-index: 99997;
      display: flex;
      flex-direction: column;
      gap: 6px;
      width: 92px;
      padding: 8px;
      border-radius: 10px;
      border: 1px solid rgba(29, 51, 80, 0.95);
      background: rgba(8, 13, 24, 0.94);
      box-shadow: 0 12px 32px rgba(0, 0, 0, 0.6);
      backdrop-filter: blur(10px);
    }
    .sf-af-rail-title {
      font: 700 12px/1.2 var(--dp-face-code, 'Spline Sans Mono', 'SpaceFace Symbols', ui-monospace, Consolas, monospace);
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: #84a0c8;
      text-align: center;
      margin-bottom: 2px;
    }
    .sf-af-toggle {
      display: flex;
      flex-direction: column;
      gap: 4px;
      padding: 3px;
      border-radius: 8px;
      background: rgba(17, 29, 48, 0.9);
      border: 1px solid rgba(43, 74, 114, 0.55);
    }
    .sf-af-tool-btn,
    .sf-af-act-btn {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      width: 100%;
      padding: 7px 8px;
      border-radius: 6px;
      border: 1px solid transparent;
      background: transparent;
      color: #b7cde8;
      font: 600 12px/1 var(--dp-face-read, 'Instrument Sans', 'SpaceFace Symbols', system-ui, sans-serif);
      cursor: pointer;
      text-align: left;
    }
    .sf-af-tool-btn:hover,
    .sf-af-act-btn:hover {
      background: rgba(255, 255, 255, 0.06);
      color: #ffffff;
    }
    .sf-af-tool-btn.is-active {
      background: rgba(255, 46, 59, 0.22);
      border-color: rgba(255, 46, 59, 0.8);
      color: #ffffff;
    }
    .sf-af-tool-btn.is-active[data-tool="text"] {
      background: rgba(57, 208, 255, 0.2);
      border-color: rgba(57, 208, 255, 0.78);
    }
    .sf-af-sep {
      height: 1px;
      background: rgba(43, 74, 114, 0.6);
      margin: 2px 0;
    }
    .sf-af-act-btn.is-save {
      justify-content: center;
      background: #ff2e3b;
      color: #ffffff;
      font-weight: 700;
    }
    .sf-af-act-btn.is-save:hover {
      background: #ff4753;
    }
    .sf-af-act-btn.is-cancel {
      justify-content: center;
      border-color: rgba(132, 160, 200, 0.3);
      color: #84a0c8;
    }
    .sf-af-hint {
      font: 500 12px/1.3 var(--dp-face-code, 'Spline Sans Mono', 'SpaceFace Symbols', ui-monospace, Consolas, monospace);
      color: #5a7aa0;
      text-align: center;
      margin-top: 2px;
    }
    .sf-af-note {
      position: absolute;
      pointer-events: auto;
      visibility: visible;
      opacity: 1;
      min-width: 190px;
      max-width: 280px;
      border-radius: 8px;
      border: 1px solid rgba(255, 46, 59, 0.85);
      background: rgba(8, 13, 24, 0.94);
      box-shadow: 0 10px 26px rgba(0, 0, 0, 0.65);
      overflow: hidden;
      transform: translate(10px, -10px);
    }
    .sf-af-note-pin {
      position: absolute;
      pointer-events: none;
      width: 12px;
      height: 12px;
      border-radius: 50%;
      background: #ff2e3b;
      border: 2px solid #ffffff;
      box-shadow: 0 0 0 2px rgba(0, 0, 0, 0.8);
      transform: translate(-50%, -50%);
    }
    .sf-af-note-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 4px 7px;
      background: rgba(255, 46, 59, 0.16);
      border-bottom: 1px solid rgba(255, 46, 59, 0.32);
      cursor: move;
      font: 700 12px/1 var(--dp-face-code, 'Spline Sans Mono', 'SpaceFace Symbols', ui-monospace, Consolas, monospace);
      color: #ff8c94;
    }
    .sf-af-note-del {
      border: 0;
      background: transparent;
      color: #d3e6ff;
      cursor: pointer;
      font-size: 14px;
      line-height: 1;
      padding: 0 3px;
    }
    .sf-af-note-input {
      display: block;
      visibility: visible;
      opacity: 1;
      width: 100%;
      box-sizing: border-box;
      min-height: 54px;
      padding: 6px 8px;
      border: 0;
      background: transparent;
      color: #f3f7ff;
      font: 500 12px/1.35 var(--dp-face-read, 'Instrument Sans', 'SpaceFace Symbols', system-ui, sans-serif);
      resize: both;
      outline: none;
    }
    .sf-af-toast {
      position: fixed;
      right: 14px;
      bottom: 16px;
      z-index: 99998;
      display: flex;
      align-items: center;
      gap: 10px;
      max-width: 460px;
      padding: 10px 12px;
      border-radius: 8px;
      border: 1px solid rgba(122, 247, 208, 0.55);
      background: rgba(11, 18, 32, 0.96);
      color: #d3e6ff;
      font: 500 12px/1.35 var(--dp-face-read, 'Instrument Sans', 'SpaceFace Symbols', system-ui, sans-serif);
      box-shadow: 0 12px 30px rgba(0, 0, 0, 0.65);
    }
    .sf-af-toast-path {
      display: block;
      margin-top: 2px;
      color: #7af7d0;
      font: 500 12px/1.3 var(--dp-face-code, 'Spline Sans Mono', 'SpaceFace Symbols', ui-monospace, Consolas, monospace);
      word-break: break-all;
    }
    .sf-af-toast-btn {
      flex-shrink: 0;
      padding: 5px 9px;
      border-radius: 5px;
      border: 1px solid rgba(57, 208, 255, 0.5);
      background: rgba(57, 208, 255, 0.14);
      color: #d3e6ff;
      font: 600 12px/1 var(--dp-face-read, 'Instrument Sans', 'SpaceFace Symbols', system-ui, sans-serif);
      cursor: pointer;
    }
    .sf-af-toast-btn:hover {
      background: rgba(57, 208, 255, 0.28);
    }
    .sf-af-toast-close {
      flex-shrink: 0;
      border: 0;
      background: transparent;
      color: #84a0c8;
      font-size: 16px;
      line-height: 1;
      cursor: pointer;
      padding: 0 2px;
    }
  `;
  doc.head.appendChild(style);
  return style;
}

function drawRedStroke(ctx2d, points) {
  if (!ctx2d || !Array.isArray(points) || points.length === 0) return;
  ctx2d.save();
  ctx2d.lineCap = 'round';
  ctx2d.lineJoin = 'round';
  const tracePath = () => {
    ctx2d.beginPath();
    if (points.length === 1) {
      ctx2d.arc(points[0].x, points[0].y, 2, 0, Math.PI * 2);
      return;
    }
    ctx2d.moveTo(points[0].x, points[0].y);
    for (let i = 1; i < points.length - 1; i += 1) {
      const mx = (points[i].x + points[i + 1].x) * 0.5;
      const my = (points[i].y + points[i + 1].y) * 0.5;
      ctx2d.quadraticCurveTo(points[i].x, points[i].y, mx, my);
    }
    const last = points[points.length - 1];
    ctx2d.lineTo(last.x, last.y);
  };
  ctx2d.strokeStyle = 'rgba(0, 0, 0, 0.72)';
  ctx2d.lineWidth = 7;
  tracePath();
  ctx2d.stroke();
  ctx2d.strokeStyle = '#ff2e3b';
  ctx2d.lineWidth = 4;
  tracePath();
  ctx2d.stroke();
  ctx2d.restore();
}

function wrapTextLines(ctx2d, text, maxWidth) {
  const out = [];
  for (const para of String(text || '').split(/\r?\n/)) {
    const words = para.split(/\s+/).filter(Boolean);
    if (!words.length) {
      out.push('');
      continue;
    }
    let line = words[0];
    for (let i = 1; i < words.length; i += 1) {
      const next = `${line} ${words[i]}`;
      if (ctx2d.measureText(next).width <= maxWidth) line = next;
      else {
        out.push(line);
        line = words[i];
      }
    }
    out.push(line);
  }
  return out;
}

function drawNoteCalloutOnCanvas(ctx2d, note, index, canvasWidth, canvasHeight) {
  const text = String(note?.text || '').trim();
  if (!text) return;
  const px = Number(note.x) || 0;
  const py = Number(note.y) || 0;

  ctx2d.save();
  // Red pin dot at exact point
  ctx2d.beginPath();
  ctx2d.arc(px, py, 6, 0, Math.PI * 2);
  ctx2d.fillStyle = '#ff2e3b';
  ctx2d.fill();
  ctx2d.lineWidth = 2;
  ctx2d.strokeStyle = '#ffffff';
  ctx2d.stroke();

  ctx2d.font = canvasFont('600', 13, 'read');
  const maxCardW = 280;
  const padX = 10;
  const lines = wrapTextLines(ctx2d, `#${index}: ${text}`, maxCardW - padX * 2);
  const lineH = 17;
  const contentW = lines.reduce((m, l) => Math.max(m, ctx2d.measureText(l).width), 80);
  const cardW = Math.min(maxCardW, Math.ceil(contentW + padX * 2));
  const cardH = lines.length * lineH + 14;

  let cardX = px + 12;
  let cardY = py - 10;
  if (cardX + cardW > canvasWidth - 8) cardX = Math.max(8, px - cardW - 12);
  if (cardY + cardH > canvasHeight - 8) cardY = Math.max(8, canvasHeight - cardH - 8);
  if (cardY < 8) cardY = 8;

  ctx2d.fillStyle = 'rgba(8, 13, 24, 0.93)';
  ctx2d.strokeStyle = '#ff2e3b';
  ctx2d.lineWidth = 2;
  ctx2d.beginPath();
  if (typeof ctx2d.roundRect === 'function') ctx2d.roundRect(cardX, cardY, cardW, cardH, 7);
  else ctx2d.rect(cardX, cardY, cardW, cardH);
  ctx2d.fill();
  ctx2d.stroke();

  ctx2d.fillStyle = '#f3f7ff';
  ctx2d.textBaseline = 'top';
  for (let i = 0; i < lines.length; i += 1) {
    ctx2d.fillText(lines[i], cardX + padX, cardY + 7 + i * lineH);
  }
  ctx2d.restore();
}

function loadImageDataUrl(dataUrl) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to decode screenshot image'));
    img.src = dataUrl;
  });
}

async function captureBaseFrameDataUrl(ctx, doc, win, width, height) {
  // 1. Electron desktop path: native webContents.capturePage() captures WebGL + HUD + all DOM screens.
  try {
    const resp = await fetch('/__agent_feedback/capture', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    if (resp.ok) {
      const json = await resp.json();
      if (json && json.ok && typeof json.dataUrl === 'string' && json.dataUrl.startsWith('data:image/png')) {
        return { dataUrl: json.dataUrl, source: json.source || 'electron-capturePage' };
      }
    }
  } catch { /* fall through to browser canvas composite */ }

  // 2. Browser dev fallback: force a fresh draw on the WebGL renderer and composite visible canvases.
  const rendererSys = ctx?.registry?.get?.('renderer');
  try { rendererSys?.drawPreparedFrame?.(); } catch { /* best-effort */ }

  const offscreen = doc.createElement('canvas');
  offscreen.width = Math.max(1, Math.round(width));
  offscreen.height = Math.max(1, Math.round(height));
  const outCtx = offscreen.getContext('2d');
  outCtx.fillStyle = '#05070d';
  outCtx.fillRect(0, 0, offscreen.width, offscreen.height);

  const canvases = Array.from(doc.querySelectorAll('canvas'));
  for (const c of canvases) {
    if (!c || c === offscreen || c.classList.contains('sf-af-canvas-base') || c.classList.contains('sf-af-canvas-draw')) continue;
    const style = win?.getComputedStyle?.(c);
    if (style && (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0)) continue;
    const rect = c.getBoundingClientRect();
    if (!(rect.width > 0 && rect.height > 0)) continue;
    try {
      outCtx.drawImage(c, rect.left, rect.top, rect.width, rect.height);
    } catch { /* ignore unreadable canvas */ }
  }
  return { dataUrl: offscreen.toDataURL('image/png'), source: 'browser-canvas-composite' };
}

function triggerBrowserDownload(doc, filename, dataUrlOrText, isJson = false) {
  if (!doc || typeof doc.createElement !== 'function') return;
  const a = doc.createElement('a');
  a.download = filename;
  if (isJson) {
    const blob = new Blob([dataUrlOrText], { type: 'application/json' });
    a.href = URL.createObjectURL(blob);
  } else {
    a.href = dataUrlOrText;
  }
  doc.body.appendChild(a);
  a.click();
  a.remove();
  if (isJson) setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

/**
 * Mount the dev-only freeze-frame annotator button, global backquote hotkey, and passive log ring.
 * Returns `{ open, close, dispose, isOpen }`.
 */
export function mountAgentFeedback(ctx) {
  const doc = typeof document !== 'undefined' ? document : null;
  const win = typeof window !== 'undefined' ? window : null;
  if (!doc || !win || !ctx || !ctx.state) return null;

  const { state, bus } = ctx;
  const timeEffects = ctx.timeEffects || createTimeEffects(state);
  ensureStyles(doc);

  // Bounded passive event + console ring covering the last few seconds of context.
  const passiveEvents = [];
  const recentConsole = [];
  const pushPassiveEvent = (type, data) => {
    passiveEvents.push({
      simTime: roundN(state?.simTime, 3),
      atMs: Math.round(win.performance?.now?.() || Date.now()),
      type,
      data,
    });
    if (passiveEvents.length > MAX_PASSIVE_EVENTS) passiveEvents.shift();
  };
  const pushConsole = (level, args) => {
    const text = Array.from(args || [])
      .map((a) => (typeof a === 'string' ? a : safeCall(() => JSON.stringify(a), String(a))))
      .join(' ')
      .slice(0, 300);
    recentConsole.push({ at: new Date().toISOString(), level, text });
    if (recentConsole.length > MAX_CONSOLE_ENTRIES) recentConsole.shift();
  };

  const busTaps = [];
  const TAPPED_EVENTS = [
    'flight:modeChanged', 'combat:damage', 'entity:killed', 'player:death',
    'tether:attached', 'tether:broken', 'dock:docked', 'dock:undocked',
    'jump:arrive', 'mission:accepted', 'mission:completed', 'mission:failed',
    'save:error', 'toast', 'alert', 'ui:openScreen', 'ui:closeScreen',
  ];
  if (bus && typeof bus.on === 'function') {
    for (const evt of TAPPED_EVENTS) {
      busTaps.push(bus.on(evt, (payload) => pushPassiveEvent(evt, payload)));
    }
  }

  const origError = console.error;
  const origWarn = console.warn;
  console.error = (...args) => {
    pushConsole('error', args);
    return origError.apply(console, args);
  };
  console.warn = (...args) => {
    pushConsole('warn', args);
    return origWarn.apply(console, args);
  };
  const onWinError = (ev) => pushConsole('window-error', [ev?.message || 'error']);
  const onUnhandledRejection = (ev) => pushConsole('unhandled-rejection', [ev?.reason?.message || String(ev?.reason || '')]);
  win.addEventListener('error', onWinError);
  win.addEventListener('unhandledrejection', onUnhandledRejection);

  // Subtle out-of-the-way trigger pill in top-right corner.
  const triggerBtn = doc.createElement('button');
  triggerBtn.type = 'button';
  triggerBtn.className = 'sf-af-trigger';
  triggerBtn.tabIndex = -1;
  triggerBtn.title = `Freeze & annotate frame for agents (Hotkey: ${AGENT_FEEDBACK_HOTKEY.label})`;
  triggerBtn.innerHTML = `<span class="sf-af-trigger-dot"></span><span>Mark</span><span class="sf-af-trigger-kbd">${AGENT_FEEDBACK_HOTKEY.label}</span>`;
  triggerBtn.addEventListener('mousedown', (ev) => ev.preventDefault());
  triggerBtn.addEventListener('click', (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    open();
  });
  // The pill is opt-in (localStorage sf.markPill = '1' or ?markPill in the URL): the backquote hotkey always works,
  // but a developer badge must not sit on every screen of a build someone is playing in front of people.
  let showPill = false;
  try {
    showPill = win.localStorage?.getItem?.('sf.markPill') === '1' || /[?&]markPill/.test(win.location?.search || '');
  } catch { showPill = false; }
  if (!showPill) triggerBtn.style.display = 'none';
  doc.body.appendChild(triggerBtn);

  let overlayEl = null;
  let activeToastEl = null;
  let toastTimer = null;
  let isCapturing = false;
  let hadModalClass = false;
  let activeKeyGuard = null;
  let activeWheelGuard = null;

  function showToast(info) {
    if (activeToastEl) {
      activeToastEl.remove();
      activeToastEl = null;
    }
    if (toastTimer) {
      clearTimeout(toastTimer);
      toastTimer = null;
    }
    const toast = doc.createElement('div');
    toast.className = 'sf-af-toast';
    const briefPath = info?.briefPath || 'agent-feedback/latest.md';
    const relDir = info?.relDir || 'agent-feedback';

    const body = doc.createElement('div');
    const title = doc.createElement('strong');
    title.textContent = info?.downloaded ? 'Downloaded annotated frame + telemetry' : 'Saved feedback packet for agents';
    const pathSpan = doc.createElement('span');
    pathSpan.className = 'sf-af-toast-path';
    pathSpan.textContent = info?.downloaded ? (info.filename || 'agent-feedback') : briefPath;
    body.append(title, pathSpan);

    const copyBtn = doc.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'sf-af-toast-btn';
    copyBtn.textContent = 'Copy path';
    copyBtn.addEventListener('click', async () => {
      const ok = await copyTextToClipboard(briefPath, { document: doc, navigator: win.navigator });
      copyBtn.textContent = ok ? 'Copied!' : relDir;
      setTimeout(() => { if (copyBtn.isConnected) copyBtn.textContent = 'Copy path'; }, 1600);
    });

    const closeBtn = doc.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'sf-af-toast-close';
    closeBtn.setAttribute('aria-label', 'Dismiss');
    closeBtn.textContent = '×';
    closeBtn.addEventListener('click', () => {
      toast.remove();
      if (activeToastEl === toast) activeToastEl = null;
    });

    toast.append(body, copyBtn, closeBtn);
    const armTimer = () => {
      if (toastTimer) clearTimeout(toastTimer);
      toastTimer = setTimeout(() => {
        toast.remove();
        if (activeToastEl === toast) activeToastEl = null;
      }, 8500);
    };
    toast.addEventListener('mouseenter', () => { if (toastTimer) clearTimeout(toastTimer); });
    toast.addEventListener('mouseleave', armTimer);
    doc.body.appendChild(toast);
    activeToastEl = toast;
    armTimer();
  }

  function close() {
    if (activeKeyGuard) {
      activeKeyGuard();
      activeKeyGuard = null;
    }
    if (activeWheelGuard) {
      win.removeEventListener('wheel', activeWheelGuard, true);
      activeWheelGuard = null;
    }
    if (overlayEl) {
      overlayEl.remove();
      overlayEl = null;
    }
    if (state.ui) state.ui.agentFeedbackActive = false;
    timeEffects.clear(TIME_EFFECT_SOURCE);
    doc.body.classList.remove('sf-agent-feedback-open');
    if (!hadModalClass) doc.body.classList.remove('ui-modal-open');
    triggerBtn.style.visibility = '';
  }

  async function open() {
    if (overlayEl || isCapturing) return;
    isCapturing = true;
    try {
      try { doc.exitPointerLock?.(); } catch { /* ignore */ }
      const timeScaleBeforeFreeze = state.timeScale;
      timeEffects.set(TIME_EFFECT_SOURCE, { scale: 0 });
      if (state.ui) state.ui.agentFeedbackActive = true;
      hadModalClass = doc.body.classList.contains('ui-modal-open');
      doc.body.classList.add('ui-modal-open', 'sf-agent-feedback-open');

      const width = Math.max(1, Number(win.innerWidth) || 1280);
      const height = Math.max(1, Number(win.innerHeight) || 720);
      const dpr = Math.max(1, Number(win.devicePixelRatio) || 1);

      // Snapshot exact live telemetry at the moment of freeze.
      const baseSnapshot = collectAgentTelemetrySnapshot(ctx, {
        viewport: { width, height, dpr },
        timeScaleBeforeFreeze,
        passiveEvents: passiveEvents.slice(),
        recentConsole: recentConsole.slice(),
      });

      // Hide trigger pill cleanly for one frame before capture.
      triggerBtn.style.visibility = 'hidden';
      await new Promise((r) => win.requestAnimationFrame(() => r()));

      const captured = await captureBaseFrameDataUrl(ctx, doc, win, width, height);
      baseSnapshot.captureSource = captured.source;
      const baseImage = await loadImageDataUrl(captured.dataUrl);

      // Build frozen overlay UI.
      const overlay = doc.createElement('div');
      overlay.className = 'sf-af-overlay';
      overlay.dataset.agentFeedbackOverlay = 'true';

      const baseCanvas = doc.createElement('canvas');
      baseCanvas.className = 'sf-af-canvas-base';
      baseCanvas.width = Math.round(width * dpr);
      baseCanvas.height = Math.round(height * dpr);
      const baseCtx = baseCanvas.getContext('2d');
      baseCtx.drawImage(baseImage, 0, 0, baseCanvas.width, baseCanvas.height);

      const drawCanvas = doc.createElement('canvas');
      drawCanvas.className = 'sf-af-canvas-draw';
      drawCanvas.dataset.tool = 'draw';
      drawCanvas.width = Math.round(width * dpr);
      drawCanvas.height = Math.round(height * dpr);
      const drawCtx = drawCanvas.getContext('2d');
      drawCtx.scale(dpr, dpr);

      const notesLayer = doc.createElement('div');
      notesLayer.className = 'sf-af-notes-layer';

      // Top-center status & optional kind/summary bar.
      const banner = doc.createElement('div');
      banner.className = 'sf-af-banner';
      const frozenPill = doc.createElement('span');
      frozenPill.className = 'sf-af-frozen-pill';
      frozenPill.textContent = 'FROZEN';

      let currentKind = 'note';
      const kindGroup = doc.createElement('div');
      kindGroup.className = 'sf-af-kind-group';
      const kindBtns = ['note', 'bug', 'feature'].map((k) => {
        const b = doc.createElement('button');
        b.type = 'button';
        b.className = `sf-af-kind-btn${k === currentKind ? ' is-active' : ''}`;
        b.textContent = k[0].toUpperCase() + k.slice(1);
        b.addEventListener('click', () => {
          currentKind = k;
          for (const btn of kindBtns) btn.classList.toggle('is-active', btn === b);
        });
        kindGroup.appendChild(b);
        return b;
      });

      const summaryInput = doc.createElement('input');
      summaryInput.type = 'text';
      summaryInput.className = 'sf-af-summary';
      summaryInput.placeholder = 'Optional summary (e.g. "planet here")';
      summaryInput.setAttribute('data-text-input', 'true');
      banner.append(frozenPill, kindGroup, summaryInput);

      // Far-left vertical tool rail with the 2-mode toggle (Draw vs Text).
      const rail = doc.createElement('div');
      rail.className = 'sf-af-rail';
      const railTitle = doc.createElement('div');
      railTitle.className = 'sf-af-rail-title';
      railTitle.textContent = 'Annotate';

      const toggleGroup = doc.createElement('div');
      toggleGroup.className = 'sf-af-toggle';
      const drawBtn = doc.createElement('button');
      drawBtn.type = 'button';
      drawBtn.className = 'sf-af-tool-btn is-active';
      drawBtn.dataset.tool = 'draw';
      drawBtn.innerHTML = '<span>Draw</span><span>1</span>';
      const textBtn = doc.createElement('button');
      textBtn.type = 'button';
      textBtn.className = 'sf-af-tool-btn';
      textBtn.dataset.tool = 'text';
      textBtn.innerHTML = '<span>Text</span><span>2</span>';
      toggleGroup.append(drawBtn, textBtn);

      const sep1 = doc.createElement('div');
      sep1.className = 'sf-af-sep';

      const undoBtn = doc.createElement('button');
      undoBtn.type = 'button';
      undoBtn.className = 'sf-af-act-btn';
      undoBtn.innerHTML = '<span>Undo</span><span>^Z</span>';

      const clearBtn = doc.createElement('button');
      clearBtn.type = 'button';
      clearBtn.className = 'sf-af-act-btn';
      clearBtn.textContent = 'Clear';

      const sep2 = doc.createElement('div');
      sep2.className = 'sf-af-sep';

      const saveBtn = doc.createElement('button');
      saveBtn.type = 'button';
      saveBtn.className = 'sf-af-act-btn is-save';
      saveBtn.textContent = 'Save';

      const cancelBtn = doc.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.className = 'sf-af-act-btn is-cancel';
      cancelBtn.textContent = 'Cancel';

      const hint = doc.createElement('div');
      hint.className = 'sf-af-hint';
      hint.textContent = '^Enter Save · Esc';

      rail.append(railTitle, toggleGroup, sep1, undoBtn, clearBtn, sep2, saveBtn, cancelBtn, hint);
      overlay.append(baseCanvas, drawCanvas, notesLayer, banner, rail);
      doc.body.appendChild(overlay);
      overlayEl = overlay;

      // Annotation state: strokes + text callouts + unified undo history.
      let tool = 'draw';
      const strokes = [];
      const notes = [];
      const history = []; // { kind: 'stroke' | 'note', item }
      let activeStroke = null;

      const setTool = (next) => {
        tool = next === 'text' ? 'text' : 'draw';
        drawCanvas.dataset.tool = tool;
        drawBtn.classList.toggle('is-active', tool === 'draw');
        textBtn.classList.toggle('is-active', tool === 'text');
      };

      const redrawStrokes = () => {
        drawCtx.clearRect(0, 0, width, height);
        for (const s of strokes) drawRedStroke(drawCtx, s.points);
        if (activeStroke) drawRedStroke(drawCtx, activeStroke.points);
      };

      const renumberNotes = () => {
        notes.forEach((n, idx) => {
          n.badgeEl.textContent = `#${idx + 1}`;
        });
      };

      const removeNote = (noteObj) => {
        const idx = notes.indexOf(noteObj);
        if (idx >= 0) notes.splice(idx, 1);
        noteObj.pinEl.remove();
        noteObj.cardEl.remove();
        renumberNotes();
      };

      const addNoteAt = (x, y) => {
        const clampedX = Math.max(16, Math.min(width - 16, x));
        const clampedY = Math.max(16, Math.min(height - 16, y));

        const pinEl = doc.createElement('div');
        pinEl.className = 'sf-af-note-pin';
        pinEl.style.left = `${clampedX}px`;
        pinEl.style.top = `${clampedY}px`;

        const cardEl = doc.createElement('div');
        cardEl.className = 'sf-af-note';
        const left = clampedX > width - 310 ? Math.max(115, clampedX - 240) : clampedX;
        const top = clampedY > height - 130 ? Math.max(52, clampedY - 100) : clampedY;
        cardEl.style.left = `${left}px`;
        cardEl.style.top = `${top}px`;

        const headEl = doc.createElement('div');
        headEl.className = 'sf-af-note-head';
        const badgeEl = doc.createElement('span');
        const delBtn = doc.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'sf-af-note-del';
        delBtn.textContent = '×';
        delBtn.title = 'Remove note';
        headEl.append(badgeEl, delBtn);

        const textarea = doc.createElement('textarea');
        textarea.className = 'sf-af-note-input';
        textarea.placeholder = 'Type note for agents...';
        textarea.setAttribute('data-text-input', 'true');
        cardEl.append(headEl, textarea);
        notesLayer.append(pinEl, cardEl);

        const noteObj = { x: clampedX, y: clampedY, pinEl, cardEl, badgeEl, textarea, text: '' };
        notes.push(noteObj);
        history.push({ kind: 'note', item: noteObj });
        renumberNotes();

        delBtn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          removeNote(noteObj);
        });
        textarea.addEventListener('input', () => {
          noteObj.text = textarea.value;
          textarea.style.height = 'auto';
          textarea.style.height = `${Math.max(54, textarea.scrollHeight)}px`;
        });
        headEl.addEventListener('pointerdown', (ev) => {
          if (ev.target === delBtn) return;
          ev.preventDefault();
          const startX = ev.clientX;
          const startY = ev.clientY;
          const origX = noteObj.x;
          const origY = noteObj.y;
          const origLeft = parseFloat(cardEl.style.left) || left;
          const origTop = parseFloat(cardEl.style.top) || top;
          const onMove = (mv) => {
            const dx = mv.clientX - startX;
            const dy = mv.clientY - startY;
            noteObj.x = Math.max(8, Math.min(width - 8, origX + dx));
            noteObj.y = Math.max(8, Math.min(height - 8, origY + dy));
            pinEl.style.left = `${noteObj.x}px`;
            pinEl.style.top = `${noteObj.y}px`;
            cardEl.style.left = `${origLeft + dx}px`;
            cardEl.style.top = `${origTop + dy}px`;
          };
          const onUp = () => {
            win.removeEventListener('pointermove', onMove, true);
            win.removeEventListener('pointerup', onUp, true);
          };
          win.addEventListener('pointermove', onMove, true);
          win.addEventListener('pointerup', onUp, true);
        });

        win.requestAnimationFrame(() => textarea.focus());
        return noteObj;
      };

      const undoLast = () => {
        while (history.length) {
          const entry = history.pop();
          if (entry.kind === 'stroke') {
            const idx = strokes.indexOf(entry.item);
            if (idx >= 0) {
              strokes.splice(idx, 1);
              redrawStrokes();
              return;
            }
          } else if (entry.kind === 'note') {
            if (notes.includes(entry.item)) {
              removeNote(entry.item);
              return;
            }
          }
        }
      };

      const clearAll = () => {
        strokes.length = 0;
        activeStroke = null;
        while (notes.length) removeNote(notes[notes.length - 1]);
        history.length = 0;
        redrawStrokes();
      };

      const saveAndClose = async () => {
        saveBtn.disabled = true;
        saveBtn.textContent = 'Saving...';
        try {
          const exportCanvas = doc.createElement('canvas');
          exportCanvas.width = baseCanvas.width;
          exportCanvas.height = baseCanvas.height;
          const ex = exportCanvas.getContext('2d');
          ex.drawImage(baseCanvas, 0, 0);
          ex.save();
          ex.scale(dpr, dpr);
          for (const s of strokes) drawRedStroke(ex, s.points);
          let noteIdx = 0;
          for (const n of notes) {
            const text = String(n.textarea.value || '').trim();
            if (!text) continue;
            noteIdx += 1;
            drawNoteCalloutOnCanvas(ex, { x: n.x, y: n.y, text }, noteIdx, width, height);
          }
          ex.restore();

          const annotatedPngDataUrl = exportCanvas.toDataURL('image/png');
          const rawNotes = notes.map((n) => ({ x: n.x, y: n.y, text: n.textarea.value }));
          const enriched = enrichAnnotationsWithWorld(
            { notes: rawNotes, strokes },
            baseSnapshot,
            ctx.helpers,
          );
          const cleanTelemetry = stripTransientSnapshotFields(baseSnapshot);
          const summary = summaryInput.value.trim();

          let savedInfo = null;
          try {
            const resp = await fetch('/__agent_feedback/save', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                kind: currentKind,
                summary,
                annotations: enriched,
                telemetry: cleanTelemetry,
                annotatedPngDataUrl,
              }),
            });
            if (resp.ok) savedInfo = await resp.json();
          } catch { /* fall back to browser download */ }

          if (!savedInfo || !savedInfo.ok) {
            const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
            const base = `spaceface-feedback-${stamp}`;
            triggerBrowserDownload(doc, `${base}.png`, annotatedPngDataUrl, false);
            triggerBrowserDownload(doc, `${base}.json`, JSON.stringify({ kind: currentKind, summary, annotations: enriched, telemetry: cleanTelemetry }, null, 2), true);
            savedInfo = { ok: true, downloaded: true, filename: `${base}.png`, briefPath: `${base}.json` };
          }
          close();
          showToast(savedInfo);
        } finally {
          if (saveBtn.isConnected) {
            saveBtn.disabled = false;
            saveBtn.textContent = 'Save';
          }
        }
      };

      drawBtn.addEventListener('click', () => setTool('draw'));
      textBtn.addEventListener('click', () => setTool('text'));
      undoBtn.addEventListener('click', undoLast);
      clearBtn.addEventListener('click', clearAll);
      saveBtn.addEventListener('click', saveAndClose);
      cancelBtn.addEventListener('click', close);

      drawCanvas.addEventListener('pointerdown', (ev) => {
        if (ev.button !== 0) return;
        ev.preventDefault();
        if (tool === 'text') {
          addNoteAt(ev.clientX, ev.clientY);
          return;
        }
        drawCanvas.setPointerCapture?.(ev.pointerId);
        activeStroke = { color: '#ff2e3b', points: [{ x: ev.clientX, y: ev.clientY }] };
        redrawStrokes();
      });
      drawCanvas.addEventListener('pointermove', (ev) => {
        if (!activeStroke) return;
        const pts = activeStroke.points;
        const last = pts[pts.length - 1];
        if (Math.hypot(ev.clientX - last.x, ev.clientY - last.y) >= 2.5) {
          pts.push({ x: ev.clientX, y: ev.clientY });
          redrawStrokes();
        }
      });
      const finishStroke = () => {
        if (!activeStroke) return;
        strokes.push(activeStroke);
        history.push({ kind: 'stroke', item: activeStroke });
        activeStroke = null;
        redrawStrokes();
      };
      drawCanvas.addEventListener('pointerup', finishStroke);
      drawCanvas.addEventListener('pointercancel', finishStroke);

      // Trap keyboard/wheel input at overlay bubble boundary so inputs/textareas/buttons inside
      // the overlay receive keystrokes normally while game listeners on document/window stay fenced.
      overlay.addEventListener('keydown', (ev) => ev.stopPropagation());
      overlay.addEventListener('keyup', (ev) => ev.stopPropagation());
      overlay.addEventListener('wheel', (ev) => ev.stopPropagation());

      const onKeyDown = (ev) => {
        const insideOverlay = overlay.contains(ev.target);
        if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey)) {
          ev.preventDefault();
          ev.stopPropagation();
          saveAndClose();
          return true;
        }
        if (ev.key === 'Escape') {
          ev.preventDefault();
          ev.stopPropagation();
          if (isTextEntryTarget(ev.target)) {
            ev.target.blur?.();
            return true;
          }
          close();
          return true;
        }
        if (isTextEntryTarget(ev.target)) {
          if (!insideOverlay) ev.stopPropagation();
          return;
        }
        if ((ev.ctrlKey || ev.metaKey) && (ev.key === 'z' || ev.key === 'Z')) {
          ev.preventDefault();
          ev.stopPropagation();
          undoLast();
          return true;
        }
        if (ev.key === '1') { ev.preventDefault(); ev.stopPropagation(); setTool('draw'); return true; }
        if (ev.key === '2') { ev.preventDefault(); ev.stopPropagation(); setTool('text'); return true; }
        if (matchesAgentFeedbackHotkey(ev)) { ev.preventDefault(); ev.stopPropagation(); return true; }
        if (!insideOverlay) ev.stopPropagation();
      };
      const onKeyUp = (ev) => {
        if (!overlay.contains(ev.target)) ev.stopPropagation();
      };
      activeKeyGuard = registerScreenHandler({ onKeyCapture: onKeyDown, onKeyUp });
      activeWheelGuard = (ev) => {
        if (!overlay.contains(ev.target)) ev.stopPropagation();
      };
      win.addEventListener('wheel', activeWheelGuard, true);
    } finally {
      isCapturing = false;
      if (!overlayEl) {
        if (state.ui) state.ui.agentFeedbackActive = false;
        timeEffects.clear(TIME_EFFECT_SOURCE);
        doc.body.classList.remove('sf-agent-feedback-open');
        if (!hadModalClass) doc.body.classList.remove('ui-modal-open');
        triggerBtn.style.visibility = '';
      }
    }
  }

  const onGlobalKeyDown = (ev) => {
    if (overlayEl || isCapturing) return;
    if (!matchesAgentFeedbackHotkey(ev)) return;
    ev.preventDefault();
    ev.stopPropagation();
    open();
    return true;
  };
  const disposeGlobalKey = registerScreenHandler({ shortcut: 'global', onKeyCapture: onGlobalKeyDown });

  return {
    open,
    close,
    isOpen: () => !!overlayEl,
    dispose() {
      close();
      disposeGlobalKey();
      win.removeEventListener('error', onWinError);
      win.removeEventListener('unhandledrejection', onUnhandledRejection);
      console.error = origError;
      console.warn = origWarn;
      for (const unsub of busTaps) {
        try { unsub?.(); } catch { /* ignore */ }
      }
      if (toastTimer) clearTimeout(toastTimer);
      activeToastEl?.remove();
      triggerBtn.remove();
      doc.getElementById(STYLE_ID)?.remove();
    },
  };
}
