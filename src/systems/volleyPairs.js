import { isSwarmRun } from '../core/runState.js';
import { isRowId, lightGrabOf } from '../core/battle/lightGrab.js';
import { isHostileForAI } from '../ai/hostility.js';
import { swarmPairLive } from '../data/swarmRanks.js';

// Only the paid, mutable launch list reaches here. Keep a real central
// barrel for pointer aim. The side bolts swing across its bearing together
// twice a second, without moving their launch lanes through nearby cover.
export function sweepVolley(state, ship, roots) {
  if (!isSwarmRun(state.run) || !(ship.data?.gunnerSpinHeldS >= 2 - 1e-9) || !swarmPairLive(state.run, 'hailstorm')) return false;
  const center = (roots.length - 1) >> 1;
  const sweep = Math.sin(state.simTime * 4 * Math.PI) * (Math.PI / 15);
  for (let i = 0; i < roots.length; i++) {
    roots[i] = i === center ? { ...roots[i], lateralWu: 0 } : { ...roots[i], offsetRad: sweep };
  }
  return true;
}

export function announceVolleyKill(bus, bolt, hit) {
  const id = bolt.data.returnFire ? 'return_fire' : bolt.data.hailstorm ? 'hailstorm' : null;
  if (!id || (hit.brood ? hit.brood.mine : hit.impactTarget?.type !== 'ship' && hit.impactTarget?.type !== 'drone')) return;
  const pos = hit.pos || bolt.pos;
  bus?.emit('swarm:pair', { id, x: pos.x, z: pos.z });
}

// combat:damage is pooled and can arrive during a sweep. Remember the
// specific two lives, then aim at the attacker on the next weapon step.
export function bindReturnFire(host, on) {
  const { state } = host;
  let pending = null, readyAt = -Infinity;
  function clear() { pending = null; readyAt = -Infinity; }
  for (const event of ['run:started', 'run:ended', 'save:restoring']) on(event, clear);
  const live = () => state.mode === 'flight' && state.run?.phase === 'active'
    && isSwarmRun(state.run) && swarmPairLive(state.run, 'return_fire');
  function shooter(pilot, id) {
    if (!pilot?.alive || id == null) return null;
    const body = isRowId(id) ? lightGrabOf(state)?.aim(id) : state.entities.get(id);
    return body?.alive && (body.type === 'ship' || body.type === 'drone')
      && isHostileForAI(state, pilot, body) ? body : null;
  }
  on('combat:damage', hit => {
    if (hit?.targetId !== state.playerId || !(hit.shieldDamage > 0) || pending || state.tick < readyAt || !live()) return;
    const pilot = state.entities.get(state.playerId);
    const body = shooter(pilot, hit.origin?.lightShooter ?? hit.attackerId);
    if (!body || (hit.bolt?.sourceLife != null && hit.bolt.sourceLife !== body.occupantGeneration)
      || (hit.targetGeneration != null && pilot.occupantGeneration !== hit.targetGeneration)) return;
    pending = { tick: state.tick, wave: state.run.wave, pilot: pilot.id, life: pilot.occupantGeneration,
      id: body.id, gen: body.occupantGeneration };
    readyAt = state.tick + 15;
  });
  return () => {
    if (!pending || pending.tick === state.tick) return;
    const shot = pending;
    pending = null;
    if (!live() || shot.wave !== state.run.wave || shot.pilot !== state.playerId || state.tick !== shot.tick + 1) return;
    const pilot = state.entities.get(shot.pilot);
    const body = shooter(pilot, shot.id);
    if (body && body.occupantGeneration === shot.gen && pilot.occupantGeneration === shot.life) host._answerFire(pilot, body);
  };
}
