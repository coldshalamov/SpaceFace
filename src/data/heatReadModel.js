// Read-only wanted scalar shared by the heat system and presentation contact classification.
export const WANTED_THRESHOLD = 0.15;

export function isPlayerWanted(state) {
  const h = state.player && state.player.heat;
  return typeof h === 'number' ? h >= WANTED_THRESHOLD : false;
}
