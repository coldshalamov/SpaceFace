import { applyLaneInputWrites } from '../core/simLaneCommands.js';
import { runLifetime } from '../systems/runSession.js';

const SCHEMA = 'spaceface.reference-input-tape.v1';
const MAX_TICK = 60 * 120;
const MAX_COMMANDS = 8192;
const INPUT_TYPES = new Set(['keydown', 'keyup', 'mousedown', 'mouseup', 'pointermove', 'mousemove', 'cursorProjection']);
const TARGET_RESET = [
  { path: 'player.targetId', value: null },
  { path: 'input.targetAssistDisabled', value: false },
  { path: 'input.autoAim', value: null },
  { path: 'input.worldObjectTargetId', value: undefined },
  { path: 'ui.objectSelection', value: null },
  { path: 'ui.componentSelection', value: null },
];
const MIRRORED_TARGET_WRITES = new Set(TARGET_RESET.map(({ path }) => path));

function hasOnly(value, fields) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).every((key) => fields.includes(key));
}

function validDescriptor(d) {
  switch (d?.type) {
    case 'keydown':
    case 'keyup':
      return hasOnly(d, ['type', 'code', 'pressed', 'key', 'repeat', 'timeStamp'])
        && typeof d.code === 'string' && /^[A-Za-z][A-Za-z0-9]{0,31}$/.test(d.code)
        && d.pressed === (d.type === 'keydown')
        && (d.key === undefined || (typeof d.key === 'string' && d.key.length <= 32))
        && (d.repeat === undefined || typeof d.repeat === 'boolean')
        && (d.timeStamp === undefined || (Number.isFinite(d.timeStamp) && d.timeStamp >= 0));
    case 'mousedown':
    case 'mouseup':
      return hasOnly(d, ['type', 'button']) && [0, 1, 2].includes(d.button);
    case 'cursorProjection':
      return hasOnly(d, ['type', 'x', 'z']) && Number.isFinite(d.x) && Number.isFinite(d.z)
        && Math.abs(d.x) <= 1e7 && Math.abs(d.z) <= 1e7;
    default:
      return false;
  }
}

export function createReferenceInputTape(tape, checkpointRange = null) {
  if (!hasOnly(tape, ['schema', 'arenaId', 'seed', 'wave', 'commands']) || tape.schema !== SCHEMA
      || typeof tape.arenaId !== 'string' || !/^[a-z0-9_]{1,64}$/.test(tape.arenaId)
      || !Number.isSafeInteger(tape.seed) || tape.seed < 0 || tape.seed > 0xffffffff
      || !Number.isSafeInteger(tape.wave) || tape.wave < 1 || tape.wave > 999
      || !Array.isArray(tape.commands) || tape.commands.length === 0 || tape.commands.length > MAX_COMMANDS) {
    throw new Error('Invalid referenceInputTape header');
  }
  if (checkpointRange !== null && (!Array.isArray(checkpointRange) || checkpointRange.length !== 2
      || !Number.isSafeInteger(checkpointRange[0]) || !Number.isSafeInteger(checkpointRange[1]) || checkpointRange[0] < 0
      || checkpointRange[1] < checkpointRange[0] || checkpointRange[1] - checkpointRange[0] >= 32)) {
    throw new RangeError('Reference tape checkpoints require an interval of 1 to 32 authority ticks');
  }
  const { arenaId, seed, wave } = tape;
  const commands = [];
  let previousTick = -1;
  for (const row of tape.commands) {
    if (!hasOnly(row, ['tick', 'command']) || !Number.isSafeInteger(row.tick)
        || row.tick < 0 || row.tick < previousTick || row.tick > MAX_TICK
        || !hasOnly(row.command, ['kind', 'd']) || row.command.kind !== 'domEvent'
        || !validDescriptor(row.command.d)) {
      throw new Error(`Invalid referenceInputTape command at index ${commands.length}`);
    }
    previousTick = row.tick;
    commands.push({ tick: row.tick, descriptor: { ...row.command.d } });
  }

  let runLifetimeAtStart = null;
  let generationAtStart = null;
  let firstAuthorityTick = null;
  let lastAuthorityTick = null;
  let gameplaySamples = 0;
  let appliedCommands = 0;
  let epochEnded = false;
  let start = null;
  let comparison = null;
  const samples = [];
  const census = { births: 0, retirements: 0, fires: 0, projectileHits: 0, collisionConsequences: 0 };

  function matches(state, generation, lifetime) {
    const run = state.run;
    if (epochEnded || state.mode !== 'flight' || run?.kind !== 'survival'
        || run.seed !== seed || run.arenaId !== arenaId
        || (runLifetimeAtStart !== null && (runLifetimeAtStart !== lifetime || generationAtStart !== generation))) {
      return false;
    }
    if (run.phase === 'active') return run.wave === wave;
    if (firstAuthorityTick !== null) return false;
    if (run.phase === 'wave_intro') return run.wave === wave;
    return (run.phase === 'loadout' || run.phase === 'arena_intro')
      && (run.telemetry?.startWave ?? 1) === wave && run.wave === wave - 1;
  }

  return {
    suppressLiveEvent(state, generation, type) {
      if (state.run?.phase !== 'active' && (type === 'keyup' || type === 'mouseup')) return false;
      return INPUT_TYPES.has(type) && matches(state, generation, runLifetime(state.run) ?? state.run);
    },
    suppressLiveInputWrite(state, generation, path) {
      // The UI can echo target acquisition from a later, sampled view of the fight.
      // During a tape the authority owns targeting from the recorded input and Line state.
      return MIRRORED_TARGET_WRITES.has(path) && matches(state, generation, runLifetime(state.run) ?? state.run);
    },
    apply(state, generation, ingest, captureStart, resetControls) {
      // Threat and score commits replace the run record without replacing its lifetime.
      const lifetime = runLifetime(state.run) ?? state.run;
      if (!matches(state, generation, lifetime)) {
        if (runLifetimeAtStart !== null) epochEnded = true;
        return;
      }
      if (lastAuthorityTick !== null && state.tick <= lastAuthorityTick) {
        if (state.tick < lastAuthorityTick) epochEnded = true;
        return;
      }
      if (runLifetimeAtStart === null) {
        runLifetimeAtStart = lifetime;
        generationAtStart = generation;
        resetControls?.();
        applyLaneInputWrites(state, TARGET_RESET);
      }
      if (state.run.phase !== 'active') return;
      if (firstAuthorityTick === null) {
        firstAuthorityTick = state.tick;
        if (captureStart) start = { tick: state.tick, wallMs: performance.timeOrigin + performance.now(), ...captureStart(state) };
      }
      lastAuthorityTick = state.tick;
      const tapeTick = gameplaySamples++;
      while (commands[appliedCommands]?.tick === tapeTick) {
        ingest(commands[appliedCommands].descriptor);
        appliedCommands++;
      }
    },
    count(event) {
      if (firstAuthorityTick !== null && !epochEnded && comparison === null) census[event]++;
    },
    commit(state, captureComparison) {
      if (comparison !== null || state.tick !== lastAuthorityTick) return;
      const checkpoint = checkpointRange !== null
        && state.tick >= checkpointRange[0] && state.tick <= checkpointRange[1];
      const periodic = (gameplaySamples - 1) % 30 === 0;
      if (periodic || checkpoint) {
        const input = state.input || {};
        const line = input.actions?.massline;
        const player = state.entities?.get(state.playerId);
        const camera = state.camera;
        samples.push({ tick: state.tick, rngState: state.rng?.getState?.() ?? null,
          input: [input.moveX, input.moveZ, input.turnIntent, input.boost, input.brake, input.fire,
            input.aimWorld?.x, input.aimWorld?.z, input.aimAngle,
            line ? [line.phase, line.latch, line.cut, line.reelIn, line.payOut, line.orbitDirection] : null],
          selectedTarget: state.player?.targetId ?? null, assistedTarget: input.autoAim?.targetId ?? null,
          player: [player?.pos?.x, player?.pos?.z, player?.rot, player?.hull, player?.shield],
          population: state.entities?.size, births: census.births, retires: census.retirements, hits: census.projectileHits,
          ...(checkpointRange !== null ? {
            camera: [camera?.zoom, camera?.displayedZoom, camera?.tilt, camera?.aspect,
              camera?.focusX, camera?.focusZ, camera?.frameOriginX, camera?.frameOriginZ],
            checkpoint: captureComparison(state, checkpoint),
          } : {}) });
      }
      if (appliedCommands === commands.length) {
        comparison = { tick: state.tick, relativeTick: previousTick, wallMs: performance.timeOrigin + performance.now(),
          ...captureComparison(state), census: { ...census } };
      }
    },
    readProgress() {
      let status = 'armed';
      if (comparison !== null) status = 'complete';
      else if (epochEnded) status = 'interrupted';
      else if (firstAuthorityTick !== null) status = 'playing';
      return { schema: SCHEMA, status, firstAuthorityTick, lastAuthorityTick, gameplaySamples,
        appliedCommands, totalCommands: commands.length, lastCommandTick: previousTick, epochEnded, start,
        comparison, samples: samples.slice() };
    },
  };
}
