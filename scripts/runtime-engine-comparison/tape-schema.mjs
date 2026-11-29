import { createHash } from 'node:crypto';
// Tape contract and validator for the bounded engine-comparison slice.
// Shared by the capture harness, the asset stager, and the static validator.

export const TAPE_SCHEMA = 'spaceface.engineComparison.v1';
export const CAPTURE_INTERFACE_VERSION = 1;
export const DEFAULT_ROUND = 6;
export const DEFAULT_SEED = 73311;
export const DEFAULT_WIDTH = 1920;
export const DEFAULT_HEIGHT = 1080;

const REQUIRED_METADATA = [
  'seed', 'arena', 'startWave', 'quality', 'width', 'height', 'contentId', 'inputTapeHash',
];

function fail(errors, path, message) {
  errors.push(`${path}: ${message}`);
}

function finite(value) {
  return Number.isFinite(value);
}

function object(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function checkNumber(errors, path, value, { integer = false, min = null } = {}) {
  if (!finite(value)) {
    fail(errors, path, 'expected a finite number');
    return false;
  }
  if (integer && !Number.isInteger(value)) {
    fail(errors, path, 'expected an integer');
    return false;
  }
  if (min !== null && value < min) {
    fail(errors, path, `expected >= ${min}`);
    return false;
  }
  return true;
}

function checkString(errors, path, value, { nonempty = true } = {}) {
  if (typeof value !== 'string' || (nonempty && value.length === 0)) {
    fail(errors, path, 'expected a non-empty string');
    return false;
  }
  return true;
}

function checkLifeRef(errors, path, value) {
  if (!object(value)) return void fail(errors, path, 'expected life reference object');
  checkNumber(errors, `${path}.entityId`, value.entityId, { integer: true, min: 0 });
  checkNumber(errors, `${path}.birthGeneration`, value.birthGeneration, { integer: true, min: 0 });
  checkNumber(errors, `${path}.birthTick`, value.birthTick, { integer: true, min: 0 });
}

export function validateTape(tape) {
  const errors = [];
  const warnings = [];
  if (!object(tape)) return { ok: false, errors: ['root: expected object'], warnings };
  if (tape.schema !== TAPE_SCHEMA) fail(errors, 'schema', `expected ${TAPE_SCHEMA}`);

  const metadata = tape.metadata;
  if (!object(metadata)) fail(errors, 'metadata', 'expected object');
  else {
    for (const key of REQUIRED_METADATA) {
      if (metadata[key] === undefined || metadata[key] === null) fail(errors, `metadata.${key}`, 'missing');
    }
    if (metadata.seed !== undefined) checkNumber(errors, 'metadata.seed', metadata.seed, { integer: true });
    if (metadata.startWave !== undefined) checkNumber(errors, 'metadata.startWave', metadata.startWave, { integer: true, min: 1 });
    if (metadata.width !== undefined) checkNumber(errors, 'metadata.width', metadata.width, { integer: true, min: 1 });
    if (metadata.height !== undefined) checkNumber(errors, 'metadata.height', metadata.height, { integer: true, min: 1 });
    if (metadata.arena !== undefined) checkString(errors, 'metadata.arena', metadata.arena);
    if (metadata.quality !== undefined) checkString(errors, 'metadata.quality', metadata.quality);
    if (metadata.contentId !== undefined) checkString(errors, 'metadata.contentId', metadata.contentId);
    if (metadata.inputTapeHash !== undefined) checkString(errors, 'metadata.inputTapeHash', metadata.inputTapeHash);
    if (!object(metadata.census)) fail(errors, 'metadata.census', 'expected object');
    else {
      for (const key of ['actors', 'contacts', 'shots']) {
        if (metadata.census[key] !== undefined) checkNumber(errors, `metadata.census.${key}`, metadata.census[key], { integer: true, min: 0 });
      }
    }
  }

  if (!object(tape.capture)) fail(errors, 'capture', 'expected object');
  else {
    checkString(errors, 'capture.producer', tape.capture.producer);
    checkString(errors, 'capture.authority', tape.capture.authority);
    checkNumber(errors, 'capture.interfaceVersion', tape.capture.interfaceVersion, { integer: true, min: 1 });
  }

  if (!object(tape.assets)) fail(errors, 'assets', 'expected object keyed by visualKey');
  else {
    for (const [visualKey, entry] of Object.entries(tape.assets)) {
      const path = `assets.${visualKey}`;
      if (!object(entry)) { fail(errors, path, 'expected object'); continue; }
      checkString(errors, `${path}.path`, entry.path);
      checkString(errors, `${path}.sha256`, entry.sha256);
      if (entry.sourceSha256 !== undefined) checkString(errors, `${path}.sourceSha256`, entry.sourceSha256);
      if (entry.scale !== undefined) checkNumber(errors, `${path}.scale`, entry.scale);
      if (entry.transforms !== undefined && !object(entry.transforms)) fail(errors, `${path}.transforms`, 'expected object');
      if (entry.palette !== undefined && entry.palette !== null && !object(entry.palette)) fail(errors, `${path}.palette`, 'expected object');
    }
  }

  if (!object(tape.scene)) fail(errors, 'scene', 'expected object');
  else {
    if (!Array.isArray(tape.scene.scenery)) fail(errors, 'scene.scenery', 'expected array');
    else {
      tape.scene.scenery.forEach((row, i) => {
        const path = `scene.scenery[${i}]`;
        if (!object(row)) return void fail(errors, path, 'expected object');
        checkString(errors, `${path}.visualKey`, row.visualKey);
        for (const key of ['x', 'y', 'z', 'rot', 'fit']) checkNumber(errors, `${path}.${key}`, row[key]);
        if (row.height !== undefined) checkNumber(errors, `${path}.height`, row.height);
      });
    }
    if (tape.scene.blocks !== undefined && !Array.isArray(tape.scene.blocks)) fail(errors, 'scene.blocks', 'expected array');
    if (Array.isArray(tape.scene.blocks)) {
      tape.scene.blocks.forEach((row, i) => {
        const path = `scene.blocks[${i}]`;
        if (!object(row)) return void fail(errors, path, 'expected object');
        checkString(errors, `${path}.kind`, row.kind);
        if (!Array.isArray(row.rows)) return void fail(errors, `${path}.rows`, 'expected array');
        row.rows.forEach((box, j) => {
          if (!Array.isArray(box) || box.length < 6) fail(errors, `${path}.rows[${j}]`, 'expected [x,y,z,w,h,d,color?,yaw?]');
          else for (let k = 0; k < 6; k++) checkNumber(errors, `${path}.rows[${j}][${k}]`, box[k]);
        });
      });
    }
  }


  if (tape.inputTape !== undefined) {
    if (!Array.isArray(tape.inputTape)) fail(errors, 'inputTape', 'expected array');
    else {
      tape.inputTape.forEach((row, i) => {
        const path = `inputTape[${i}]`;
        if (!object(row)) return void fail(errors, path, 'expected object');
        checkNumber(errors, `${path}.tick`, row.tick, { integer: true, min: 0 });
        if (!object(row.command)) fail(errors, `${path}.command`, 'expected command object');
      });
    }
  }

  if (!Array.isArray(tape.frames) || tape.frames.length === 0) {
    fail(errors, 'frames', 'expected non-empty time-ordered array');
  } else {
    let previousTime = -Infinity;
    let previousTick = -Infinity;
    tape.frames.forEach((frame, i) => {
      const path = `frames[${i}]`;
      if (!object(frame)) return void fail(errors, path, 'expected object');
      checkNumber(errors, `${path}.epoch`, frame.epoch);
      const tickOk = checkNumber(errors, `${path}.tick`, frame.tick, { integer: true, min: 0 });
      const timeOk = checkNumber(errors, `${path}.simTime`, frame.simTime, { min: 0 });
      if (timeOk && frame.simTime < previousTime - 1e-9) fail(errors, `${path}.simTime`, 'not time ordered');
      if (tickOk && frame.tick < previousTick) fail(errors, `${path}.tick`, 'not tick ordered');
      previousTime = frame.simTime;
      previousTick = frame.tick;

      if (!object(frame.camera)) fail(errors, `${path}.camera`, 'expected object');
      else {
        const cam = frame.camera;
        const cpath = `${path}.camera`;
        for (const key of ['x', 'y', 'z']) checkNumber(errors, `${cpath}.${key}`, cam[key]);
        const hasTarget = finite(cam.targetX) && finite(cam.targetY) && finite(cam.targetZ);
        const hasQuaternion = finite(cam.qx) && finite(cam.qy) && finite(cam.qz) && finite(cam.qw);
        if (!hasTarget && !hasQuaternion) fail(errors, cpath, 'needs targetX/Y/Z or qx/qy/qz/qw');
        if (hasTarget) for (const key of ['targetX', 'targetY', 'targetZ']) checkNumber(errors, `${cpath}.${key}`, cam[key]);
        if (hasQuaternion) for (const key of ['qx', 'qy', 'qz', 'qw']) checkNumber(errors, `${cpath}.${key}`, cam[key]);
        if (!finite(cam.fov) && !finite(cam.orthoSize)) fail(errors, cpath, 'needs perspective fov or orthoSize');
      }

      if (!Array.isArray(frame.draw)) fail(errors, `${path}.draw`, 'expected array');
      else {
        const seenLives = new Set();
        frame.draw.forEach((row, j) => {
          const rpath = `${path}.draw[${j}]`;
          if (!object(row)) return void fail(errors, rpath, 'expected object');
          checkNumber(errors, `${rpath}.entityId`, row.entityId, { integer: true, min: 0 });
          checkNumber(errors, `${rpath}.birthGeneration`, row.birthGeneration, { integer: true, min: 0 });
          checkNumber(errors, `${rpath}.birthTick`, row.birthTick, { integer: true, min: 0 });
          checkString(errors, `${rpath}.visualKey`, row.visualKey);
          checkString(errors, `${rpath}.appearanceRevision`, row.appearanceRevision);
          for (const key of ['x', 'y', 'z', 'rot', 'bank', 'pitch']) checkNumber(errors, `${rpath}.${key}`, row[key]);
          if (row.scale !== undefined) checkNumber(errors, `${rpath}.scale`, row.scale);
          if (row.radius !== undefined) checkNumber(errors, `${rpath}.radius`, row.radius);
          const life = `${row.entityId}:${row.birthGeneration}:${row.birthTick}`;
          if (seenLives.has(life)) fail(errors, rpath, 'duplicate life identity in frame');
          seenLives.add(life);
          if (!tape.assets || !tape.assets[row.visualKey]) warnings.push(`${rpath}: visualKey ${row.visualKey} is absent from asset manifest`);
        });
      }

      if (!Array.isArray(frame.attachments)) fail(errors, `${path}.attachments`, 'expected array');
      else {
        frame.attachments.forEach((row, j) => {
          const apath = `${path}.attachments[${j}]`;
          if (!object(row)) return void fail(errors, apath, 'expected object');
          checkString(errors, `${apath}.id`, row.id);
          checkString(errors, `${apath}.kind`, row.kind);
          if (!object(row.a) || !object(row.b)) return void fail(errors, apath, 'expected endpoint objects a and b');
          for (const end of ['a', 'b']) {
            checkLifeRef(errors, `${apath}.${end}.life`, row[end].life);
            for (const key of ['x', 'y', 'z']) checkNumber(errors, `${apath}.${end}.${key}`, row[end][key]);
          }
        });
      }

      if (!Array.isArray(frame.cues)) fail(errors, `${path}.cues`, 'expected array');
      else {
        frame.cues.forEach((cue, j) => {
          const qpath = `${path}.cues[${j}]`;
          if (!object(cue)) return void fail(errors, qpath, 'expected object');
          checkString(errors, `${qpath}.kind`, cue.kind);
          checkNumber(errors, `${qpath}.time`, cue.time, { min: 0 });
          checkNumber(errors, `${qpath}.tick`, cue.tick, { integer: true, min: 0 });
          if (cue.life !== undefined) checkLifeRef(errors, `${qpath}.life`, cue.life);
          if (cue.otherLife !== undefined) checkLifeRef(errors, `${qpath}.otherLife`, cue.otherLife);
        });
      }
    });
  }

  return { ok: errors.length === 0, errors, warnings };
}

export function validateTapeOrThrow(tape) {
  const result = validateTape(tape);
  if (!result.ok) {
    const err = new Error(`invalid ${TAPE_SCHEMA} tape:\n${result.errors.slice(0, 80).join('\n')}`);
    err.validation = result;
    throw err;
  }
  return result;
}

export function summarizeTape(tape) {
  const frames = Array.isArray(tape?.frames) ? tape.frames : [];
  const lives = new Set();
  let rows = 0;
  let cues = 0;
  let attachments = 0;
  let maxRows = 0;
  for (const frame of frames) {
    rows += (frame.draw || []).length;
    cues += (frame.cues || []).length;
    attachments += (frame.attachments || []).length;
    maxRows = Math.max(maxRows, (frame.draw || []).length);
    for (const row of frame.draw || []) lives.add(`${row.entityId}:${row.birthGeneration}:${row.birthTick}`);
  }
  return {
    frames: frames.length,
    firstTick: frames[0]?.tick ?? null,
    lastTick: frames[frames.length - 1]?.tick ?? null,
    durationS: frames.length > 1 ? frames[frames.length - 1].simTime - frames[0].simTime : 0,
    drawRows: rows,
    maxRowsPerFrame: maxRows,
    uniqueLives: lives.size,
    cues,
    attachments,
    visualKeys: Object.keys(tape?.assets || {}).length,
  };
}
