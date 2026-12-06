import { IRON_MAW } from './encounters/capital-boss/iron-maw.js';

/** The one definition of "this entity is the Iron Maw". Both keys count: the encounter id
 * (older specs and fixtures) and the body id the capital hull stamp writes. */
export function isIronMawEntity(entity) {
  const data = entity && entity.data;
  if (!data) return false;
  return data.capitalBossEncounterId === IRON_MAW.id || data.capitalBodyId === 'iron_maw';
}

/** World radius the Maw's authored body is built for: the capital hull actor's radius. The body is
 * authored at source scale one, so one authored unit is one world unit at this radius. */
export const IRON_MAW_BODY_RADIUS = IRON_MAW.actors.find((actor) => actor.role === 'capital_hull').radius;
