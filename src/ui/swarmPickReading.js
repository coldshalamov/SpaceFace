import { swarmGunPick } from '../combat/swarmGunPick.js';
import {
  SWARM_RANK_SHOT_ID, SWARM_RANK_BOUNCE_ID, SWARM_RANK_FLAME_ID, swarmRankStep,
  SWARM_RANK_LONG_REEL_ID, SWARM_RANK_LONG_REEL_PER_RANK,
  SWARM_RANK_RAPID_ID, SWARM_RANK_RAPID_PER_RANK,
} from '../data/swarmRanks.js';

function scaleChange(label, held, step) {
  const percent = rank => Math.round(100 * (1 + rank * step));
  return { change: `${label} ${percent(held)}% → ${percent(held + 1)}%` };
}

export function swarmPickReading(state, id, held) {
  const run = state?.run;
  if (run?.ruleset !== 'swarm') return null;
  if (id === SWARM_RANK_LONG_REEL_ID) return scaleChange('Reach', held, SWARM_RANK_LONG_REEL_PER_RANK);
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
    if (effect.ignites) return { change, text: 'Guns already ignite ships. Now Telekinesis does too.' };
    const text = held === 0 ? 'Telekinesis ignites boxed ships.'
      : held === 1 ? 'Boxed ships spread fire on contact.' : 'Boxed ships leave trails of fire.';
    return { change, text: text + ' Guns unchanged.' };
  }
  if (!effect.compatible) return { volley: null, text: 'Adds a rank. No fitted gun can use it yet.' };
  const { from, to, steer, burst } = effect;
  if (id === SWARM_RANK_SHOT_ID) {
    if (from === to) return { volley: null, text: 'Already at the volley limit. Adds a card rank.' };
    return { volley: { before: from, after: to }, text: swarmRankStep(id, to - 1) };
  }
  const bounce = id === SWARM_RANK_BOUNCE_ID;
  const reading = { change: `${bounce ? 'Bounces' : 'Passes'} ${from} → ${to}` };
  if (from === held && to === held + 1) return reading;
  if (bounce) {
    reading.text = steer ? 'Bounces now turn toward a ship.'
      : from === to ? 'Already at the bounce limit. Adds a card rank.'
        : `Up to ${to} bounces off rocks and walls.`;
  } else {
    reading.text = burst ? 'Shots now burst in the fourth ship.'
      : from === to ? 'Already at the pierce limit. Adds a card rank.'
        : `Shots punch through ${to} ships.`;
  }
  return reading;
}
