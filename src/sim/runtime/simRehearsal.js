// A short throwaway fight run inside the sim worker before the real game exists, so the engine
// has compiled and optimised the combat paths (weapon volleys, projectiles and impacts, enemy AI
// and counterplay, line checks, powers, deaths and wrecks) before the player's first fight.
// Without it each of those paths is compiled the first time it runs in play, inside a step,
// which is where the worst steps of a session came from.
//
// The rehearsal is its own host with its own state, bus, rng and entities; nothing it does
// reaches the real game. Storage it writes lands in the realm's staged snapshot, which the
// caller clears before the real init stages the player's keys. The player's shared save store
// (the loopback drawer both shells read) is held shut for the whole rehearsal, including its save
// system's async boot sync: a mirror PUT is a network write the caller cannot clear, and it was
// how the rehearsal's checkpoint opening reached a brand-new player's door as "Resume round 3".
import { createSimCommandRing, pushLaneCommand } from './simCommandChannel.js';
import { holdSharedPlayerStore } from '../../save/sharedPlayerStore.js';
import { createBus } from '../../core/eventBus.js';
import { SWARM_RULESET } from '../../data/swarmMode.js';
import { crucibleSetupFor, requestCrucibleRun } from '../../ui/crucibleLaunch.js';

const now = () => (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now());
const macrotask = () => new Promise((resolve) => { setTimeout(resolve, 0); });

// The rehearsal host's save system starts an async shared-store sync at init (collect, merge,
// mirror). Under the hold it finds no store, but its tail still ends in a push call; let it finish
// while the hold is open, bounded so a stuck sync can never hold the boot.
async function settleRehearsalSaveSync(lane, budgetMs = 2000) {
  const save = lane && lane.host && lane.host.registry && typeof lane.host.registry.get === 'function'
    ? lane.host.registry.get('save') : null;
  if (!save || typeof save.isSharedStoreSyncPending !== 'function') return;
  const until = now() + budgetMs;
  while (save.isSharedStoreSyncPending() && now() < until) await macrotask();
}

function swarmOptions() {
  const bus = createBus();
  let opts = null;
  bus.on('game:new', (payload) => { opts = structuredClone(payload); });
  const setup = crucibleSetupFor({ starterId: 'ricochet_runner', arenaId: 'helios_core', ruleset: SWARM_RULESET, seed: 73311, startWave: 3 });
  // The rehearsal flies the ordinary launch route, so its fresh start must be marked: a real
  // player's Swarm Launch clears the stale resume slot, but this throwaway fight must not.
  if (setup && setup.value && typeof setup.value === 'object') setup.value.bootRehearsal = true;
  if (!setup || !setup.ok || !requestCrucibleRun(bus, setup, SWARM_RULESET)) return null;
  return opts;
}

/**
 * Run the rehearsal. Bounded by budgetMs of wall time; never throws.
 * @returns {{ ok: boolean, ms: number, steps: number, peakEntities: number, reason?: string }}
 */
export async function rehearseSimWorkload(createSimHost, { scenarioContract = null, steps = 120, budgetMs = 3000 } = {}) {
  const t0 = now();
  let lane = null;
  let stepped = 0;
  let peak = 0;
  let bootMs = 0; let activeAt = -1; let shots = 0; let deaths = 0;
  const releaseStore = holdSharedPlayerStore();
  try {
    const opts = swarmOptions();
    if (!opts) return { ok: false, ms: now() - t0, steps: 0, peakEntities: 0, reason: 'no-setup' };
    lane = createSimHost();
    const ready = await lane.init({ profile: 'production', seed: 73311, scenarioContract });
    const ring = createSimCommandRing();
    let ackEnd = ready && ready.initRebuild ? ready.initRebuild.end : 0;
    let tick = 0;
    const send = async (n, ...commands) => {
      for (const command of commands) pushLaneCommand(ring, command);
      const reply = await lane.tick({ tick: ++tick, steps: n, ackJournalEnd: ackEnd, commands: ring.drain() });
      ackEnd = (reply && reply.journal && reply.journal.end) ?? (reply && reply.rebuild && reply.rebuild.end) ?? ackEnd;
      stepped += reply.stepsExecuted;
      return reply;
    };
    const boot = await send(0, { kind: 'mode', mode: 'loading' },
      { kind: 'rpc', id: 'rehearsal-boot', op: 'newGameBoot', args: { opts } });
    const ack = boot && boot.rpcAcks && boot.rpcAcks.find((row) => row.id === 'rehearsal-boot');
    if (!ack || !ack.result || ack.result.ok !== true) return { ok: false, ms: now() - t0, steps: stepped, peakEntities: 0, reason: 'boot' };
    const state = lane.host.state;
    bootMs = now() - t0;
    lane.host.bus.on('entity:killed', () => { deaths++; });
    lane.host.bus.on('entity:spawned', (p) => { if (p && (p.type === 'projectile' || (p.entity && p.entity.type === 'projectile'))) shots++; });
    // This checkpoint deals two catch-up hands. Going straight to flight
    // leaves the host stuck in draft. Resolve each through the normal dealer.
    const { bus } = lane.host;
    const banked = state.run?.pilot?.banked ?? 0;
    for (let i = 0; i < banked && state.run?.pilot?.offer; i++) {
      bus.emit('run:pilotCardRequested', { index: 0 });
    }
    if (state.run?.pilot?.offer) throw new Error('rehearsal hand rejected');
    await send(0, { kind: 'busEmit', emit: 'run:draftPickRequested', payload: { offerId: null } });
    await send(1, { kind: 'mode', mode: 'flight' });
    // No presentation host owns the round intro in this realm.
    if (state.run?.phase === 'wave_intro') {
      bus.emit('run:waveIntroComplete', {});
      await send(1);
    }
    if (state.run?.phase !== 'active') throw new Error('rehearsal round did not start');

    const key = (type, code) => ({ kind: 'domEvent', d: { type, code, key: code.replace(/^Key|^Digit/, '').toLowerCase(), repeat: false } });
    const aim = () => {
      const player = state.entities.get(state.playerId);
      let best = null; let bestD = Infinity;
      for (const e of state.entityList) {
        if (!e || e.alive === false || e.type !== 'ship' || e.id === state.playerId || !e.pos || !player || !player.pos) continue;
        const d = (e.pos.x - player.pos.x) ** 2 + (e.pos.z - player.pos.z) ** 2;
        if (d < bestD) { bestD = d; best = e; }
      }
      const p = best ? best.pos : (player && player.pos) || { x: 0, z: 0 };
      return { kind: 'domEvent', d: { type: 'cursorProjection', x: p.x, z: p.z } };
    };
    activeAt = stepped;
    await send(0, key('keydown', 'KeyW'), { kind: 'domEvent', d: { type: 'mousedown', button: 0 } });
    const powers = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5'];
    let beat = 0;
    while (stepped < steps && now() - t0 < budgetMs) {
      const turn = beat % 4 === 0 ? 'KeyA' : beat % 4 === 2 ? 'KeyD' : null;
      const power = powers[beat % powers.length];
      const commands = [aim()];
      if (turn) commands.push(key('keydown', turn));
      if (beat % 3 === 0) commands.push(key('keydown', power));
      const press = await send(Math.min(6, steps - stepped), ...commands);
      if (!press.stepsExecuted) break;
      const release = [aim()];
      if (turn) release.push(key('keyup', turn));
      if (beat % 3 === 0) release.push(key('keyup', power));
      await send(Math.min(6, steps - stepped), ...release);
      beat++;
      const live = state.entityList ? state.entityList.length : 0;
      if (live > peak) peak = live;
    }
    await send(0, key('keyup', 'KeyW'), { kind: 'domEvent', d: { type: 'mouseup', button: 0 } });
    return { ok: shots > 0, ms: now() - t0, bootMs, activeAt, steps: stepped, peakEntities: peak, shots, deaths };
  } catch (err) {
    return { ok: false, ms: now() - t0, steps: stepped, peakEntities: peak, reason: String(err && err.message || err).slice(0, 160) };
  } finally {
    try { await settleRehearsalSaveSync(lane); } catch (_) { /* bounded; never fails the boot */ }
    try { if (lane) lane.shutdown(); } catch (_) { /* a rehearsal never fails the boot */ }
    // Shutdown's exit save and any listener it wakes run inside the hold too.
    await macrotask();
    releaseStore();
  }
}
