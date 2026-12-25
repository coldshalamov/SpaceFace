// v39 -> v40: pinned Shipworks or Rig purchase target (player.shopGoal).
// Older saves have no pinned target yet, so they migrate to null.
export function migrateV39ToV40(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return;
  if (!data.player || typeof data.player !== 'object' || Array.isArray(data.player)) data.player = {};
  const goal = data.player.shopGoal;
  if (!goal || typeof goal !== 'object' || Array.isArray(goal)
    || (goal.kind !== 'module' && goal.kind !== 'ship')
    || typeof goal.id !== 'string' || !goal.id.trim()) {
    data.player.shopGoal = null;
  }
}
