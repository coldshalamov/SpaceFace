import { FIRST_TRADE_CONTRACT_SOURCE } from '../data/economyContractTemplates.js';

/** The first contract's outbound lane gets exactly its scripted teaching fight. While that
 * delivery is active, director-owned hostile intercepts and hunter wings never target the pilot;
 * lawful patrol contact is not a pirate interception and stays governed by the law. */
export function firstHaulProtectionActive(state) {
  if (state?.onboarding?.hour && state.player?.tether?.active
      && state.entities.get(state.player.tether.targetId)?.data?.hourRole === 'load') return true;
  const missions = state && state.missions && state.missions.active;
  return Array.isArray(missions) && missions.some((mission) => mission && mission.source === FIRST_TRADE_CONTRACT_SOURCE);
}

export function firstHaulBlocksEncounterShape(shape) {
  if (!shape || shape.id === 'first_haul_ambush') return false;
  return shape.deck === 'combat' && shape.context !== 'patrol';
}
