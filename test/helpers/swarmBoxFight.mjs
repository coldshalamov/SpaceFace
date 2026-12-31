import { telekinesis } from '../../src/systems/telekinesis.js';
import { tumbleStates } from '../../src/systems/tumbleStates.js';
import { masslineThrow } from '../../src/systems/masslineThrow.js';
import { masslineImpactDamage } from '../../src/systems/masslineImpactDamage.js';
import { masslineImpacts } from '../../src/systems/masslineImpacts.js';
import { haul } from '../../src/systems/haul.js';
import { aftermathWrecks } from '../../src/systems/aftermathWrecks.js';
import { lineFight } from './swarmLineFight.mjs';

export const MIND = 'conjurer_strong_mind', KNOCK = 'bruiser_knockback', REEL = 'rigger_long_reel_rank';
const systems = {
  beforeContact: [telekinesis, tumbleStates],
  afterRope: [aftermathWrecks, masslineImpacts, masslineThrow, masslineImpactDamage, haul],
};

/** Real cursor edges, one input frame apiece. A right-drag draws a box. A left-drag throws it. */
export async function boxFight(t, seed, cards) {
  const h = await lineFight(t, seed, cards, systems);
  const { sim } = h, input = sim.registry.get('input');
  function mouse(button, pressed, x, z) {
    input.ingestLaneDomEvent({ type: 'cursorProjection', x, z, active: true });
    input.ingestLaneDomEvent({ type: pressed ? 'mousedown' : 'mouseup', button, cursorWorld: { x, z } });
    sim.step();
  }
  function box(x, z) {
    mouse(2, true, x - 22, z - 22);
    mouse(2, false, x + 22, z + 22);
  }
  function fling({ x, z }, dx = 0, dz = 240) {
    box(x, z);
    mouse(0, true, x, z);
    mouse(0, false, x + dx, z + dz);
    sim.step();
  }
  return Object.assign(h, { mouse, box, fling });
}
