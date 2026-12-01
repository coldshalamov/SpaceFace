// The one file that touches CX-007's player bots.
//
// CX-007 (src/testing/bots/**) is being built beside this harness. Everything this harness needs
// from it — boot, the public-input bridge, the pilot and the visible snapshot — is wrapped here,
// so a change to the bot interface is a change to one file.

import {
  bootHeadlessGame,
  BotInputBridge,
  BOT_FRAME_DT,
  swarmLaunchConfig,
} from '../../src/testing/bots/harness.js';
import { createBotWorldSnapshot, createPilotBot } from '../../src/testing/bots/pilotBot.js';

export { BOT_FRAME_DT, swarmLaunchConfig };

export async function bootCardGame({ mode = 'swarm', seed = 73311 } = {}) {
  const swarm = mode === 'swarm';
  return bootHeadlessGame({ seed, swarm, config: swarm ? swarmLaunchConfig({ seed }) : null });
}

export function createPilot({ persona = 'rigger:ordinary', seed = 73311 } = {}) {
  return createPilotBot({ persona, seed });
}

export function createVisibleSnapshot(state) {
  return createBotWorldSnapshot(state);
}

/**
 * Device-level input for the card actor. Keys and the left mouse button ride CX-007's bridge;
 * the right mouse button is the Line's fixed seat and is sent through the same lane reducer.
 */
export function createCardInput(rt) {
  const bridge = new BotInputBridge(rt);
  const input = bridge.inputSystem;
  return {
    apply(intent) {
      bridge.apply(intent);
    },
    pressOneShot(code, ticks = 2) {
      bridge.pressOneShot(code, ticks);
    },
    tapRightMouse(state) {
      const line = state?.player?.tether?.active ? state.player.tether : null;
      const attachment = line?.targetId != null ? {
        targetId: line.targetId,
        attachmentId: line.attachmentId ?? null,
        sourceId: line.sourceId ?? state.playerId,
        sourceGeneration: line.sourceGeneration ?? null,
        targetGeneration: state.entities?.get?.(line.targetId)?.occupantGeneration ?? null,
      } : null;
      const base = {
        button: 2,
        clientX: 640,
        clientY: 360,
        offCanvas: false,
        ...(attachment ? { tetherAttachment: attachment } : {}),
      };
      bridge._send({ type: 'mousedown', ...base });
      bridge._send({ type: 'mouseup', ...base });
    },
    drain() {
      bridge.drainActionReceipts();
    },
    releaseAll() {
      bridge.releaseAll();
    },
    get bridge() {
      return bridge;
    },
    get input() {
      return input;
    },
  };
}
