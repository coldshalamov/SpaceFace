// Shared cue lookups. No playback state or browser access.
import { RECIPES } from '../data/audioRecipes.js';
import { AUDIO_CUE_TO_RECIPE } from '../data/audioCueRecipes.js';

// Keep arbitrary cue IDs out of the Object prototype.
export const AUDIO_RECIPE_BY_ID = (() => {
  const byId = Object.create(null);
  for (const recipe of RECIPES) byId[recipe.id] = recipe;
  return Object.freeze(byId);
})();

export function resolveAudioCueRecipeId(cueId) {
  // Own-property lookups only (see AUDIO_RECIPE_BY_ID): a plain `AUDIO_CUE_TO_RECIPE[cueId]` read
  // answered "toString"/"constructor"/"valueOf" with an inherited function, which then flowed into
  // this.play() as a recipe id and satisfied `AUDIO_RECIPE_BY_ID[rid]` truthiness gates.
  if (Object.hasOwn(AUDIO_CUE_TO_RECIPE, cueId)) return AUDIO_CUE_TO_RECIPE[cueId];
  if (Object.hasOwn(AUDIO_RECIPE_BY_ID, cueId)) return cueId;
  return null;
}
