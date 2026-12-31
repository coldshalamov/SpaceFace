// Which rock the rover would go down on, and what the control for it is called in the player's
// hands. The key, the wheel's Rover slice and the phone's Rover power all ask here.
import { BINDINGS, gamepadGlyphForAction, getPromptDevice } from './bindings.js';

export const DRILL_MASSLINE_DEF_IDS = new Set(['tether_standard', 'attachment_massline']);
/** Surface-to-surface metres the rover can be set down across. */
export const ROVER_REACH = 220;

const liveAsteroid = (state, id) => {
  const e = id == null ? null : state.entities?.get?.(id);
  return e && e.type === 'asteroid' && e.alive ? e : null;
};

export function playerDrillLines(state) {
  return Object.values(state.combat?.attachments?.byId || {}).filter((att) => att
    && att.state === 'active' && att.ownerId === state.playerId && DRILL_MASSLINE_DEF_IDS.has(att.defId));
}

/** The rock already on the Line. It is the drill authority whatever is selected. */
export function ropedAsteroid(state) {
  for (const line of playerDrillLines(state)) {
    const rock = liveAsteroid(state, line.targetId);
    if (rock) return rock;
  }
  return null;
}

/** Metres between the hull and the rock's surface, or Infinity when either has no position. */
export function roverGap(state, rock) {
  const me = state.entities?.get?.(state.playerId);
  if (!me?.pos || !rock?.pos) return Infinity;
  return Math.hypot(rock.pos.x - me.pos.x, rock.pos.z - me.pos.z) - (rock.radius || 0) - (me.radius || 0);
}

/** The rock the player means: roped, then selected, then under the mining lock, then nearest in reach. */
export function roverRock(state) {
  const named = ropedAsteroid(state) || liveAsteroid(state, state.player?.targetId)
    || liveAsteroid(state, state.player?.miningTargetId);
  if (named) return named;
  let nearest = null;
  let best = ROVER_REACH;
  for (const e of state.entityList || []) {
    if (!e || e.alive === false || e.type !== 'asteroid') continue;
    const gap = roverGap(state, e);
    if (gap < best) { best = gap; nearest = e; }
  }
  return nearest;
}

export const roverInReach = (state) => roverGap(state, roverRock(state)) <= ROVER_REACH;

/** The control's name, and the same thing as an instruction. */
export function roverControl(device = getPromptDevice()) {
  if (device === 'touch') return { name: 'Rover', press: 'tap More, Gear, Rover' };
  if (device === 'gamepad') {
    const wheel = gamepadGlyphForAction('contextWheel');
    return { name: 'Rover', press: wheel ? `hold ${wheel} and choose Rover` : 'open the wheel and choose Rover' };
  }
  return { name: BINDINGS.drill.label, press: `press ${BINDINGS.drill.label}` };
}
