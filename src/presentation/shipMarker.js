import { isSwarmRun } from '../core/runState.js';

// The frame record can supply a position before the wave has a hull there.
// Only body-mounted marks need this check. Aim, selection and edge arrows stay live.
export function canMarkSwarmBody(state, body) {
  if (body?.type !== 'ship' || !isSwarmRun(state.run)) return true;
  const render = state.render;
  if (!render?.meshes) return true;
  const root = render.meshes.get(body.id);
  const data = root?.userData;
  if (!root?.visible || data?.presentationConcealed
    || (data?.presentationEntityId != null && data.presentationEntityId !== body.id)
    || data?.presentationOccupantGeneration !== body.occupantGeneration) return false;
  if (root.__sfStandInRow?.drawn || data?.authoredAssetState === 'authored') return true;
  const view = render.combatActors;
  const actor = view?.active && view.entities?.get(body.id);
  const owner = actor && actor.occupantGeneration === body.occupantGeneration ? actor : body;
  return owner.presentationAdmission == null || owner.presentationAdmission === 'ready'
    || owner.presentationFallbackVisible === true;
}
