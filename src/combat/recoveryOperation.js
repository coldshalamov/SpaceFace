// The same receipt can be reloaded onto a new occupant with the same numeric
// id. Only the authority derives this key. It never becomes part of the save.
export function recoveryOperationId(state, receipt) {
  const id = state.playerId;
  const life = state.entities?.get?.(id)?.occupantGeneration ?? null;
  return `after-action:${id}:${life}:${receipt?.tick ?? 'legacy'}:${receipt?.defeatStreak ?? 0}`;
}
