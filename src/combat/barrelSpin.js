// Rotary barrels: slow to start, up to speed after def.spinUpS of held trigger, coasting back down.
// You hear them before you feel them, so the wind-up reads as the gun's weight and not as lag.
const AT_REST = 0.2;      // share of the full rate from standing barrels

/** Fire-rate share right now. 1 for every gun without rotary barrels. */
export const barrelSpin = (def, w) => (def?.spinUpS ? AT_REST + (1 - AT_REST) * (w._spinS || 0) / def.spinUpS : 1);

/** Turn the barrels one step and send the wind-up and the run-down to the speakers, once each. */
export function turnBarrels(w, def, held, dt, pos, bus) {
  if (!def?.spinUpS) return;
  const was = w._spinS || 0;
  w._spinS = Math.max(0, Math.min(def.spinUpS, was + (held ? dt : -dt)));
  const up = !!held, share = was / def.spinUpS;
  if (up === !!w._spinHeard) return;
  // Feathering the trigger with the barrels already turning is one long sound, not a row of starts.
  if (up ? share < 0.5 : share > 0.35) {
    bus?.emit('emergent:audio', { id: up ? 'sfx_emergent_barrels_up' : 'sfx_emergent_barrels_down', x: pos.x, z: pos.z, gain: up ? 0.7 : 0.55 });
  }
  w._spinHeard = up;
}
