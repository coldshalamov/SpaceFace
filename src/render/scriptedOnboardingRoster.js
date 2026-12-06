import { ENEMY_BY_ID } from '../data/enemies.js';

// The scripted onboarding cohort (raid raider + claims patrol) resolves its faction exactly
// like combat.js makeEnemySpawnSpec: caller override > the archetype's own faction > the
// lawful/hostile fallback. The opening warm and the embark menu dwell decode the same hulls.
export function scriptedOnboardingRosterRows() {
  return ['reaver_pirate', 'patrol_lawman'].map((archetype) => {
    const def = ENEMY_BY_ID.get(archetype);
    return {
      archetype,
      factionId: (def && def.factionId) || (def && def.factionLawful ? 'faction_scn' : 'faction_reach'),
    };
  });
}
