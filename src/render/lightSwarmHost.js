// The renderer's side of the light swarm: make it, warm it behind the loading screen, feed it each frame.
// `warn` is the renderer's own once-per-key warning.
import { createLightSwarm } from './lightSwarm.js';
import { createLightCrowd, createLightRowView, readLightCrowd } from './lightCrowd.js';
import { ensureLightHullBytes, lightHullBytes } from './lightHulls.js';
import { lightPieceMesh } from './lightPieceMesh.js';
import { bigSwarmOn } from '../core/bigSwarmFlag.js';

// The light swarm's meshes live as long as this renderer generation. A rebuilt renderer makes them again from
// hull bytes already decoded, so nothing waits on a file in flight.
export function ensureLightSwarm(owner, warn) {
  if (owner._lightSwarm || !owner.scene) return owner._lightSwarm;
  const { scene, state } = owner, render = state.render;
  let swarm;
  // Shared meshes prepare inside the constructor, before the swarm is assigned.
  const current = () => owner.scene === scene && owner.state === state && state.render === render
    && (!swarm || owner._lightSwarm === swarm);
  swarm = createLightSwarm(scene, {
    hullBytes: lightHullBytes(),
    // In flight a mesh built late compiles through the paced admission; behind the veil warm() does it.
    prepare: async (mesh) => {
      if (!current() || state.mode !== 'flight') return;
      // An empty mesh can be refused; an unheard rejection would reach the player as an error.
      try {
        await render?.compileObjectPipelines?.(mesh);
      } catch (error) {
        if (current()) warn('light-swarm-compile-failed', '[render] light swarm compile failed', error);
      }
    },
  });
  owner._lightSwarm = swarm;
  if (render) render.lightSwarm = swarm;
  return swarm;
}
// With the big swarm on, hulls are read, built, compiled and uploaded while the loading screen is still up, so
// the first enemy seen costs nothing. A failure leaves the swarm to compile in flight; it never stops a launch.
export async function warmLightSwarmBehindShell(owner, isActive, warn) {
  const state = owner.state, render = state?.render, scene = owner.scene;
  let swarm;
  const live = () => !!render && state === owner.state && state.render === render && owner.scene === scene
    && (!swarm || swarm === owner._lightSwarm) && state.mode === 'loading' && isActive?.() !== false;
  // A Swarm round brings the Brood as rows whether or not the big swarm is on.
  if (!(bigSwarmOn(state?.settings) || state?.run?.kind === 'survival') || !live()) return;
  try {
    const bytes = await ensureLightHullBytes();
    if (!live()) return;
    swarm = ensureLightSwarm(owner, warn);
    if (!swarm) return;
    swarm.setHulls(bytes);
    const compile = (mesh) => render.compileObjectPipelines(mesh, {
      explicit: true, openingRequired: true, debugBy: 'light-swarm', isActive: live,
    });
    if (!await swarm.warm(compile) || !live()) return;
    // A grabbed wreck piece is one plain mesh with its own program.
    const piece = lightPieceMesh({ radius: 1, data: { lightRow: { slot: 0 } } });
    if (piece) await compile(piece);
  } catch (error) {
    if (live()) warn('light-swarm-warm-failed', '[render] light swarm warm failed', error);
  }
}
// The one reading of the rows that the camera, the threat halo, the counts and the minimap share. Taken right
// after the frame picks its ticks, so the camera frames what this frame draws.
export function readFrameCrowd(owner) {
  const state = owner.state, render = state?.render;
  if (!render) return;
  const slot = owner._snapshotFence?.pair?.slotB;
  if (!render.lightCrowd && !slot?.lightCount) return;
  render.lightCrowd ||= createLightCrowd();
  if (!render.rowBody) {
    const view = createLightRowView(() => owner._snapshotFence?.pair);
    render.rowBody = view.body;
    render.rowsNear = view.near;
  }
  readLightCrowd(render.lightCrowd, slot, state.entities?.get?.(state.playerId));
}
// The light swarm is drawn from the very pair and alpha the ships are posed with, or it would slide against
// them and the rope. Without the big swarm no tick carries light rows and nothing is built here.
export function drawLightSwarm(owner, warn) {
  const pair = owner._snapshotFence?.pair;
  if (!owner._lightSwarm) {
    const slot = pair?.slotB;
    if (!slot || !(slot.lightCount || slot.lightShotCount)) return;
    const swarm = ensureLightSwarm(owner, warn);
    if (!swarm) return;
    // The switch was flipped without a loading screen: a plain dart stands in for the moment the hulls take.
    if (!lightHullBytes()) {
      ensureLightHullBytes().then(bytes => {
        if (owner._lightSwarm === swarm) swarm.setHulls(bytes);
      }).catch(error => {
        if (owner._lightSwarm === swarm) warn('light-swarm-hulls-failed', '[render] light swarm hulls failed', error);
      });
    }
  }
  owner._lightSwarm.update(pair, owner._frameMembrane?.origin, owner.state.run?.kind === 'survival',
    !!owner.state.settings?.video?.motionReduce, owner.cam?.obj, owner.state.render?.lightCrowd);
}
