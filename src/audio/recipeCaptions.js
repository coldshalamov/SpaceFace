import { captionForGameplayRecipe, formatCaptionText, isUiBlipRecipe } from '../ui/captions.js';
import { currentGameLocale, localizeText } from '../localization/sourceText.js';

// These sounds already have a receipt/voice-owned caption. Their semantic owner also
// works when the sound is muted, and keeps physical flashes out of the visible floor.
const RECEIPT_CAPTIONED = new Set([
  'sfx_mission_accept', 'sfx_mission_complete', 'sfx_tech_researched', 'sfx_ship_purchased',
  'sfx_achievement_fanfare', 'sfx_promotion_chord', 'sfx_cash_register',
  'sfx_fuel_reserve', 'sfx_fuel_empty', 'sfx_anomaly_swell',
  'sfx_field_deploy_well', 'sfx_field_deploy_repulsor', 'sfx_field_deploy_cone',
  'sfx_field_deploy_skim', 'sfx_field_deploy_seed',
  'sfx.shieldHit', 'sfx.armorHit', 'sfx.hullHit', 'sfx.shieldBreak', 'sfx_explosion_small', 'sfx.killConfirmed',
]);

// fh2-feel-verbs-hero-sound-recipes: the hero voices read for a sound-off player. Each row's `event`
// is the presentation event that draws its visual twin (data/audioRecipes.js `twin`).
export const HERO_RECIPE_CAPTIONS = Object.freeze({
  sfx_hero_wallop: Object.freeze({ text: 'A cannon round wallops the hull.', urgency: 'high', event: 'hullBurst:hit' }),
  sfx_throw_impact_light: Object.freeze({ text: 'A thrown body clips its target.', urgency: 'normal', event: 'physics:impact' }),
  sfx_throw_impact_medium: Object.freeze({ text: 'A thrown body hits hard.', urgency: 'high', event: 'physics:impact' }),
  sfx_throw_impact_heavy: Object.freeze({ text: 'A heavy throw lands like a hammer.', urgency: 'high', event: 'physics:impact' }),
  sfx_rope_release_snap: Object.freeze({ text: 'The line snaps free.', urgency: 'high', event: 'tether:releaseRated' }),
  sfx_rope_throw_whoosh: Object.freeze({ text: 'The throw whips out.', urgency: 'normal', event: 'massline:throw' }),
  sfx_tumble_whoosh: Object.freeze({ text: 'A hull tumbles past.', urgency: 'normal', event: 'combat:tumbled' }),
  sfx_champion_arrive: Object.freeze({ text: 'A champion arrives.', urgency: 'high', event: 'swarm:bossIntro' }),
  sfx_boss_down: Object.freeze({ text: 'The boss goes down.', urgency: 'high', event: 'swarm:bossDown' }),
  sfx_round_clear: Object.freeze({ text: 'Round clear.', urgency: 'normal', event: 'swarm:roundClear' }),
  sfx_death_sting: Object.freeze({ text: 'Your ship is lost.', urgency: 'high', event: 'player:death' }),
});

export function localizedCaptionText(text, clock) {
  // English stays on the cheap literal path; other languages use the same reviewed
  // phrase/catalog pipeline as the rest of the interface, including its preview rules.
  const bearing = Number.isInteger(clock) && clock >= 1 && clock <= 12 ? clock : undefined;
  return formatCaptionText(text, bearing, currentGameLocale() === 'en-US' ? undefined : localizeText);
}

export function emitAdmittedRecipeCaption(owner, recipeId, recipe, opts, busName) {
  if (owner.state?.settings?.accessibility?.captions === false || opts?.captionOwned
    || busName === 'comms' || isUiBlipRecipe(recipeId) || RECEIPT_CAPTIONED.has(recipeId)) return null;
  const player = owner.state?.entities?.get?.(owner.state.playerId);
  const listener = player?.pos ? { ...player.pos, rot: player.rot } : null;
  let caption = captionForGameplayRecipe(recipeId, recipe, { position: opts?.position, listener });
  if (!caption) return null;
  const hero = HERO_RECIPE_CAPTIONS[recipeId];
  if (hero) {
    caption = Object.freeze({ ...caption, baseText: hero.text, authored: true, urgency: hero.urgency, event: hero.event,
      text: formatCaptionText(hero.text, caption.clock) });
  }
  const now = owner.rt?.ctx?.currentTime ?? owner.state?.simTime ?? 0;
  const recent = owner.rt._recipeCaptionTimes ||= new Map();
  const key = `${recipeId}:${caption.clock || ''}`;
  if (recent.has(key) && now - recent.get(key) < 1.2 && now >= recent.get(key)) return null;
  recent.set(key, now);
  if (recent.size > 128) recent.delete(recent.keys().next().value);
  owner._emitPresentationCaption(caption.baseText, {
    channel: 'cue', recipeId, authored: caption.authored, clock: caption.clock,
    assertive: caption.urgency === 'high' || caption.urgency === 'warn',
    physical: recipe.category === 'weapon' || recipe.category === 'explosion',
    showVisible: recipe.category !== 'weapon' && recipe.category !== 'explosion',
  });
  return caption;
}
