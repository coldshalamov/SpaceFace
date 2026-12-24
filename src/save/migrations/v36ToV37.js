// The pursuit-slot assist setting is retired (its flight behaviour shipped off with it):
// a v36 save still carries settings.gameplay.pursuitSlotAssist, and v37 drops the key.
// The profile lane already refuses the key on load; this keeps the slot copy honest so
// the recorded save shape and every migrated save agree the key is gone.
export function migrateV36ToV37(data) {
  const gameplay = data?.settings?.gameplay;
  if (gameplay && typeof gameplay === 'object') delete gameplay.pursuitSlotAssist;
}
