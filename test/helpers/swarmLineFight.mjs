import assert from 'node:assert/strict';
import { actions } from '../../src/systems/actions.js';
import { flightV3 } from '../../src/systems/flightV3.js';
import { collisionConsequences } from '../../src/systems/collisionConsequences.js';
import { physics } from '../../src/core/physics.js';
import { tetherGameplay } from '../../src/systems/tetherGameplay.js';
import { flightKeyDownDescriptor, flightKeyUpDescriptor } from '../../src/core/inputCapture.js';
import { fight } from './swarmPowerFight.mjs';

/** Enter the room through its draft, with the Rope after combat and a live Rapier joint. */
export async function lineFight(t, seed, cards, { beforeContact = [], afterContact = [], afterRope = [] } = {}) {
  const h = fight(t, cards, { seed, beforeArena: [actions, flightV3, ...beforeContact, collisionConsequences, ...afterContact],
    beforeBattle: [physics], afterCombat: [tetherGameplay, ...afterRope] });
  const { sim, state } = h;
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  assert.ok(await sim.registry.get('physics').prepareBackend(state, { reset: true }));
  const input = sim.registry.get('input');
  let point = null;
  const down = code => input.ingestLaneDomEvent(flightKeyDownDescriptor(state, { code }, () => point));
  function catchAt(x, z) {
    sim.step(); // publish the fresh ships before the pick
    point = { x, z, active: true, pickId: null, pickGeneration: null };
    input.ingestLaneDomEvent({ type: 'cursorProjection', x, z, tetherPointer: point });
    down('KeyF');
    sim.step();
    input.ingestLaneDomEvent(flightKeyUpDescriptor({ code: 'KeyF' }));
    return state.entities.get(state.player.tether?.targetId);
  }
  return Object.assign(h, { catchAt, down });
}
