// Shared production simulation host for regression tools. The host owns boot, explicit-step
// directives, save reload, hashing and teardown; callers drive input through the live input system.
import { newGameDoor } from '../../src/core/newGameBoot.js';
import { createSimHost } from '../lib/simWorkerHost.mjs';
import { createSimCommandRing, pushLaneCommand } from '../../src/sim/runtime/simCommandChannel.js';
import { snapshotSimState } from '../../src/core/simSnapshot.js';
import { installRealmFs } from '../../src/sim/runtime/simRealm.js';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

installRealmFs({ readFileSync, resolve, root: resolve(dirname(fileURLToPath(import.meta.url)), '..', '..') });

export async function bootSimHost({ seed = 47, boot = { kind: 'adventure' }, scenarioContract = null, systemProfile = null, initExtra = {}, hostOptions = undefined } = {}) {
  const lane = createSimHost(hostOptions);
  const door = boot ? newGameDoor(boot.kind === 'swarm' ? boot.opts : null) : null;
  const ready = await lane.init({ profile: 'production', seed, door, scenarioContract, systemProfile, ...initExtra });
  const ring = createSimCommandRing();
  let ackEnd = ready && ready.initRebuild ? ready.initRebuild.end : 0;
  let directiveTick = 0;
  let currentBoot = boot;

  const h = {
    lane,
    host: lane.host,
    state: lane.host.state,
    bus: lane.host.bus,
    registry: lane.host.registry,
    runtime: lane.host.runtime,
    input: lane.host.registry && lane.host.registry.get ? lane.host.registry.get('input') : null,
    onDirective: null,
  };

  h.send = async (n, ...commands) => {
    for (const command of commands) pushLaneCommand(ring, command);
    const directive = { tick: ++directiveTick, steps: n, ackEnd, commands: ring.drain() };
    if (h.onDirective) h.onDirective(directive, commands, h.state.timeScale);
    const reply = await lane.tick(directive);
    ackEnd = (reply && reply.journal && reply.journal.end) ?? (reply && reply.rebuild && reply.rebuild.end) ?? ackEnd;
    // The page drains these after every tick; left alone, the 128-edge ledger fills and the next trigger pull throws.
    const receipts = h.input?.peekFlightActionReceipts?.();
    if (receipts?.length) h.input.acknowledgeFlightActions(receipts.at(-1).sequence);
    return reply;
  };
  h.step = (n) => h.send(n);

  const bootOnce = async (spec) => {
    const opts = spec.kind === 'swarm' ? spec.opts : { seed };
    const commands = [...(spec.beforeCommands || []),
      { kind: 'mode', mode: 'loading' },
      { kind: 'rpc', id: `simhost-boot-${++directiveTick}`, op: 'newGameBoot', args: { opts } }];
    const rpcId = commands.at(-1).id;
    const reply = await h.send(0, ...commands);
    const ack = reply && reply.rpcAcks && reply.rpcAcks.find((row) => row.id === rpcId);
    if (!ack || !ack.result || ack.result.ok !== true) throw new Error('sim host boot refused: ' + JSON.stringify(ack).slice(0, 300));
    if (spec.kind === 'scenario47a') await h.fixture47a();
    return ack.result;
  };

  h.enterFlight = async ({ steps = 0 } = {}) => {
    const reply = await h.send(steps, { kind: 'mode', mode: 'flight' });
    if (h.state.physicsRuntime?.diagnostics?.sg02Ready !== true) throw new Error('sim host entered flight before SG-02 was ready');
    return reply;
  };

  h.reboot = async (nextBoot = currentBoot) => {
    currentBoot = nextBoot;
    return bootOnce(currentBoot);
  };

  h.reload = async (envelope = null, source = 'simhost-reload') => {
    const saveSys = h.registry.get('save');
    envelope = envelope || saveSys.serialize(source);
    const ok = await saveSys.loadEnvelope(envelope, source);
    if (ok) {
      // The async restore lane finishes across lane steps (its save:restoring helm
      // retire fires mid-restore). Production gates flight behind the loading veil
      // until then; mirror it here so the first caller step samples input against
      // the restored world instead of racing the retire.
      for (let guard = 0; guard < 1200; guard += 1) {
        if (saveSys._restoring !== true && h.state.restoreInProgress !== true) break;
        await h.send(1);
      }
      const { preparePhysicsBackend } = await import('../../src/sim/runtime/simScenarioDriver.js');
      await preparePhysicsBackend(h.registry, h.state, 'rapier-dynamic', {
        reset: true,
        sg02Snapshot: envelope.data && envelope.data.physics,
      });
      if (h.state.mode === 'loading') {
        const { applyLaneMode } = await import('../../src/core/simLaneCommands.js');
        applyLaneMode(h.state, h.bus, 'flight');
      }
    }
    return { ok, tick: h.state.tick, envelope };
  };

  h.hash = async () => {
    const { hashSnapshot } = await import('../../src/sim/runtime/simScenarioDriver.js');
    return hashSnapshot(snapshotSimState(h.state));
  };


  h.tape47a = (frames = [], steer = null) => {
    const ordered = frames.map((frame) => ({
      tick: frame.tick,
      input: frame.input || {},
      commands: Array.isArray(frame.commands) ? frame.commands : [],
    })).sort((a, b) => a.tick - b.tick);
    let index = 0;
    let current = ordered[0] ? ordered[0].input : {};
    let sent = null;
    let groupKey = null;
    let releaseBoostClick = false;
    // Fresh tapes own their initial connected sample. A resumed prefix
    // starts behind the same held-input fence as a mid-tape reload.
    let releaseStick = h.state.tick > 0;
    const padFrame = (input, clickBoost = false) => {
      const buttons = Array.from({ length: 17 }, () => ({
        pressed: false, touched: false, value: 0,
      }));
      if (input.fire) buttons[7] = { pressed: true, touched: true, value: 1 }; // R2
      if (clickBoost) buttons[10] = { pressed: true, touched: true, value: 1 }; // L3
      if (input.brake) buttons[15] = { pressed: true, touched: true, value: 1 }; // D-pad right
      return { type: 'gamepadFrame', promptDevice: 'gamepad', frame: { captureMode: false, pads: [{
        id: 'simhost-47a-tape', index: 0, mapping: 'standard', connected: true,
        axes: [Number(input.moveX) || 0, -(Number(input.moveZ) || 0), 0, 0],
        buttons,
        timestamp: 0,
      }] } };
    };
    const sendInput = (input) => {
      // The tape records a level. The live stick button toggles boost on a
      // rising edge, so click it for one tick only when that level changes.
      releaseBoostClick = !!input.boost !== !!h.state.input.boost;
      h.input.ingestLaneDomEvent(padFrame(input, releaseBoostClick));
      const player = h.state.entities.get(h.state.playerId);
      const angle = Number(input.aimAngle) || 0;
      const origin = player && player.pos ? player.pos : { x: 0, z: 0 };
      h.input.ingestLaneDomEvent({ type: 'cursorProjection',
        x: origin.x + Math.cos(angle) * 1000,
        z: origin.z + Math.sin(angle) * 1000 });
      const nextGroup = input.fireGroup == null ? null : `Digit${input.fireGroup}`;
      if (groupKey && groupKey !== nextGroup) h.input.ingestLaneDomEvent({ type: 'keyup', code: groupKey, key: groupKey.replace(/^Digit/, ''), repeat: false });
      if (nextGroup && groupKey !== nextGroup) h.input.ingestLaneDomEvent({ type: 'keydown', code: nextGroup, key: nextGroup.replace(/^Digit/, ''), repeat: false });
      groupKey = nextGroup;
    };
    const pendingBranches = [];
    const applyBranchCommands = (commands) => {
      if (!commands.length) return;
      const helpers = h.runtime.getHelpers();
      if (!helpers || typeof helpers.applyScenarioBranch !== 'function') {
        throw new Error('golden tape scenarioBranch commands require the SG-05 applyScenarioBranch helper');
      }
      for (const command of commands) {
        const result = helpers.applyScenarioBranch(command.branchId, {
          source: command.source || 'golden-tape',
        });
        if (result && result.ok) continue;
        if (result && result.reason === 'branch_locked') {
          // Production scenarioRuntime is a 2 Hz calendar owner. A tape frame can land inside
          // the short window before its next scheduled beat handoff; keep the policy command
          // pending instead of weakening the authored scenario lock.
          pendingBranches.push(command);
          continue;
        }
        throw new Error(`golden tape scenarioBranch rejected: ${command.branchId} (${result && result.reason || 'unknown'})`);
      }
    };
    return {
      releaseControls() { releaseStick = true; },
      async apply(tick) {
        if (releaseBoostClick) {
          h.input.ingestLaneDomEvent(padFrame(current));
          releaseBoostClick = false;
        }
        while (index < ordered.length && ordered[index].tick <= tick) {
          current = ordered[index].input || {};
          const commands = ordered[index].commands || [];
          index++;
          if (commands.length) {
            const { applyTapeCommands } = await import('../../src/sim/runtime/simScenarioDriver.js');
            applyTapeCommands(h.state, h.runtime.getHelpers(), commands.filter((command) => command && command.kind !== 'scenarioBranch'));
            applyBranchCommands(commands.filter((command) => command && command.kind === 'scenarioBranch'));
          }
        }
        if (pendingBranches.length) {
          const retry = pendingBranches.splice(0, pendingBranches.length);
          applyBranchCommands(retry);
        }
        const input = releaseStick ? {} : steer?.(tick, current) ?? current;
        if (releaseStick || !sent || (sent !== input && ['moveX', 'moveZ', 'brake', 'boost', 'fire', 'aimAngle', 'fireGroup']
          .some(key => (sent[key] || 0) !== (input[key] || 0)))) sendInput(input);
        releaseStick = false;
        sent = input;
        return input;
      },
      finish() {
        if (pendingBranches.length) {
          throw new Error(`golden tape scenarioBranch never unlocked: ${pendingBranches.map((command) => command.branchId).join(', ')}`);
        }
      },
    };
  };

  h.fixture47a = async () => {
    const { placeEntity } = await import('../../src/sim/runtime/simScenarioDriver.js');
    const world = h.registry.get('world');
    let playerMoved = false;
    if (world && typeof world.relocatePlayerInSector === 'function') {
      playerMoved = world.relocatePlayerInSector({ x: 0, z: 0, heading: 0 }, { reason: 'fixture47a' }) !== false;
    }
    if (!playerMoved) {
      const player = h.state.entities.get(h.state.playerId);
      placeEntity(player, 0, 0, 0);
      player.flags = { ...(player.flags || {}), noInterp: true };
      player.physicsSleeping = false;
    }
    const spindle = h.state.entityList.find((e) => e && e.data && (e.data.scenarioActorId === 'evidence_spindle_47a' || e.data.oneOffId === 'evidence_spindle_47a' || e.data.scenarioRole === 'evidence_spindle'));
    if (!spindle) throw new Error('fixture47a could not find the booted evidence spindle');
    placeEntity(spindle, 92, 0, spindle.rot || 0);
    spindle.flags = { ...(spindle.flags || {}), noInterp: true };
    spindle.physicsSleeping = false;
    if (!h.state.entityList.some((e) => e && e.data && e.data.ai && e.data.ai.role === 'target_dummy')) {
      const { spawn47aTargetDummy } = await import('../../src/data/scenarios/47aLiveScene.js');
      spawn47aTargetDummy(spec => h.host.sim.spawn(spec));
    }
    return true;
  };

  h.dispose = () => {
    try { h.registry && h.registry.get('save') && (h.registry.get('save')._suppressUnloadExitSave = true); } catch (_) { /* teardown */ }
    try { lane.shutdown(); } catch (_) { /* teardown */ }
  };

  await bootOnce(currentBoot);
  return h;
}
