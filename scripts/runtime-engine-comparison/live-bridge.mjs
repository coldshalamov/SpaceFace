// Bounded live loopback bridge. Godot receives authoritative draw frames over a
// websocket; player input returns through the same socket and is injected into the
// production createSimHost step. No combat rule or integration exists here.

process.env.SPACEFACE_PLAYER_STORE_DIR = '';

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { attachWebSocketServer } from './websocket-server.mjs';
import { createComparisonStaticServer } from './serve.mjs';
import { resolveEntityVisual } from './visual-recipes.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../..');
const argv = Object.fromEntries(process.argv.slice(2).map((a) => {
  const m = a.match(/^--([^=]+)(?:=(.*))?$/);
  return m ? [m[1], m[2] ?? true] : [a, true];
}));
const PORT = Number(argv.port || 8791);
const ROUND = Number(argv.round || 6);
const SEED = Number(argv.seed || 73311);
const DRIVER = String(argv.driver || 'tape');
const TAPE = resolve(ROOT, String(argv.tape || '.devshots/runtime-engine-comparison/foundry-round6-seed73311.tape.json'));
const SAVE_STORE_DIR = argv['save-store-dir'] ? resolve(ROOT, String(argv['save-store-dir'])) : null;
const SAVE_SLOT = String(argv['save-slot'] || 'quick');
const SERVE_WEB = argv['serve-web'] === true;
const WEB_DIR = resolve(ROOT, String(argv['web-dir'] || '.devshots/runtime-engine-comparison/project/web'));
const OUT = resolve(ROOT, String(argv.out || '.devshots/runtime-engine-comparison/live-bridge-report.json'));
const MAX_SECONDS = Number(argv['max-seconds'] || 0);

const { createSimHost } = await import('../lib/simWorkerHost.mjs');
const { createSimCommandRing, pushLaneCommand } = await import('../../src/sim/runtime/simCommandChannel.js');
const { createBus } = await import('../../src/core/eventBus.js');
const { SWARM_RULESET } = await import('../../src/data/swarmMode.js');
const { crucibleSetupFor, requestCrucibleRun, CRUCIBLE_ARENA_ID, CRUCIBLE_DEFAULT_STARTER_ID } = await import('../../src/ui/crucibleLaunch.js');
const { swarmStartAtRound, swarmArcadeSeedFor } = await import('../../src/data/swarmLadder.js');

function finite(value, fallback = 0) {
  return Number.isFinite(Number(value)) ? Number(value) : fallback;
}

function swarmOptions(round) {
  const bus = createBus();
  let opts = null;
  bus.on('game:new', (payload) => { opts = structuredClone(payload); });
  const start = swarmStartAtRound(String(round));
  const setup = crucibleSetupFor({
    starterId: CRUCIBLE_DEFAULT_STARTER_ID,
    arenaId: CRUCIBLE_ARENA_ID,
    ruleset: SWARM_RULESET,
    seed: swarmArcadeSeedFor(CRUCIBLE_ARENA_ID) || SEED,
    startWave: start.startWave,
  });
  if (!setup || !setup.ok || !requestCrucibleRun(bus, setup, SWARM_RULESET)) throw new Error('swarm setup refused');
  return { opts, startWave: start.startWave };
}

function lifeRef(entity, birthTicks, defaultTick) {
  if (!entity) return null;
  const entityId = finite(entity.id, -1);
  const birthGeneration = Number.isSafeInteger(entity.occupantGeneration) ? entity.occupantGeneration : 0;
  const key = `${entityId}:${birthGeneration}`;
  if (!birthTicks.has(key)) birthTicks.set(key, defaultTick);
  return { entityId, birthGeneration, birthTick: birthTicks.get(key) };
}

function localAnchorToWorld(entity, local) {
  if (!entity || !entity.pos) return { x: 0, y: 0, z: 0 };
  if (!local || typeof local !== 'object') return { x: finite(entity.pos.x), y: finite(entity.pos.y), z: finite(entity.pos.z) };
  const lx = finite(local.x), ly = finite(local.y), lz = finite(local.z);
  const c = Math.cos(finite(entity.rot));
  const s = Math.sin(finite(entity.rot));
  return {
    x: finite(entity.pos.x) + c * lx - s * lz,
    y: finite(entity.pos.y) + ly,
    z: finite(entity.pos.z) + s * lx + c * lz,
  };
}

function cameraFrame(player, zoom = 144, tiltDeg = 60, fov = 50) {
  const targetX = finite(player?.pos?.x);
  const targetY = finite(player?.pos?.y);
  const targetZ = finite(player?.pos?.z);
  const tilt = tiltDeg * Math.PI / 180;
  return {
    x: targetX,
    y: zoom * Math.sin(tilt),
    z: targetZ - zoom * Math.cos(tilt),
    targetX, targetY, targetZ,
    fov, zoom, tiltDeg,
    source: 'analytic-default-follow-no-renderer-camera',
  };
}

function extractFrame(state, context) {
  const { birthTicks, tickBase, visualFailures } = context;
  const player = state.entities.get(state.playerId);
  const draw = [];
  for (const entity of state.entityList || []) {
    if (!entity || entity.alive === false || !entity.pos) continue;
    const visual = resolveEntityVisual(entity);
    if (!visual) {
      const key = `${entity.type}:${entity.data?.roomKind || entity.data?.kind || ''}`;
      visualFailures.set(key, (visualFailures.get(key) || 0) + 1);
      continue;
    }
    const life = lifeRef(entity, birthTicks, tickBase);
    draw.push({
      entityId: life.entityId,
      birthGeneration: life.birthGeneration,
      birthTick: life.birthTick,
      visualKey: visual.visualKey,
      appearanceRevision: visual.appearanceRevision,
      type: entity.type,
      x: finite(entity.pos.x), y: finite(entity.pos.y), z: finite(entity.pos.z),
      vx: finite(entity.vel?.x), vz: finite(entity.vel?.z),
      rot: finite(entity.rot), bank: finite(entity.bank), pitch: finite(entity.pitch),
      scale: finite(entity.data?.visualScale, 1),
      radius: finite(entity.radius, 1),
    });
  }
  draw.sort((a, b) => a.entityId - b.entityId || a.birthGeneration - b.birthGeneration);
  const attachments = [];
  const entityById = (id) => state.entities.get(id) || null;
  for (const [id, attachment] of Object.entries(state.combat?.attachments?.byId || {})) {
    if (!attachment || attachment.state !== 'active') continue;
    const owner = entityById(attachment.ownerId);
    const target = entityById(attachment.targetId);
    if (!owner || !target) continue;
    const ap = localAnchorToWorld(owner, attachment.sourceAnchorLocal);
    const bp = localAnchorToWorld(target, attachment.targetAnchorLocal);
    attachments.push({
      id: String(id), kind: attachment.defId || attachment.attachmentDefId || 'tether',
      state: attachment.state, restLength: finite(attachment.restLength),
      a: { life: lifeRef(owner, birthTicks, tickBase), x: ap.x, y: ap.y, z: ap.z },
      b: { life: lifeRef(target, birthTicks, tickBase), x: bp.x, y: bp.y, z: bp.z },
    });
  }
  return {
    epoch: Math.max(0, state.tick - tickBase),
    commit: state.tick,
    tick: Math.max(0, state.tick - tickBase),
    simTime: finite(state.simTime),
    camera: cameraFrame(player),
    draw,
    attachments,
    cues: [],
  };
}

function readSaveStore(dir) {
  const entries = {};
  for (const file of readdirSync(dir)) {
    if (!file.startsWith('sf.save.') || !file.endsWith('.json')) continue;
    entries[file.replace(/\.json$/, '')] = readFileSync(join(dir, file), 'utf8');
  }
  if (!entries[`sf.save.${SAVE_SLOT}`]) throw new Error(`save slot sf.save.${SAVE_SLOT} not found in ${dir}`);
  return entries;
}

function keyCodeFor(key) {
  const upper = String(key || '').toUpperCase();
  if (/^[WASDFQE]$/.test(upper)) return `Key${upper}`;
  if (/^[1-9]$/.test(upper)) return `Digit${upper}`;
  if (/^KEY[WASDFQE]$/.test(upper)) return upper.replace(/^KEY/, 'Key');
  if (/^DIGIT[1-9]$/.test(upper)) return upper.replace(/^DIGIT/, 'Digit');
  return upper.length === 1 ? `Key${upper}` : upper;
}

function commandForInput(input) {
  if (!input || typeof input !== 'object') return null;
  if (input.device === 'keyboard') {
    const code = keyCodeFor(input.key || input.keycode);
    return { kind: 'domEvent', d: { type: input.pressed ? 'keydown' : 'keyup', code, key: code.replace(/^Key|^Digit/, '').toLowerCase(), pressed: input.pressed === true, repeat: false, timeStamp: Date.now() } };
  }
  if (input.device === 'mouse') {
    return { kind: 'domEvent', d: { type: input.pressed ? 'mousedown' : 'mouseup', button: input.button === 2 ? 2 : 0 } };
  }
  if (input.device === 'mouseMotion') {
    return { kind: 'domEvent', d: { type: 'cursorProjection', x: finite(input.x), z: finite(input.z) } };
  }
  return null;
}

async function main() {
  const scenarioContract = JSON.parse(readFileSync(join(ROOT, 'src/data/scenarios/47a.scenario.json'), 'utf8'));
  const tape = existsSync(TAPE) ? JSON.parse(readFileSync(TAPE, 'utf8')) : null;
  const lane = createSimHost();
  const ring = createSimCommandRing();
  const clients = new Set();
  const queuedInputs = [];
  const roundTrips = [];
  const visualFailures = new Map();
  const birthTicks = new Map();
  let tick = 0;
  let ackEnd = 0;
  let running = false;
  let inTick = false;
  let tickBase = 0;
  let closed = false;
  const startedAt = Date.now();

  const send = async (steps, ...commands) => {
    for (const command of commands) pushLaneCommand(ring, command);
    const reply = await lane.tick({ tick: ++tick, steps, ackEnd, commands: ring.drain() });
    ackEnd = reply?.journal?.end ?? reply?.rebuild?.end ?? ackEnd;
    return reply;
  };

  await lane.init({ profile: 'production', seed: SEED, scenarioContract, systemProfile: false });
  const state = lane.host.state;
  if (SAVE_STORE_DIR) {
    const storage = readSaveStore(SAVE_STORE_DIR);
    const reply = await send(1, { kind: 'mode', mode: 'loading' }, { kind: 'busEmit', emit: 'game:load', payload: { slot: SAVE_SLOT, __laneStorage: storage } });
    for (let i = 0; i < 120 && state.mode !== 'flight'; i++) await send(1);
    if (state.mode !== 'flight') throw new Error(`save load did not reach flight (mode=${state.mode})`);
    tickBase = state.tick;
  } else {
    const { opts } = swarmOptions(ROUND);
    const boot = await send(0, { kind: 'mode', mode: 'loading' }, { kind: 'rpc', id: 'live-boot', op: 'newGameBoot', args: { opts } });
    const ack = boot?.rpcAcks?.find((row) => row.id === 'live-boot');
    if (!ack?.result || ack.result.ok !== true) throw new Error(`boot refused: ${JSON.stringify(ack).slice(0, 240)}`);
    await send(0, { kind: 'busEmit', emit: 'run:draftPickRequested', payload: { offerId: null } });
    await send(1, { kind: 'mode', mode: 'flight' });
    for (let i = 0; i < 40; i++) { await new Promise((ok) => setImmediate(ok)); await send(1); }
    for (let i = 0; i < 240 && state.run && state.run.phase !== 'active'; i++) await send(4);
    if (state.run?.phase !== 'active') throw new Error(`round did not become active (phase=${state.run?.phase})`);
    tickBase = state.tick;
  }

  const server = createComparisonStaticServer({ dir: WEB_DIR, mode: 'non-isolated' });
  attachWebSocketServer(server, '/ws', (client) => {
    clients.add(client);
    client.onClose = () => clients.delete(client);
    client.onMessage = (text) => {
      let message;
      try { message = JSON.parse(text); } catch (_) { return; }
      if (message?.type === 'hello') {
        client.send({ type: 'hello', schema: 'spaceface.engineComparison.v1', authority: 'production createSimHost', tickBase });
        running = true;
      } else if (message?.type === 'input') {
        const command = commandForInput(message.input);
        if (command) {
          const receipt = { receivedAtMs: Date.now(), submittedAtTick: state.tick, input: message.input };
          queuedInputs.push({ command, receipt });
          roundTrips.push(receipt);
        }
      }
    };
  });
  await new Promise((resolveListen) => server.listen(PORT, '127.0.0.1', resolveListen));
  console.log(JSON.stringify({ websocket: `ws://127.0.0.1:${PORT}/ws`, http: SERVE_WEB ? `http://127.0.0.1:${PORT}/` : null, driver: DRIVER, save: SAVE_STORE_DIR ? SAVE_SLOT : null }, null, 2));

  const tapeInput = DRIVER === 'tape' && tape ? new Map() : null;
  if (tapeInput) {
    for (const row of tape.inputTape || []) {
      const key = Number(row.tick) || 0;
      if (!tapeInput.has(key)) tapeInput.set(key, []);
      tapeInput.get(key).push(row.command);
    }
  }

  async function stepOnce() {
    if (inTick || closed || !running) return;
    inTick = true;
    try {
      const rel = Math.max(0, state.tick - tickBase);
      const commands = [];
      if (tapeInput?.has(rel)) commands.push(...tapeInput.get(rel));
      const liveRows = queuedInputs.splice(0);
      for (const row of liveRows) {
        commands.push(row.command);
        row.receipt.injectedAtTick = state.tick;
      }
      await send(1, ...commands);
      const frame = extractFrame(state, { birthTicks, tickBase, visualFailures });
      frame.inputAcks = liveRows.map((row) => ({ ...row.receipt, firstFrameTick: state.tick, latencyMs: Date.now() - row.receipt.receivedAtMs }));
      const packet = JSON.stringify({ type: 'frame', frame });
      for (const client of clients) client.send(packet);
    } catch (error) {
      console.error(error && error.stack || error);
    } finally {
      inTick = false;
    }
  }
  const interval = setInterval(stepOnce, 1000 / 60);

  async function shutdown(reason) {
    if (closed) return;
    closed = true;
    clearInterval(interval);
    const report = {
      schema: 'spaceface.engineComparison.liveBridge.v1',
      reason,
      driver: DRIVER,
      save: SAVE_STORE_DIR ? { dir: SAVE_STORE_DIR, slot: SAVE_SLOT } : null,
      ticks: state.tick,
      framesSentTick: state.tick - tickBase,
      roundTrips,
      visualFailures: [...visualFailures.entries()].map(([kind, count]) => ({ kind, count })),
      wallMs: Date.now() - startedAt,
    };
    mkdirSync(dirname(OUT), { recursive: true });
    writeFileSync(OUT, `${JSON.stringify(report, null, 2)}\n`);
    for (const client of clients) client.send({ type: 'end', report });
    await new Promise((ok) => server.close(ok));
    try { lane.host.registry?.get('save') && (lane.host.registry.get('save')._suppressUnloadExitSave = true); } catch (_) {}
    try { lane.shutdown(); } catch (_) {}
  }
  process.once('SIGINT', () => shutdown('sigint').then(() => process.exit(0)));
  process.once('SIGTERM', () => shutdown('sigterm').then(() => process.exit(0)));
  if (MAX_SECONDS > 0) setTimeout(() => shutdown('max-seconds').then(() => process.exit(0)), MAX_SECONDS * 1000).unref();
}

await main();
