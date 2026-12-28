// Read-only Crucible toy guidance. Fittings choose the toy; combat owns its readiness.
import { WEAPON_BY_ID as weapons } from '../data/weapons.js';
import { MODULE_BY_ID as modules } from '../data/modules.js';
import { ATTACK_TRAIT_BY_ID } from '../data/attackTraits.js';
import { resolveActionLabel } from '../data/inputBindingLabels.js';
import { verbBindingLabel } from '../onboarding/verbSpeech.js';
import { getPromptDevice } from './bindings.js';


function binding(state, action) {
  const device = state?.input?.promptDevice || getPromptDevice();
  if (action === 'countermeasure') {
    if (device === 'touch') return 'More → Gear → Decoy';
    return verbBindingLabel(state, action, device, { keyboardFallback: false }) || 'unbound';
  }
  if (device === 'gamepad') return verbBindingLabel(state, action, device, { keyboardFallback: false }) || 'unbound';
  if (device === 'touch' && action === 'fire') return 'Fire button';
  return resolveActionLabel(state || {}, action, { arrows: 'word', empty: 'unbound' });
}

/** Activation only: an offer is not fitted yet and must not claim to be ready. */
export function crucibleFittingDescription(defId, state) {
  const fire = () => binding(state, 'fire');
  if (defId === 'wpn_snarl_s') return `Snarl — fires with guns (${fire()})`;
  if (defId === 'mod_bank_shot') {
    return `Banking — primary fire (${fire()})`;
  }
  if (defId === 'wpn_sticky_detonator') return `Primary fire — ${fire()} plant · ${binding(state, 'chargeDetonate')} detonate`;
  if (defId === 'tool_grav_anchor' || defId === 'tool_quantum_sympathy') return `Primary fire — ${fire()} hit two different bodies`;
  if (defId === 'tool_polarity_inverter') return `Primary fire — ${fire()} alternate positive / negative tags`;
  const mod = modules.get(defId);
  const mods = mod?.mods || {};
  if (mod?.slotType === 'mining') return `Mining beam — hold ${binding(state, 'mine')} on a resource body`;
  if (mods.repulsionTrap) return `Plate — ${binding(state, 'chargeThrow')} · Trap — ${binding(state, 'brake')}+${binding(state, 'chargeThrow')}`;
  if (mods.impulseChargeCapacity) {
    return `Charges — ${binding(state, 'chargeThrow')} throw · ${binding(state, 'chargeDetonate')} detonate`;
  }
  if (weapons.has(defId) || ATTACK_TRAIT_BY_ID[defId]) return `Primary fire — ${fire()}`;
  // The HUD names the power "Rope" (ui/powerRail.js); the card says what the HUD says.
  if (mods.masslineHeadId || mods.tetherReelRateMult || mods.tetherSpoolMult) {
    return `Rope — ${binding(state, 'tether')} latch / hold to control`;
  }
  if (mods.boostTopSpeedPct) return `Boost — ${binding(state, 'boost')}`;
  if (mods.phaseBlink) return `Blink — hold ${binding(state, 'boost')} to aim, release to jump`;
  if (mods.heroManeuver === 'pinball_rush') return `Pinball Rush — hold ${binding(state, 'boost')} to charge and aim · release to dash`;
  if (mods.swingDrive) return `Swing — ${binding(state, 'boost')} while a rope is taut`;
  if (mods.droneBay) return 'Drone bay — deploy and manage drones in Automation';
  if (mods.countermeasure) return `Countermeasure — ${binding(state, 'countermeasure')}`;
  if (mods.cloakBaseRadius) return `Cloak — ${binding(state, 'cloak')} toggle`;
  if (mods.ramDamageDealtMult) return 'Ram — fly into a hull';
  if (mods.hullBurst) return `Boost — ${binding(state, 'boost')} powers the nose; release to stop`;
  return mod ? 'Always active while fitted' : '';
}
