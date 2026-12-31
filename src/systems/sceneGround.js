// Who has which piece of ground. A find needs nothing round it, so scenes ask here before they set anybody out:
// road meetings (roadMeeting.js), finds with a place of their own (the same file, `place`) and the lived scenes
// (livedWorldDirector.js). Runtime only: nothing here is saved, and nothing here moves a body.
import { sectorLocalToGlobalForSector } from '../data/sectorCoordinates.js';

export const GROUND = Object.freeze({
  placeWu: 1000, // nobody else plays this close to a find that has a place
  bodyWu: 450,   // or to anything another scene has standing about
});

const places = [];             // { plId, sector, x, z } of every find with a place, in world coordinates
const sceneBodies = new WeakSet();
const playing = new WeakMap(); // state -> { road, since: when the pilot was last beside a find }

/** A find that is always in the same spot, given in its sector's own coordinates. */
export function claimPlace(plId, { sector, x, z }) {
  const at = sectorLocalToGlobalForSector({ x, z }, sector);
  const row = Object.freeze({ plId, sector, x: at.x, z: at.z });
  const old = places.findIndex((p) => p.plId === plId);
  if (old < 0) places.push(row); else places[old] = row;
  return row;
}

export const placedFinds = () => [...places];

/** Every body a scene of the roster sets out (plantRuntime.js). */
export function noteSceneBody(body) { sceneBodies.add(body); }

/** Nothing of anybody else's here: no find's own ground, no other scene's people or things. */
export function groundIsFree(state) {
  const standing = (state.entityList || []).filter((e) => sceneBodies.has(e) && e.alive !== false && e.pos);
  const near = (a, b, wu) => Math.hypot(a.x - b.x, a.z - b.z) < wu;
  return (at) => !places.some((p) => near(p, at, GROUND.placeWu)) && !standing.some((e) => near(e.pos, at, GROUND.bodyWu));
}

const rowOf = (state) => {
  let row = playing.get(state);
  if (!row) playing.set(state, row = { road: null, besideAt: -Infinity });
  return row;
};

export function roadTakenBy(state, scene) { rowOf(state).road = scene; }

/** The pilot is beside a find: called each turn while he is. */
export function besideFind(state, now) { rowOf(state).besideAt = now; }

/** How long since the pilot was beside a find. A clock that ran backwards counts as long ago. */
export function sinceFind(state, now) {
  const since = now - (playing.get(state)?.besideAt ?? -Infinity);
  return since >= 0 ? since : Infinity;
}

export const roadIsTaken = (state) => !!playing.get(state)?.road;

/** Somebody is playing to him right now: a meeting on the road, or a find he is beside. */
export function sceneIsOn(state, now) {
  return roadIsTaken(state) || sinceFind(state, now) < 2;
}

/** One of the lived scenes is on. */
export function livedSceneIsOn(state) {
  for (const id in state.encounterDirector?.live || {}) if (id.startsWith('lived:')) return true;
  return false;
}
