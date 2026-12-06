import { IRON_MAW } from './encounters/capital-boss/iron-maw.js';

/** The one definition of "this entity is the Iron Maw". Both keys count: the encounter id
 * (older specs and fixtures) and the body id the capital hull stamp writes. */
export function isIronMawEntity(entity) {
  const data = entity && entity.data;
  if (!data) return false;
  return data.capitalBossEncounterId === IRON_MAW.id || data.capitalBodyId === 'iron_maw';
}
