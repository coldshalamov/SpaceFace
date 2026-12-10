// One simulation test host for node tests: the worker's own host
// (createSimHost from laneSimulationService.js, the constructor
// wholeSimBrowserWorker runs), stepped by hand in-process. This is a test
// tool, not a shipping lane: no worker thread, no page-thread runner, no
// second step order. Tests drive the live input system and read the live
// state/bus; the host packs lane commands into the same typed envelopes
// {seq, t, p, wallMs} the worker drain consumes.
//
// WORK LIST (fh2-engine-boot-save-input-05, deleted by 05c when empty):
// Remaining test files still naming the in-process runners, to port onto
// this host (05b): test/al-pr-16-game-speed-assist-4242.test.mjs,
// test/committed-combat-picture-host.test.mjs,
// test/context-resource-lifecycle.test.mjs, test/crucible-lab-controls.test.mjs,
// test/crucible-lab-debug-seams.test.mjs, test/crucible-lab-speed.test.mjs,
// test/dead-state-ratchet.test.mjs, test/first-ux-focus-pause.test.mjs,
// test/haumea-fissure-cycle-survey.test.mjs,
// test/hitch-render-compile-drain.test.mjs,
// test/input-command-snapshot.test.mjs,
// test/input-gamepad-capture-boundary.test.mjs,
// test/local-combat-publication.test.mjs, test/massline-input-grammar.test.mjs,
// test/mission-board-worker-publication.test.mjs,
// test/mobile-camera-witness.test.mjs.
// (05c): test/native-focus-input-release.test.mjs,
// test/no-runtime-quality-adaptation.test.mjs,
// test/performance-lifecycle-manifests.test.mjs, test/power-hold-preview.test.mjs,
// test/pq-204-advanced-perf.test.mjs, test/presentation-journal-owners.test.mjs,
// test/runtime-failure-recovery.test.mjs, test/shell-focus-pause-release.test.mjs,
// test/sim-lane-dom-interruptions.test.mjs,
// test/snapshot-fence-review-fixes.test.mjs, test/soak-console-verdict.test.mjs,
// test/startup-loading-presentation.test.mjs,
// test/startup-route-cancellation.test.mjs, test/station-yard-frozen-dock.test.mjs,
// test/tk-pacing.test.mjs.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSimHost } from '../runtime/laneSimulationService.js';
import { installRealmFs, realmFsAvailable } from '../../scripts/lib/simRealm.mjs';

// Node adapter duty (same seam scripts/test-kit/simHost.mjs installs): the
// production init reads the 47-A scenario contract off disk through the
// realm fs shim. Install it once unless the calling test already did.
if (!realmFsAvailable()) {
  installRealmFs({ readFileSync, resolve, root: resolve(dirname(fileURLToPath(import.meta.url)), '..', '..') });
}

// Lane descriptor -> wire envelope, mirroring scripts/lib/simCommandChannel.mjs
// pushLaneCommand for the kinds tests stage. Unknown kinds are dropped (null),
// exactly as the ring mapper drops them.
function envelopeFor(seq, command, foldBuffer) {
  if (!command || typeof command !== 'object') return null;
  const env = (t, p) => ({ seq: ++seq.value, t, p: p === undefined ? null : p, wallMs: 0 });
  switch (command.kind) {
    case 'inputFold': foldBuffer.push({ path: command.path, value: command.value }); return null;
    case 'mode': return env('mode', { mode: command.mode });
    case 'nav': return env('nav', { waypoint: command.waypoint, clear: command.clear === true });
    case 'settings': return env('settings', { path: command.key, value: command.value });
    case 'timeEffects': return env('timeEffects', command.snapshot);
    case 'spawn': return env('spawn', { token: command.token, spec: command.spec, meta: command.meta || null });
    case 'remove': return env('remove', { token: command.token, id: command.id, opts: command.opts || null });
    case 'promote': return env('promote', { id: command.id, source: command.source, reason: command.reason });
    case 'rpc': return env('rpc', { id: command.id, op: command.op, payload: command.args });
    case 'domEvent': return env('dom', { d: command.d });
    case 'keepalive': return env('keepalive', { wallDt: Number.isFinite(command.wallDt) ? command.wallDt : 0 });
    case 'busEmit': return env('bus', { emit: command.emit, payload: command.payload });
    case 'input': return env('input', { input: command.input });
    default: return null;
  }
}

/**
 * Boot the production worker host in-process and step it by hand.
 *
 * @param {object} [options]
 * @param {number} [options.seed=47]
 * @param {{kind:'adventure'|'swarm', opts?:object}|null} [options.boot]
 *   Adventure boot by default (mode loading + newGameBoot rpc, the same
 *   staging scripts/test-kit/simHost.mjs uses); null boots nothing.
 * @param {boolean} [options.enterFlight=true] after an adventure boot, stage
 *   the flight mode command (and require the physics backend ready).
 * @param {object} [options.hostOptions] passed to createSimHost (onStep, ...).
 * @param {object} [options.initExtra] extra init directive fields.
 */
export async function createSimTestHost({
  seed = 47,
  boot = { kind: 'adventure' },
  enterFlight = true,
  hostOptions = undefined,
  initExtra = {},
} = {}) {
  const lane = createSimHost(hostOptions);
  const ready = await lane.init({ profile: 'production', seed, ...initExtra });
  let ackJournalEnd = ready && ready.initRebuild ? ready.initRebuild.end : 0;
  let directiveTick = 0;
  const seq = { value: 0 };
  const foldBuffer = [];

  const host = {
    lane,
    host: lane.host,
    state: lane.host.state,
    bus: lane.host.bus,
    registry: lane.host.registry,
    runtime: lane.host.runtime,
    input: lane.host.registry && lane.host.registry.get ? lane.host.registry.get('input') : null,
    onDirective: null,
  };

  // One hand-stepped directive: stage commands (wire order), then run n
  // fixed steps through the worker host's own turn/body. Returns the reply.
  host.send = async (steps = 0, ...commands) => {
    const envelopes = [];
    for (const command of commands) {
      const envelope = envelopeFor(seq, command, foldBuffer);
      if (envelope) envelopes.push(envelope);
    }
    if (foldBuffer.length) {
      envelopes.push({ seq: ++seq.value, t: 'input', p: { input: null, writes: foldBuffer.splice(0) }, wallMs: 0 });
    }
    const directive = { tick: ++directiveTick, steps, ackJournalEnd, commands: envelopes };
    if (host.onDirective) host.onDirective(directive, commands, host.state.timeScale);
    const reply = await lane.tick(directive);
    if (reply && Number.isSafeInteger(reply.journalEnd)) ackJournalEnd = reply.journalEnd;
    return reply;
  };
  host.step = (n = 1, ...commands) => host.send(n, ...commands);
  host.advance = host.step;

  // Live input injection: the same ingestLaneDomEvent seam the golden tape
  // driver feeds (gamepadFrame / cursorProjection / keydown descriptors).
  host.injectInput = (event) => {
    const input = host.registry && host.registry.get ? host.registry.get('input') : null;
    if (!input || typeof input.ingestLaneDomEvent !== 'function') {
      throw new Error('sim test host: live input system is unavailable');
    }
    return input.ingestLaneDomEvent(event);
  };

  host.dispose = () => {
    try { host.registry && host.registry.get('save') && (host.registry.get('save')._suppressUnloadExitSave = true); } catch (_) { /* teardown */ }
    try { lane.shutdown(); } catch (_) { /* teardown */ }
  };
  host.close = host.dispose;

  if (boot) {
    const opts = boot.kind === 'swarm' ? (boot.opts || {}) : { seed };
    const rpcId = `simtesthost-boot-${directiveTick + 1}`;
    const reply = await host.send(0,
      { kind: 'mode', mode: 'loading' },
      { kind: 'rpc', id: rpcId, op: 'newGameBoot', args: { opts } });
    const ack = reply && reply.rpcAcks && reply.rpcAcks.find((row) => row.id === rpcId);
    if (!ack || !ack.result || ack.result.ok !== true) {
      throw new Error('sim test host boot refused: ' + JSON.stringify(ack).slice(0, 300));
    }
    if (enterFlight && boot.kind === 'adventure') {
      await host.send(0, { kind: 'mode', mode: 'flight' });
      if (host.state.physicsRuntime?.diagnostics?.sg02Ready !== true) {
        throw new Error('sim test host entered flight before SG-02 was ready');
      }
    }
  }
  return host;
}
