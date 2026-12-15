// v30 -> v31: practice yard records live in player.practiceYard.
export function migrateV30ToV31(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return;
  if (!data.player || typeof data.player !== 'object' || Array.isArray(data.player)) data.player = {};
  if (!data.player.practiceYard || typeof data.player.practiceYard !== 'object' || Array.isArray(data.player.practiceYard)) {
    data.player.practiceYard = { best: {} };
  }
}
