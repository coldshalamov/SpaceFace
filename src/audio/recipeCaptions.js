import { captionForGameplayRecipe, formatCaptionText, isUiBlipRecipe } from '../ui/captions.js';
import { currentGameLocale, localizeText } from '../localization/sourceText.js';
import {
  MASSLINE_ATTACH_HEAVY_CAPTION,
  MASSLINE_ATTACH_HEAVY_HEAVINESS,
  masslineAttachVoice,
} from './masslineInstrument.js';

// These sounds already have a receipt/voice-owned caption. Their semantic owner also
// works when the sound is muted, and keeps physical flashes out of the visible floor.
const RECEIPT_CAPTIONED = new Set([
  'sfx_mission_accept', 'sfx_mission_complete', 'sfx_tech_researched', 'sfx_ship_purchased',
  'sfx_achievement_fanfare', 'sfx_promotion_chord', 'sfx_cash_register',
  'sfx_fuel_reserve', 'sfx_fuel_empty', 'sfx_anomaly_swell',
  'sfx_field_deploy_well', 'sfx_field_deploy_repulsor', 'sfx_field_deploy_cone',
  'sfx_field_deploy_skim', 'sfx_field_deploy_seed',
  'sfx.shieldHit', 'sfx.armorHit', 'sfx.hullHit', 'sfx.shieldBreak', 'sfx_explosion_small', 'sfx.killConfirmed',
  // The soft mechanical drop is intentionally wordless.
  'sfx_rope_drop',
]);

const ROPE_CAPTIONS = Object.freeze({
  sfx_rope_launch: 'The Rope flings you clear.',
  sfx_rope_launch_razor: 'Perfect release. The Rope snaps you loose.',
  sfx_rope_snag_clear: 'The Rope slips free.',
  sfx_rope_ratchet: 'The winch catches.',
  sfx_trick_catch: 'The catch throws you round.',
  sfx_trick_burn: 'The burn locks its line.',
  sfx_trick_fling: 'The let-go fires you out.',
});

// fh2-feel-verbs-hero-sound-recipes: the hero voices read for a sound-off player. Each row's `event`
// is the presentation event that draws its visual twin (data/audioRecipes.js `twin`).
export const HERO_RECIPE_CAPTIONS = Object.freeze({
  sfx_seeker_inbound: Object.freeze({ text: 'Missile inbound.', urgency: 'high', event: 'combat:fire' }),
  sfx_seeker_turned: Object.freeze({ text: 'Missile turned back.', urgency: 'normal', event: 'seeker:turned' }),
  sfx_hero_wallop: Object.freeze({ text: 'A cannon round wallops the hull.', urgency: 'high', event: 'hullBurst:hit' }),
  sfx_throw_impact_light: Object.freeze({ text: 'A thrown body clips its target.', urgency: 'normal', event: 'physics:impact' }),
  sfx_throw_impact_medium: Object.freeze({ text: 'A thrown body hits hard.', urgency: 'high', event: 'physics:impact' }),
  sfx_throw_impact_heavy: Object.freeze({ text: 'A heavy throw lands like a hammer.', urgency: 'high', event: 'physics:impact' }),
  sfx_rope_overtone: Object.freeze({ text: 'Perfect release. The Rope rings.', urgency: 'normal', event: 'tether:releaseRated' }),
  sfx_rope_release_snap: Object.freeze({ text: 'The line snaps free.', urgency: 'high', event: 'tether:releaseRated' }),
  sfx_rope_throw_whoosh: Object.freeze({ text: 'The throw whips out.', urgency: 'normal', event: 'massline:throw' }),
  sfx_interdiction_groan: Object.freeze({ text: 'Something pulls at the jump.', urgency: 'high', event: 'jump:interdictionWarning' }),
  sfx_tumble_whoosh: Object.freeze({ text: 'A hull tumbles past.', urgency: 'normal', event: 'combat:tumbled' }),
  sfx_champion_arrive: Object.freeze({ text: 'A champion arrives.', urgency: 'high', event: 'swarm:bossIntro' }),
  sfx_boss_down: Object.freeze({ text: 'The boss goes down.', urgency: 'high', event: 'swarm:bossDown' }),
  sfx_death_sting: Object.freeze({ text: 'Your ship is lost.', urgency: 'high', event: 'player:death' }),
  sfx_haul_clank: Object.freeze({ text: 'Wreck lands.', urgency: 'normal', event: 'haul:grew' }),
  sfx_haul_whoosh: Object.freeze({ text: 'The haul flies.', urgency: 'normal', event: 'haul:launched' }),
  sfx_haul_anvil: Object.freeze({ text: 'Haul bursts.', urgency: 'high', event: 'haul:burst' }),
  sfx_haul_patter: Object.freeze({ text: 'Scrap scatters.', urgency: 'normal', event: 'haul:burst' }),
  sfx_haul_burst_small: Object.freeze({ text: 'Haul bursts.', urgency: 'high', event: 'haul:burst' }),
  sfx_haul_burst_mid: Object.freeze({ text: 'Haul bursts.', urgency: 'high', event: 'haul:burst' }),
  sfx_haul_burst_big: Object.freeze({ text: 'Haul bursts.', urgency: 'high', event: 'haul:burst' }),
});

export const KEY_SOUND_CAPTIONS = Object.freeze({
  sfx_comms_key_click: Object.freeze({ key: 'hail', text: 'Radio keys open.', urgency: 'speech', event: 'comms.key' }),
  sfx_lock_break: Object.freeze({ key: 'lockBreak', text: 'Target lock breaks.', urgency: 'high', event: 'lock.break' }),
  sfx_champion_arrive: Object.freeze({ key: 'bossPhase', text: 'A champion arrives.', urgency: 'high', event: 'swarm:bossIntro' }),
});

export function keyCaptionOn(settings, key) {
  const kc = settings && settings.accessibility ? settings.accessibility.keyCaptions : null;
  if (!kc || typeof kc !== 'object') return true;
  return kc[key] !== false;
}

export function localizedCaptionText(text, clock) {
  // English stays on the cheap literal path; other languages use the same reviewed
  // phrase/catalog pipeline as the rest of the interface, including its preview rules.
  const bearing = Number.isInteger(clock) && clock >= 1 && clock <= 12 ? clock : undefined;
  return formatCaptionText(text, bearing, currentGameLocale() === 'en-US' ? undefined : localizeText);
}

/** One line of a kind inside this window. A crowd of unheard cues shares it too, below the urgent ones. */
const CAPTION_GAP_S = 1.2;

function captionClockS(owner) {
  const ctx = owner.rt?.ctx;
  if (ctx?.state === 'running') return ctx.currentTime;
  // A stopped audio clock would hold every later line, and that is when words matter most.
  return owner._wallClockMs ? owner._wallClockMs() / 1000 : owner.state?.simTime ?? 0;
}

function saidWithin(recent, key, now) {
  const at = recent.get(key);
  return at !== undefined && now >= at && now - at < CAPTION_GAP_S;
}

/**
 * Put a cue in words. `voiced` is false when its sound was lost to a mute, a locked audio device or
 * a full voice pool: only authored words stand in for a sound, one per recipe wherever it came from.
 */
export function emitAdmittedRecipeCaption(owner, recipeId, recipe, opts, busName, voiced = true) {
  if (opts?.caption) {
    const { text, ...how } = opts.caption;
    owner._emitPresentationCaption(text, { channel: 'cue', ...how });
    return opts.caption;
  }
  const keyCap = KEY_SOUND_CAPTIONS[recipeId] || null;
  const keyOn = !!keyCap && keyCaptionOn(owner.state?.settings, keyCap.key);
  if (opts?.captionOwned || isUiBlipRecipe(recipeId) || RECEIPT_CAPTIONED.has(recipeId)) return null;
  // The comms bus captions through bark lines, except a key-sound recipe: the hail's radio-keys
  // click is caption-owned only when it punctuates a bark (blocked above), never on its own.
  if ((busName === 'comms' || busName === 'voice') && !keyCap) return null;
  if (keyCap && !keyOn) return null;
  if (!keyCap && owner.state?.settings?.accessibility?.captions === false) return null;
  const now = captionClockS(owner);
  const recent = owner.rt._recipeCaptionTimes ||= new Map();
  if (!voiced && saidWithin(recent, recipeId, now)) return null;
  const player = owner.state?.entities?.get?.(owner.state.playerId);
  const listener = player?.pos ? { ...player.pos, rot: player.rot } : null;
  let caption = captionForGameplayRecipe(recipeId, recipe, { position: opts?.position, listener });
  if (!caption) return null;
  const rope = ROPE_CAPTIONS[recipeId];
  if (rope) {
    caption = Object.freeze({ ...caption, baseText: rope, authored: true,
      text: formatCaptionText(rope, caption.clock) });
  }
  const hero = HERO_RECIPE_CAPTIONS[recipeId];
  if (hero) {
    caption = Object.freeze({ ...caption, baseText: hero.text, authored: true, urgency: hero.urgency, event: hero.event,
      text: formatCaptionText(hero.text, caption.clock) });
  } else if (keyCap) {
    caption = Object.freeze({ ...caption, baseText: keyCap.text, authored: true, urgency: keyCap.urgency, event: keyCap.event,
      text: formatCaptionText(keyCap.text, caption.clock) });
  }
  // fh2-mix-heavy-tow-attach: a heavy latch reads heavier in words too, so the distinction
  // survives mute and reduced motion (where a pitch drop alone cannot be seen/heard apart).
  // Only an explicitly mass-carrying play opts in; a bare latch keeps "Line's on." exactly.
  if (recipeId === 'sfx.tetherLatch' && !hero && !keyCap) {
    const heaviness = Number.isFinite(opts?.attachHeaviness)
      ? opts.attachHeaviness
      : masslineAttachVoice(opts?.towMass).heaviness;
    if (heaviness >= MASSLINE_ATTACH_HEAVY_HEAVINESS) {
      caption = Object.freeze({ ...caption, baseText: MASSLINE_ATTACH_HEAVY_CAPTION, authored: true, urgency: 'high', event: 'massline.attach',
        text: formatCaptionText(MASSLINE_ATTACH_HEAVY_CAPTION, caption.clock) });
    }
  }
  const assertive = caption.urgency === 'high' || caption.urgency === 'warn';
  const key = `${recipeId}:${caption.clock || ''}`;
  if (voiced) {
    if (saidWithin(recent, key, now)) return null;
  } else {
    if (!caption.authored || (!assertive && saidWithin(recent, 'unheard', now))) return null;
    recent.set('unheard', now);
  }
  recent.set(key, now);
  recent.set(recipeId, now);
  while (recent.size > 128) recent.delete(recent.keys().next().value);
  owner._emitPresentationCaption(caption.baseText, {
    channel: 'cue', recipeId, authored: caption.authored, clock: caption.clock,
    keyCaption: keyCap ? keyCap.key : undefined,
    assertive,
    physical: recipe.category === 'weapon' || recipe.category === 'explosion',
    showVisible: recipe.category !== 'weapon' && recipe.category !== 'explosion',
  });
  return caption;
}
