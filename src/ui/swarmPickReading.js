import { swarmGunPick } from '../combat/swarmGunPick.js';
import { TELEKINESIS_BASE_BOXES } from '../data/telekinesis.js';
import { swarmPlayerMods } from '../systems/runModifierReads.js';
import { controlPrompt, telekinesisControls } from './controlPrompts.js';
import {
  SWARM_RANK_SHOT_ID, SWARM_RANK_BOUNCE_ID, SWARM_RANK_FLAME_ID, swarmRankStep,
  SWARM_RANK_LONG_REEL_ID, SWARM_RANK_LONG_REEL_PER_RANK, SWARM_RANK_WIDE_ID, SWARM_RANK_MIND_ID,
  SWARM_RANK_RAPID_ID, SWARM_RANK_RAPID_PER_RANK,
} from '../data/swarmRanks.js';

function scaleChange(label, held, step, base = 1) {
  const percent = rank => Math.round(100 * base * (1 + rank * step));
  return { change: `${label} ${percent(held)}% → ${percent(held + 1)}%` };
}

// Keep the dealt face and the fitted-gun calculation stable while the pilot switches devices.
// Pad and touch throw one reference-size box. Wide Mind buys them the same extra force per
// rank (telekinesisBoxBudget), but asking for another box would CANCEL the catch.
export function swarmPickControls(state, face, device, opening) {
  const { id, rank } = face;
  let { text, change } = face;
  let cue = '';
  if (id === SWARM_RANK_WIDE_ID && rank && device !== 'kbm' && state.run?.ruleset === 'swarm') {
    text = 'Throw boxed ships harder.';
    change = scaleChange('Force', rank.held, 1 / TELEKINESIS_BASE_BOXES).change;
  }
  if (opening) {
    if (id === SWARM_RANK_RAPID_ID || (id === SWARM_RANK_SHOT_ID && face.volley)) {
      const fire = controlPrompt('fire', device, state);
      if (fire) cue = device === 'touch' ? `Hold ${fire} and drag to aim.` : `Hold ${fire} to shoot.`;
    } else if (id === SWARM_RANK_LONG_REEL_ID) {
      const rope = controlPrompt('tether', device, state);
      if (rope) cue = `Tap ${rope} to catch. Tap again to cut.`;
    } else if (id === SWARM_RANK_MIND_ID || id === SWARM_RANK_WIDE_ID) {
      const { box, fire, cancel } = telekinesisControls(state, device);
      if (box && fire) {
        cue = device === 'kbm' ? `Drag ${box} to box, ${fire} to throw. ${cancel} cancels.`
          : device === 'touch' ? `Tap ${box} to box or cancel. Drag ${fire} to throw.`
            : `${box} to box or cancel. Hold ${fire}, aim and release.`;
      }
    }
  }
  return { text, change, cue };
}

export function swarmPickReading(state, id, held) {
  const run = state?.run;
  if (run?.ruleset !== 'swarm') return null;
  if (id === SWARM_RANK_LONG_REEL_ID) {
    return scaleChange('Winch', held, SWARM_RANK_LONG_REEL_PER_RANK, swarmPlayerMods(state).reelRateMult);
  }
  if (id === SWARM_RANK_WIDE_ID) {
    const boxes = TELEKINESIS_BASE_BOXES + held;
    return { change: `Boxes ${boxes} → ${boxes + 1}` };
  }
  if (id === SWARM_RANK_RAPID_ID) return scaleChange('Output', held, SWARM_RANK_RAPID_PER_RANK);
  const effect = swarmGunPick(state, run, id);
  if (!effect) return null;
  if (id === SWARM_RANK_FLAME_ID) {
    if (effect.active) {
      if (!held && effect.from > 0) {
        return { change: `Stacks ${effect.from} → ${effect.to}`, text: 'Each hit adds more fire.' };
      }
      return null; // Standard ignition, spread and trails use the rank's own line.
    }
    const change = `Burn ${effect.gripBefore / 60}s → ${effect.gripAfter / 60}s`;
    if (effect.ignites) return { change, text: 'Guns already ignite ships and now Telekinesis does too.' };
    const text = held === 0 ? 'Telekinesis ignites boxed ships'
      : held === 1 ? 'Boxed ships spread fire on contact' : 'Boxed ships leave trails of fire';
    return { change, text: text + ' while guns stay unchanged.' };
  }
  if (!effect.compatible) return { volley: null, text: 'No fitted gun can use this rank yet.' };
  const { from, to, steer, burst } = effect;
  if (id === SWARM_RANK_SHOT_ID) {
    if (from === to) return { volley: null, text: 'Adds a rank even at the volley limit.' };
    return { volley: { before: from, after: to }, text: swarmRankStep(id, to - 1) };
  }
  const bounce = id === SWARM_RANK_BOUNCE_ID;
  const reading = { change: `${bounce ? 'Bounces' : 'Passes'} ${from} → ${to}` };
  if (from === held && to === held + 1) return reading;
  if (bounce) {
    reading.text = steer ? 'Bounces now turn toward a ship.'
      : from === to ? 'Adds a rank even at the bounce limit.'
        : `Up to ${to} bounces off rocks and walls.`;
  } else {
    reading.text = burst ? 'Shots now burst in the fourth ship.'
      : from === to ? 'Adds a rank even at the pierce limit.'
        : `Shots punch through ${to} ships.`;
  }
  return reading;
}
