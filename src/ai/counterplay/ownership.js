// Traffic and job routes need the helm decision without loading the combat planner.
import { isCounterplayDoctrineId } from './catalog.js';
import { capitalScoreControls } from '../capitalBossOrders.js';

export function isCounterplayActor(entity, state) {
  return entity?.id !== state?.playerId && entity?.alive !== false
    && entity?.data?.ai?.counterplayDoctrineId != null
    && isCounterplayDoctrineId(entity.data.ai.counterplayDoctrineId)
    && !capitalScoreControls(state, entity.id);
}

export function isCounterplayOwned(entity, state) {
  if (isCounterplayActor(entity, state)) return true;
  const id = entity?.data?.counterplayControllerId;
  if (id == null) return false;
  const controller = state?.entities?.get(id);
  return !!controller && isCounterplayActor(controller, state);
}
