import { telekinesisBoxCatches, telekinesisEligible, telekinesisPlateBody } from '../../src/data/telekinesis.js';

// Prior plates join a throw. A plate caught by this box stays in orbit.
// The salvo cancels drift, so the pointer should aim straight at a fixed target.
export function throwsTogether(state, body, box) {
  return state.player?.telekinesis?.orbit?.length > 0 || state.entityList?.some(other =>
    other !== body && !other._haul && telekinesisEligible(other, state.playerId)
      && telekinesisBoxCatches(box, other) && !telekinesisPlateBody(other, state.playerId));
}
