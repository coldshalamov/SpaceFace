// Headless authoritative-runtime harness and device-level input bridge for player bots.
// New-file testing infrastructure only; production game code never imports this module.

import { createAuthoritativeRuntime } from '../../runtime/createAuthoritativeRuntime.js';
import { runNewGameSimBoot } from '../../core/newGameBoot.js';
import { flightKeyDownDescriptor } from '../../core/inputCapture.js';
import { applySandboxSetup } from '../../ui/sandbox/sandboxSetup.js';
import { createBotWorldSnapshot, createPilotBot } from './pilotBot.js';

export const BOT_FRAME_DT = 1 / 60;

function registryFacade(rt) {
  return {
    get: (name) => rt.getSystem(name),
    ctx: { state: rt.state, bus: rt.bus, helpers: rt.getHelpers() },
  };
}

function botContext(rt) {
  const registry = registryFacade(rt);
  return { state: rt.state, bus: rt.bus, helpers: rt.getHelpers(), registry };
}

export function swarmLaunchConfig({ seed = 73311, hullId = 'ship_hornet', loadout = null, wave = 1 } = {}) {
  return {
    seed,
    survivalRuleset: 'swarm',
    openArmoryBeforeRound1: false,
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

export async function bootHeadlessGame({ seed = 73311, swarm = true, config = null } = {}) {
  const rt = createAuthoritativeRuntime({ profileId: 'production', seed, nodeSafeOnly: true });
  const registry = registryFacade(rt);
  const helpers = rt.getHelpers();
  const launch = config || (swarm ? swarmLaunchConfig({ seed }) : null);
  const opts = { seed };
  if (swarm) {
    opts.crucibleLaunch = true;
    opts.crucibleSetup = launch;
  }
  const boot = await runNewGameSimBoot({
    state: rt.state,
    helpers,
    bus: rt.bus,
    registry,
    opts,
    awaitPhysicsPrep: true,
    beforeScenePrepared: async () => {
      if (!swarm) return false;
      const applied = applySandboxSetup(botContext(rt), launch);
      return applied && applied.ok === true;
    },
  });
  if (!boot || boot.ok !== true) {
    rt.dispose();
    throw new Error(`headless boot failed: ${JSON.stringify(boot)}`);
  }
  rt.state.mode = 'flight';
  rt.bus.emit('game:started', { headlessBot: true });
  return rt;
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
      if (left <= 0 && !intent?.keys?.has?.(code)) {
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
