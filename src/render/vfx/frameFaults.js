// Keeps one broken effect from stopping the others.
//
// Every drawn step of an effects frame runs behind this gate. A step that throws loses that frame
// and nothing else. One that keeps throwing would leave its last picture frozen on screen, so it is
// hidden and left alone for a while, then tried again: the bad body it choked on is often gone by then.
//
// Pure: no THREE, no DOM, no clock reads. Rests are counted in drawn frames.

import { dedupError, dedupWarn } from '../../core/warnDedup.js';

export const FAULTS_BEFORE_REST = 30;
export const FIRST_REST_FRAMES = 120;
export const LONGEST_REST_FRAMES = 1800;

/** The scene objects an effect owner draws, whichever of the usual shapes it has. */
function objectsOf(owner) {
  if (!owner) return [];
  if (owner.isObject3D) return [owner];
  if (typeof owner.getOwnerRoots === 'function') return owner.getOwnerRoots();
  if (typeof owner.meshes === 'function') return owner.meshes();
  return [owner.mesh, owner.glow, owner.group].filter((object) => object?.isObject3D);
}

export function createFrameFaults() {
  const rows = new Map(); // only steps whose last run failed; empty on a healthy frame
  let frame = 0;

  function show(row) {
    for (const object of row.hidden) object.visible = true;
    row.hidden.length = 0;
  }

  return {
    beginFrame() { frame++; },

    /** True while a step that keeps failing is being left alone. */
    resting(id) {
      if (rows.size === 0) return false;
      const row = rows.get(id);
      if (!row) return false;
      if (frame < row.restUntil) return true;
      show(row); // about to be tried again
      return false;
    },

    passed(id) { if (rows.size > 0) rows.delete(id); },

    /** `draws` names the owners on `host` this step draws through, or returns them. */
    failed(id, error, host, draws) {
      dedupError(`vfx/${id}`, `[vfx] ${id} failed:`, error);
      let row = rows.get(id);
      if (!row) rows.set(id, (row = { faults: 0, restFrames: FIRST_REST_FRAMES, restUntil: 0, hidden: [] }));
      if (++row.faults < FAULTS_BEFORE_REST) return;
      if (row.faults === FAULTS_BEFORE_REST) dedupWarn(`vfx/${id}/rest`, `[vfx] ${id} keeps failing, so it is hidden and retried later`);
      row.restUntil = frame + row.restFrames;
      row.restFrames = Math.min(row.restFrames * 2, LONGEST_REST_FRAMES);
      const owners = typeof draws === 'function' ? draws(host) : (draws || []).map((name) => host[name]);
      for (const owner of owners) for (const object of objectsOf(owner)) {
        if (!object.visible) continue;
        object.visible = false;
        row.hidden.push(object);
      }
    },
  };
}
