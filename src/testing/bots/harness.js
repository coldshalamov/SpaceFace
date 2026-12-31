// Headless authoritative-runtime harness and device-level input bridge for player bots.
// New-file testing infrastructure only; production game code never imports this module.

import { flightKeyDownDescriptor } from '../../core/inputCapture.js';
import { createBotWorldSnapshot, createPilotBot } from './pilotBot.js';

export const BOT_FRAME_DT = 1 / 60;

export function swarmLaunchConfig({ seed = 73311, hullId = 'ship_hornet', loadout = null, wave = 1 } = {}) {
  return {
    seed,
    survivalRuleset: 'swarm',
    zeroScrapOpening: true,
    survivalSetup: {
      schema: 'spaceface.combatLabSetup.v1',
      hullId,
      loadout: loadout || [{ slotIndex: 0, defId: 'wpn_autocannon_m' }],
      enemyPackageId: 'physics_swarm',
      arenaId: 'helios_core',
      seed,
      wave,
    },
  };
}

// Once the boot RPC has settled, these callers step the runtime directly.
// There is no lane consumer to drain mirrored messages during synchronous ticks.
export function takeDirectRuntime(lane) {
  lane.host.detachBridge?.();
  lane.host.detachBridge = null;
  return lane.host.runtime;
}

export async function bootHeadlessGame({ seed = 73311, swarm = true, config = null } = {}) {
  const { createSimTestHost } = await import('../simTestHost.js');
  const launch = config || (swarm ? swarmLaunchConfig({ seed }) : null);
  // Real launch route through the public host: an Adventure boot enters flight
  // inside the host; a Swarm boot carries the Crucible setup in its launch
  // options, and the lane applies the prepared setup as part of the boot.
  const boot = swarm
    ? { kind: 'swarm', opts: { seed, crucibleLaunch: true, crucibleSetup: launch } }
    : { kind: 'adventure' };
  const host = await createSimTestHost({ seed, boot });
  if (swarm) await host.send(0, { kind: 'mode', mode: 'flight' });
  // Both boots publish game:started on the first transition to flight. Repeating
  // it here would plant a second practice rock and wreck in Adventure.
  takeDirectRuntime(host.lane);
  const runtime = host.runtime;
  // Existing bot callers step synchronously through the bound runtime; the
  // host owns boot/transitions, the facade keeps that step contract.
  return {
    state: host.state,
    bus: host.bus,
    runtime,
    simHost: host,
    host,
    getSystem: (name) => runtime.getSystem(name),
    getHelpers: () => runtime.getHelpers(),
    spawn: (spec) => runtime.spawn(spec),
    step: (dt) => runtime.step(dt),
    runTicks: (count, dt) => runtime.runTicks(count, dt),
    dispose: () => host.dispose(),
  };
}

export class BotInputBridge {
  constructor(rt) {
    this.rt = rt;
    this.inputSystem = rt.getSystem('input');
    if (!this.inputSystem || typeof this.inputSystem.ingestLaneDomEvent !== 'function') {
      throw new Error('input lane reducer is unavailable');
    }
    this.keysDown = new Set();
    this.mouseDown = false;
    this.oneShots = new Map();
    this.frame = 0;
  }

  _send(d) {
    // Several device events can arrive before one simulated input sample. They
    // share that frame's clock, so pointer/movement traffic cannot age a Line tap.
    const event = {
      timeStamp: this.frame * BOT_FRAME_DT * 1000,
      capturedAt: null,
      ...d,
    };
    const state = this.rt.state || this.inputSystem.state;
    // Use the browser's Line descriptor so a press keeps the last visible mark
    // or attachment identity, rather than taking whatever the next tick picks.
    this.inputSystem.ingestLaneDomEvent(event.type === 'keydown' && event.code === 'KeyF' && state
      ? flightKeyDownDescriptor(state, event) : event);
  }

  _edgeQueueNearlyFull() {
    const q = this.inputSystem && this.inputSystem._keyEdgeQueue;
    return Array.isArray(q) && q.length >= 32;
  }

  _setKey(code, down) {
    const has = this.keysDown.has(code);
    if (down === has) return;
    if (down && this._edgeQueueNearlyFull() && /^(Digit|KeyF)/.test(code)) return;
    if (down) this.keysDown.add(code);
    else this.keysDown.delete(code);
    this._send({ type: down ? 'keydown' : 'keyup', code, pressed: down, repeat: false });
  }

  pressOneShot(code, ticks = 2) {
    // A verb held for line control must end that hold before the tap; otherwise no new
    // key-down edge exists for the input grammar to measure as a throw tap.
    if (this.keysDown.has(code)) this._setKey(code, false);
    this.oneShots.set(code, Math.max(1, ticks | 0));
    this._setKey(code, true);
  }

  apply(intent) {
    const wanted = new Set(intent?.keys || []);
    for (const [code, left] of [...this.oneShots.entries()]) {
      if (left <= 0) continue;
      wanted.add(code);
      this.oneShots.set(code, left - 1);
    }
    for (const [code, left] of [...this.oneShots.entries()]) {
      // A key still wanted this frame stays down: lifting it here pressed it a second time in the
      // same frame, and a second F lets go of what the first one caught.
      if (left <= 0 && !wanted.has(code)) {
        this.oneShots.delete(code);
        this._setKey(code, false);
      }
    }
    for (const code of wanted) this._setKey(code, true);
    for (const code of [...this.keysDown]) {
      if (!wanted.has(code) && !this.oneShots.has(code)) this._setKey(code, false);
    }

    if (intent?.aim && Number.isFinite(intent.aim.x) && Number.isFinite(intent.aim.z)) {
      this._send({ type: 'cursorProjection', x: intent.aim.x, z: intent.aim.z });
      this._send({ type: 'pointermove', clientX: 640, clientY: 360, movementX: 0, movementY: 0 });
    }
    const fire = intent?.fire === true;
    if (fire !== this.mouseDown && (!fire || !this._edgeQueueNearlyFull())) {
      this.mouseDown = fire;
      this._send({
        type: fire ? 'mousedown' : 'mouseup',
        button: 0,
        clientX: 640,
        clientY: 360,
        offCanvas: false,
      });
    }
    this.frame++;
  }

  drainActionReceipts() {
    // Headless hosts have no presentation consumer for the action journal. Resolve and drain
    // it as input instrumentation; this never alters gameplay state.
    if (this.inputSystem && typeof this.inputSystem.commitFlightActions === 'function') {
      this.inputSystem.commitFlightActions(this.rt.state.tick);
    }
    if (this.inputSystem && typeof this.inputSystem.takeFlightActionReceipts === 'function') {
      this.inputSystem.takeFlightActionReceipts();
    }
    if (this.inputSystem && this.inputSystem._flightActions && typeof this.inputSystem._flightActions.pull === 'function') {
      this.inputSystem._flightActions.pull();
    }
  }

  releaseAll() {
    for (const code of [...this.keysDown]) this._setKey(code, false);
    this.oneShots.clear();
    if (this.mouseDown) {
      this.mouseDown = false;
      this._send({ type: 'mouseup', button: 0, clientX: 640, clientY: 360, offCanvas: false });
    }
  }
}

export function createBotRuntime({ persona, seed, snapshot = null }) {
  return {
    bot: createPilotBot({ persona, seed }),
    bridge: null,
    snapshot,
  };
}
