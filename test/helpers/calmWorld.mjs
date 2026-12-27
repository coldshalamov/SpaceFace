import assert from 'node:assert/strict';

export const TICKS = Number(process.env.SOAK_TICKS) || 18000;

// A collision and its kill may arrive in either order, one tick apart.
// Keep the last tick per body in each stream instead of joining two event logs.
export function observeCalmContacts({ state, bus }, swarm) {
  const bumps = new Map();
  const deaths = new Map();
  let damage, death;
  bus.on('combat:collisionConsequence', receipt => {
    if (receipt.uncaused !== true) return;
    const id = receipt.targetId;
    if (swarm && receipt.impactDamage > 0) damage ??= { id, tick: state.tick, impactDamage: receipt.impactDamage };
    bumps.set(id, state.tick);
    if (Math.abs(state.tick - deaths.get(id)) <= 1) death ??= { id, tick: deaths.get(id) };
  });
  bus.on('entity:killed', ({ id }) => {
    if (id === state.playerId) return;
    deaths.set(id, state.tick);
    if (Math.abs(state.tick - bumps.get(id)) <= 1) death ??= { id, tick: state.tick };
  });
  return () => {
    assert.equal(damage, undefined, 'uncaused Swarm collision damage');
    assert.equal(death, undefined, 'non-player death from an uncaused collision');
  };
}

export async function assertCalmWorld({ swarm }) {
  process.env.SPACEFACE_PLAYER_STORE_DIR = '';
  const { bootHeadlessGame, BOT_FRAME_DT } = await import('../../src/testing/bots/harness.js');
  // The harness defaults to round one for Swarm. No device edges are sent on an empty tape.
  const rt = await bootHeadlessGame({ seed: 73311, swarm });
  try {
    const check = observeCalmContacts(rt, swarm);
    rt.bus.emit('debug:invulnerable', { on: true });
    rt.runTicks(TICKS, BOT_FRAME_DT);
    check();
  } finally { rt.dispose(); }
}
