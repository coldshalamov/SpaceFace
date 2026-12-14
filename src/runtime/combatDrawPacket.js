// A complete, latest-wins combat sample. The shared control page sits outside the
// wire payload, which has the same header and column layout on either transport.
function columns(names) {
  const fields = {};
  for (let index = 0; index < names.length; index++) fields[names[index]] = index;
  return Object.freeze({ ...fields, STRIDE: names.length });
}

export const COMBAT_DRAW_ROW = columns([
  'ID', 'BIRTH_GENERATION', 'BIRTH_TICK', 'VISUAL_KEY', 'APPEARANCE_REVISION',
  'X', 'Y', 'Z', 'ROT', 'BANK', 'PITCH', 'VX', 'VY', 'VZ', 'ANGULAR_VELOCITY',
  'FLAGS', 'ATTACHMENT_START', 'ATTACHMENT_COUNT', 'RADIUS', 'TEAM', 'OWNER_ID',
  'HULL', 'HULL_MAX', 'SHIELD', 'SHIELD_MAX',
]);
export const COMBAT_DRAW_ATTACHMENT = columns([
  'ID', 'KIND', 'SOURCE_ID', 'SOURCE_GENERATION', 'TARGET_ID', 'TARGET_GENERATION',
  'AX', 'AY', 'AZ', 'BX', 'BY', 'BZ', 'FLAGS',
  'REST_LENGTH', 'STRAIN', 'LOAD', 'REEL_STRENGTH', 'STRAIN_GLOW',
  'SOURCE_X', 'SOURCE_Z', 'SOURCE_ROT', 'SOURCE_VX', 'SOURCE_VZ', 'SOURCE_RADIUS', 'SOURCE_LINE_RADIUS',
  'TARGET_X', 'TARGET_Z', 'TARGET_LINE_RADIUS', 'TARGET_ROT',
]);
export const COMBAT_DRAW_CUE = columns([
  'SEQUENCE', 'KIND', 'ACTION_SEQUENCE', 'COMMIT',
  'SOURCE_ID', 'SOURCE_GENERATION', 'TARGET_ID', 'TARGET_GENERATION',
  'AX', 'AY', 'AZ', 'BX', 'BY', 'BZ', 'START_TIME', 'END_TIME', 'VISUAL_KEY', 'FLAGS',
]);
export const COMBAT_DRAW_BEAM = columns([
  'OWNER_ID', 'OWNER_GENERATION', 'MOUNT_SLOT', 'WEAPON_KEY',
  'FROM_X', 'FROM_Y', 'FROM_Z', 'TO_X', 'TO_Y', 'TO_Z', 'DIR', 'BURST',
]);

export const COMBAT_DRAW_PACKET_SCHEMA = 7;
export const COMBAT_DRAW_ACQUISITION_CAPACITY = 4096;
export const COMBAT_DRAW_PLAYER_RECIPE_CAPACITY = 4096;
const MAGIC = 0x43445031; // CDP1
const MAX_SEQUENCE = 0x7fffffff;
const MAX_CAPACITY = 65536;
const METADATA = [
  'epoch', 'schema', 'contentVersion', 'scope', 'coverageTick', 'gameplayCommit',
  'physicsCommit', 'simTime', 'timeOrigin', 'monotonicMs', 'resolvedInputSequence',
  'outcomeSequence', 'playerId', 'admissionGeneration', 'lifecycleGeneration',
  'adventureSceneRevision',
];
const ACQUISITION_LENGTH = 8 + METADATA.length;
const ACQUISITION_REVISION = ACQUISITION_LENGTH + 1;
const ACQUISITION_SOURCE_GEN = ACQUISITION_LENGTH + 2;
const BEAM_CAPACITY = ACQUISITION_SOURCE_GEN + 1;
const BEAM_COUNT = BEAM_CAPACITY + 1;
const PLAYER_RECIPE_KEY = BEAM_COUNT + 1;
const PLAYER_RECIPE_LENGTH = PLAYER_RECIPE_KEY + 1;
const HEADER = PLAYER_RECIPE_LENGTH + 1;
const DEFAULT_BEAM_CAPACITY = 64;
const PUBLISHED = 0;
const OWNER = 1;
const OVERFLOW = 2;
const INVALID = 3;
const WRITE_ERRORS = 4;
const EXHAUSTED = 5;
const CONTROL_BYTES = 24;

const integer = (value, min = 0, max = Number.MAX_SAFE_INTEGER) =>
  Number.isSafeInteger(value) && value >= min && value <= max;
const nonnegativeFinite = (value) => Number.isFinite(value) && value >= 0;
const isPlayerRecipeKey = (value) => integer(value, 1_500_000_000, 1_599_999_999);

function recipeBytesMatch(current, source, length) {
  if (current?.length !== length) return false;
  for (let i = 0; i < length; i++) {
    if (current[i] !== source[i]) return false;
  }
  return true;
}

function capacities(capacity, attachmentCapacity, cueCapacity, beamCapacity) {
  if (!integer(capacity, 1, MAX_CAPACITY) || !integer(attachmentCapacity, 0, MAX_CAPACITY)
    || !integer(cueCapacity, 0, MAX_CAPACITY) || !integer(beamCapacity, 0, MAX_CAPACITY)) return null;
  return { capacity, attachmentCapacity, cueCapacity, beamCapacity };
}

function payloadBytes(layout) {
  return numericPayloadBytes(layout) + COMBAT_DRAW_ACQUISITION_CAPACITY + COMBAT_DRAW_PLAYER_RECIPE_CAPACITY;
}

function numericPayloadBytes(layout) {
  return 8 * (HEADER + layout.capacity * COMBAT_DRAW_ROW.STRIDE
    + layout.attachmentCapacity * COMBAT_DRAW_ATTACHMENT.STRIDE
    + layout.cueCapacity * COMBAT_DRAW_CUE.STRIDE
    + layout.beamCapacity * COMBAT_DRAW_BEAM.STRIDE);
}

function bindPayload(buffer, layout, offset = 0) {
  const numericBytes = numericPayloadBytes(layout);
  const data = new Float64Array(buffer, offset, numericBytes / 8);
  const rowsEnd = HEADER + layout.capacity * COMBAT_DRAW_ROW.STRIDE;
  const attachmentsEnd = rowsEnd + layout.attachmentCapacity * COMBAT_DRAW_ATTACHMENT.STRIDE;
  const cuesEnd = attachmentsEnd + layout.cueCapacity * COMBAT_DRAW_CUE.STRIDE;
  return {
    buffer, data, header: data.subarray(0, HEADER),
    playerRecipe: new Uint8Array(buffer, offset + numericBytes + COMBAT_DRAW_ACQUISITION_CAPACITY,
      COMBAT_DRAW_PLAYER_RECIPE_CAPACITY),
    columns: Object.freeze({
      ...layout,
      rows: data.subarray(HEADER, rowsEnd),
      attachments: data.subarray(rowsEnd, attachmentsEnd),
      cues: data.subarray(attachmentsEnd, cuesEnd),
      beams: data.subarray(cuesEnd),
      acquisition: new Uint8Array(buffer, offset + numericBytes, COMBAT_DRAW_ACQUISITION_CAPACITY),
    }),
  };
}

function bindShared(descriptor) {
  const sab = descriptor?.sab;
  if (typeof SharedArrayBuffer !== 'function' || !(sab instanceof SharedArrayBuffer)) return null;
  const layout = capacities(descriptor.capacity, descriptor.attachmentCapacity, descriptor.cueCapacity, descriptor.beamCapacity);
  if (!layout) return null;
  const size = payloadBytes(layout);
  if (sab.byteLength !== CONTROL_BYTES + size * 2) return null;
  return {
    layout,
    control: new Int32Array(sab, 0, CONTROL_BYTES / 4),
    banks: [bindPayload(sab, layout, CONTROL_BYTES), bindPayload(sab, layout, CONTROL_BYTES + size)],
  };
}

export function createSharedCombatDrawPacket(capacity = 4096, {
  attachmentCapacity = 512, cueCapacity = 256, beamCapacity = DEFAULT_BEAM_CAPACITY,
} = {}) {
  if (typeof SharedArrayBuffer !== 'function' || globalThis.crossOriginIsolated === false) return null;
  const layout = capacities(capacity, attachmentCapacity, cueCapacity, beamCapacity);
  if (!layout) throw new RangeError('Invalid combat draw packet capacities');
  return { ...layout, sab: new SharedArrayBuffer(CONTROL_BYTES + payloadBytes(layout) * 2) };
}

function validMetadata(meta) {
  return integer(meta.epoch, 1) && meta.schema === COMBAT_DRAW_PACKET_SCHEMA
    && integer(meta.contentVersion, 1) && integer(meta.scope) && integer(meta.coverageTick)
    && integer(meta.gameplayCommit) && integer(meta.physicsCommit) && integer(meta.playerId)
    && integer(meta.admissionGeneration) && integer(meta.lifecycleGeneration)
    && integer(meta.adventureSceneRevision)
    && integer(meta.resolvedInputSequence) && integer(meta.outcomeSequence)
    && nonnegativeFinite(meta.simTime) && nonnegativeFinite(meta.timeOrigin)
    && nonnegativeFinite(meta.monotonicMs);
}

function commitRegressed(sample, previous) {
  return sample.coverageTick < previous.coverageTick || sample.gameplayCommit < previous.gameplayCommit
    || sample.physicsCommit < previous.physicsCommit || sample.simTime < previous.simTime
    || sample.resolvedInputSequence < previous.resolvedInputSequence || sample.outcomeSequence < previous.outcomeSequence;
}

function validPair(values, offset) {
  const id = values[offset];
  return integer(id) && (id === 0 ? values[offset + 1] === 0 : integer(values[offset + 1], 1));
}

function finiteRange(values, start, end) {
  for (let index = start; index < end; index++) {
    if (!Number.isFinite(values[index])) return false;
  }
  return true;
}

function validRows(packet, seen) {
  const { rows, rowCount, attachments, attachmentCount, cues, cueCount } = packet;
  const actor = COMBAT_DRAW_ROW;
  const attachment = COMBAT_DRAW_ATTACHMENT;
  const cue = COMBAT_DRAW_CUE;
  seen.clear();
  for (let row = 0; row < rowCount; row++) {
    const offset = row * actor.STRIDE;
    const id = rows[offset + actor.ID];
    const start = rows[offset + actor.ATTACHMENT_START];
    const count = rows[offset + actor.ATTACHMENT_COUNT];
    if (!integer(id, 1) || seen.has(id) || !integer(rows[offset + actor.BIRTH_GENERATION], 1)
      || !integer(rows[offset + actor.BIRTH_TICK], 0, packet.coverageTick)
      || !integer(rows[offset + actor.VISUAL_KEY], 1) || !integer(rows[offset + actor.APPEARANCE_REVISION])
      || !finiteRange(rows, offset + actor.X, offset + actor.FLAGS)
      || !integer(rows[offset + actor.FLAGS])
      || !nonnegativeFinite(rows[offset + actor.RADIUS])
      || !integer(rows[offset + actor.TEAM]) || !integer(rows[offset + actor.OWNER_ID])
      || !finiteRange(rows, offset + actor.HULL, offset + actor.STRIDE)
      || !integer(start, 0, attachmentCount) || !integer(count, 0, attachmentCount - start)) return false;
    seen.add(id);
  }
  for (let row = 0; row < attachmentCount; row++) {
    const offset = row * attachment.STRIDE;
    if (!integer(attachments[offset + attachment.ID], 1) || !integer(attachments[offset + attachment.KIND], 1)
      || !validPair(attachments, offset + attachment.SOURCE_ID)
      || !validPair(attachments, offset + attachment.TARGET_ID)
      || !finiteRange(attachments, offset + attachment.AX, offset + attachment.FLAGS)
      || !integer(attachments[offset + attachment.FLAGS])
      || !finiteRange(attachments, offset + attachment.REST_LENGTH, offset + attachment.STRIDE)) return false;
  }
  let previousCue = 0;
  for (let row = 0; row < cueCount; row++) {
    const offset = row * cue.STRIDE;
    const sequence = cues[offset + cue.SEQUENCE];
    if (!integer(sequence, previousCue + 1, packet.outcomeSequence) || !integer(cues[offset + cue.KIND], 1)
      || !integer(cues[offset + cue.ACTION_SEQUENCE], 0, packet.resolvedInputSequence)
      || !integer(cues[offset + cue.COMMIT], 0, packet.gameplayCommit)
      || !validPair(cues, offset + cue.SOURCE_ID) || !validPair(cues, offset + cue.TARGET_ID)
      || !finiteRange(cues, offset + cue.AX, offset + cue.VISUAL_KEY)
      || !nonnegativeFinite(cues[offset + cue.START_TIME]) || cues[offset + cue.END_TIME] < cues[offset + cue.START_TIME]
      || !integer(cues[offset + cue.VISUAL_KEY]) || !integer(cues[offset + cue.FLAGS])) return false;
    previousCue = sequence;
  }
  const { beams, beamCount } = packet;
  const beam = COMBAT_DRAW_BEAM;
  seen.clear();
  for (let row = 0; row < beamCount; row++) {
    const offset = row * beam.STRIDE;
    const owner = beams[offset + beam.OWNER_ID];
    const slot = beams[offset + beam.MOUNT_SLOT];
    if (!integer(owner, 1) || !integer(beams[offset + beam.OWNER_GENERATION], 1)
      || !integer(slot, -1) || !integer(beams[offset + beam.WEAPON_KEY], 1)
      || !finiteRange(beams, offset + beam.FROM_X, offset + beam.BURST)
      || !integer(beams[offset + beam.BURST], 1)) return false;
    const mount = `${owner}:${slot}`;
    if (seen.has(mount)) return false;
    seen.add(mount);
  }
  return true;
}

function stamp(payload, packet, layout, sequence) {
  const { header } = payload;
  header[0] = MAGIC;
  header[1] = sequence;
  header[2] = layout.capacity;
  header[3] = layout.attachmentCapacity;
  header[4] = layout.cueCapacity;
  header[5] = packet.rowCount;
  header[6] = packet.attachmentCount;
  header[7] = packet.cueCount;
  for (let i = 0; i < METADATA.length; i++) header[8 + i] = packet[METADATA[i]];
  header[ACQUISITION_LENGTH] = packet.acquisitionLength;
  header[ACQUISITION_REVISION] = packet.acquisitionRevision;
  header[ACQUISITION_SOURCE_GEN] = packet.acquisitionSourceGeneration;
  header[BEAM_CAPACITY] = layout.beamCapacity;
  header[BEAM_COUNT] = packet.beamCount;
  header[PLAYER_RECIPE_KEY] = packet.playerRecipeKey;
  header[PLAYER_RECIPE_LENGTH] = packet.playerRecipeLength;
}

function copyRows(source, target, packet) {
  target.rows.set(source.rows.subarray(0, packet.rowCount * COMBAT_DRAW_ROW.STRIDE));
  target.attachments.set(source.attachments.subarray(0, packet.attachmentCount * COMBAT_DRAW_ATTACHMENT.STRIDE));
  target.cues.set(source.cues.subarray(0, packet.cueCount * COMBAT_DRAW_CUE.STRIDE));
  target.beams.set(source.beams.subarray(0, packet.beamCount * COMBAT_DRAW_BEAM.STRIDE));
}

/**
 * One writer owns a transport for one epoch. The synchronous fill callback gets
 * reusable private columns and writes every field of its announced rows.
 * Return { rowCount, attachmentCount, cueCount, beamCount }; optional counts default to zero.
 * A dynamic player recipe supplies both playerRecipeKey and playerRecipeBytes.
 * An unrepresentable complete count rejects the whole sample. Callers may skip
 * filling a section that exceeds its capacity and report its required count.
 */
export function createCombatDrawPacketWriter(descriptor = null, {
  capacity = 4096, attachmentCapacity = 512, cueCapacity = 256, beamCapacity = DEFAULT_BEAM_CAPACITY,
} = {}) {
  const table = bindShared(descriptor);
  if (descriptor && !table) throw new TypeError('Invalid shared combat draw packet');
  const layout = table?.layout ?? capacities(capacity, attachmentCapacity, cueCapacity, beamCapacity);
  if (!layout) throw new RangeError('Invalid combat draw packet capacities');
  const allocate = () => bindPayload(new ArrayBuffer(payloadBytes(layout)), layout);
  let staging = allocate();
  let spare = table ? null : allocate();
  let pending = null;
  let inflight = null;
  let published = 0;
  let epoch = 0;
  let writing = false;
  const stats = {
    writes: 0, overflow: 0, invalid: 0, writeErrors: 0, coalesced: 0, staleCredit: 0,
    exhausted: 0, undelivered: 0,
  };
  const packet = {};
  const publishedBoundary = {};
  const seen = new Set();
  if (table && Atomics.compareExchange(table.control, OWNER, 0, 1) !== 0) {
    throw new Error('Shared combat draw packet already has a writer');
  }

  function reject(key, index) {
    stats[key]++;
    if (table) Atomics.add(table.control, index, 1);
    return 0;
  }

  function write(meta, fill) {
    if (published === MAX_SEQUENCE) return reject('exhausted', EXHAUSTED);
    if (writing) return reject('writeErrors', WRITE_ERRORS);
    writing = true;
    try {
      if (!meta) return reject('invalid', INVALID);
      for (const field of METADATA) packet[field] = meta[field];
      if (packet.admissionGeneration === undefined) packet.admissionGeneration = 0;
      if (packet.lifecycleGeneration === undefined) packet.lifecycleGeneration = 0;
      if (packet.adventureSceneRevision === undefined) packet.adventureSceneRevision = 0;
      if (!validMetadata(packet) || (epoch && (packet.epoch !== epoch || commitRegressed(packet, publishedBoundary)))) {
        return reject('invalid', INVALID);
      }
      const counts = fill(staging.columns);
      packet.rowCount = counts?.rowCount;
      packet.attachmentCount = counts?.attachmentCount ?? 0;
      packet.cueCount = counts?.cueCount ?? 0;
      packet.beamCount = counts?.beamCount ?? 0;
      const length = counts?.acquisitionLength;
      const revision = counts?.acquisitionRevision;
      const sourceGeneration = counts?.acquisitionSourceGeneration;
      const hasAcquisition = integer(length, 1, COMBAT_DRAW_ACQUISITION_CAPACITY)
        && integer(revision, 1) && integer(sourceGeneration, 1) && packet.playerId > 0;
      packet.acquisitionLength = hasAcquisition ? length : 0;
      packet.acquisitionRevision = hasAcquisition ? revision : 0;
      packet.acquisitionSourceGeneration = hasAcquisition ? sourceGeneration : 0;
      const recipeBytes = counts?.playerRecipeBytes ?? null;
      const recipeKey = counts?.playerRecipeKey ?? 0;
      if (recipeBytes !== null || recipeKey !== 0) {
        if (!(recipeBytes instanceof Uint8Array)
          || !integer(recipeBytes.length, 1, COMBAT_DRAW_PLAYER_RECIPE_CAPACITY)
          || !isPlayerRecipeKey(recipeKey) || packet.playerId <= 0) return reject('invalid', INVALID);
      }
      packet.playerRecipeKey = recipeKey;
      packet.playerRecipeLength = recipeBytes?.length ?? 0;
      if (!integer(packet.rowCount) || !integer(packet.attachmentCount) || !integer(packet.cueCount)
        || !integer(packet.beamCount)) {
        return reject('invalid', INVALID);
      }
      if (packet.rowCount > layout.capacity || packet.attachmentCount > layout.attachmentCapacity
        || packet.cueCount > layout.cueCapacity || packet.beamCount > layout.beamCapacity) return reject('overflow', OVERFLOW);
      Object.assign(packet, staging.columns);
      if (!validRows(packet, seen)) return reject('invalid', INVALID);
      const sequence = published + 1;
      if (table) {
        const bank = table.banks[sequence & 1];
        copyRows(staging.columns, bank.columns, packet);
        if (hasAcquisition) bank.columns.acquisition.set(staging.columns.acquisition.subarray(0, length));
        if (recipeBytes) bank.playerRecipe.set(recipeBytes);
        stamp(bank, packet, layout, sequence);
        Atomics.store(table.control, PUBLISHED, sequence);
      } else {
        if (recipeBytes) staging.playerRecipe.set(recipeBytes);
        stamp(staging, packet, layout, sequence);
        const nextStaging = pending ?? spare ?? allocate();
        if (pending) stats.coalesced++;
        else spare = null;
        pending = staging;
        staging = nextStaging;
      }
      epoch = packet.epoch;
      published = sequence;
      publishedBoundary.coverageTick = packet.coverageTick;
      publishedBoundary.gameplayCommit = packet.gameplayCommit;
      publishedBoundary.physicsCommit = packet.physicsCommit;
      publishedBoundary.simTime = packet.simTime;
      publishedBoundary.resolvedInputSequence = packet.resolvedInputSequence;
      publishedBoundary.outcomeSequence = packet.outcomeSequence;
      stats.writes++;
      return sequence;
    } catch {
      return reject('writeErrors', WRITE_ERRORS);
    } finally {
      writing = false;
    }
  }

  // Taking a transfer reserves the sole posting slot until matching credit.
  function takeTransfer() {
    if (inflight || !pending) return null;
    const sequence = pending.header[1];
    const buffer = pending.buffer;
    pending = null;
    inflight = Object.freeze({ epoch, sequence, buffer });
    return inflight;
  }

  // A staged reader gets the same encoding without borrowing ordinary
  // transfer credit or taking ownership of the ordinary pending buffer.
  function copyPendingTransfer(recycled) {
    if (!pending) return null;
    const source = pending.buffer;
    const buffer = recycled?.byteLength === source.byteLength ? recycled : new ArrayBuffer(source.byteLength);
    new Uint8Array(buffer).set(new Uint8Array(source));
    return { epoch, sequence: pending.header[1], buffer };
  }

  // A synchronous post failure can only roll back the exact envelope just taken.
  function returnUndeliveredTransfer(transfer) {
    if (!inflight || transfer !== inflight) return false;
    inflight = null;
    stats.undelivered++;
    if (transfer.buffer.byteLength !== payloadBytes(layout)) return true;
    const returned = bindPayload(transfer.buffer, layout);
    if (pending) {
      spare = returned;
      stats.coalesced++;
    } else {
      pending = returned;
    }
    return true;
  }

  function returnCredit(credit) {
    if (!inflight || credit?.epoch !== inflight.epoch || credit.sequence !== inflight.sequence
      || !(credit.buffer instanceof ArrayBuffer)) {
      stats.staleCredit++;
      return false;
    }
    // Matching credit confirms delivery even if the rejected buffer cannot be recycled.
    if (credit.buffer.byteLength === payloadBytes(layout)) spare = bindPayload(credit.buffer, layout);
    inflight = null;
    return true;
  }

  return {
    shared: Boolean(table), write, takeTransfer, copyPendingTransfer, returnCredit, returnUndeliveredTransfer,
    getStats: () => ({ ...stats }),
  };
}

/**
 * Read-only access to the two most recent coherent samples. Their arrays are
 * private to this reader. A sample may be held while current or previous; copy
 * it for longer retention. Only each section's announced rows are usable.
 */
export function createCombatDrawPacketReader({ validateSample = null } = {}) {
  let table = null;
  let current = null;
  let previous = null;
  let next = {};
  let epoch = 0;
  let attemptedShared = 0;
  const seen = new Set();
  const stats = { accepted: 0, invalid: 0, stale: 0, raced: 0 };

  function reset(expectedEpoch = 0) {
    if (!integer(expectedEpoch)) throw new RangeError('Invalid combat draw packet epoch');
    current = null;
    previous = null;
    next = {};
    attemptedShared = 0;
    epoch = expectedEpoch;
  }

  function bindSharedReader(descriptor) {
    const binding = bindShared(descriptor);
    if (!binding) {
      stats.invalid++;
      return false;
    }
    if (binding.control.buffer !== table?.control.buffer) attemptedShared = 0;
    table = binding;
    return true;
  }

  function copySample(payload, sequence) {
    const { header, columns: source } = payload;
    if (header[0] !== MAGIC || header[1] !== sequence || !integer(sequence, 1, MAX_SEQUENCE)
      || header[2] !== source.capacity || header[3] !== source.attachmentCapacity || header[4] !== source.cueCapacity
      || header[BEAM_CAPACITY] !== source.beamCapacity) return 'invalid';
    for (let i = 0; i < METADATA.length; i++) next[METADATA[i]] = header[8 + i];
    next.sequence = sequence;
    next.rowCount = header[5];
    next.attachmentCount = header[6];
    next.cueCount = header[7];
    next.beamCount = header[BEAM_COUNT];
    if (!validMetadata(next) || !integer(next.rowCount, 0, source.capacity)
      || !integer(next.attachmentCount, 0, source.attachmentCapacity)
      || !integer(next.cueCount, 0, source.cueCapacity)
      || !integer(next.beamCount, 0, source.beamCapacity)) return 'invalid';
    if ((epoch && epoch !== next.epoch)
      || (current && (sequence <= current.sequence || commitRegressed(next, current)))) return 'stale';
    const recipeKey = header[PLAYER_RECIPE_KEY];
    const recipeLength = header[PLAYER_RECIPE_LENGTH];
    if ((recipeKey !== 0 || recipeLength !== 0) && (!isPlayerRecipeKey(recipeKey)
      || !integer(recipeLength, 1, COMBAT_DRAW_PLAYER_RECIPE_CAPACITY) || next.playerId <= 0)) return 'invalid';
    next.playerRecipeKey = recipeKey;
    next.playerRecipeBytes = recipeKey === 0 ? null
      : current?.playerRecipeKey === recipeKey && current.epoch === next.epoch && current.playerId === next.playerId
        && current.admissionGeneration === next.admissionGeneration && current.lifecycleGeneration === next.lifecycleGeneration
        && recipeBytesMatch(current.playerRecipeBytes, payload.playerRecipe, recipeLength)
        ? current.playerRecipeBytes : payload.playerRecipe.slice(0, recipeLength);
    const rowsLength = source.capacity * COMBAT_DRAW_ROW.STRIDE;
    const attachmentsLength = source.attachmentCapacity * COMBAT_DRAW_ATTACHMENT.STRIDE;
    const cuesLength = source.cueCapacity * COMBAT_DRAW_CUE.STRIDE;
    const beamsLength = source.beamCapacity * COMBAT_DRAW_BEAM.STRIDE;
    if (next.rows?.length !== rowsLength) next.rows = new Float64Array(rowsLength);
    if (next.attachments?.length !== attachmentsLength) next.attachments = new Float64Array(attachmentsLength);
    if (next.cues?.length !== cuesLength) next.cues = new Float64Array(cuesLength);
    if (next.beams?.length !== beamsLength) next.beams = new Float64Array(beamsLength);
    copyRows(source, next, next);
    const length = header[ACQUISITION_LENGTH];
    const revision = header[ACQUISITION_REVISION];
    const sourceGeneration = header[ACQUISITION_SOURCE_GEN];
    const hasAcquisition = integer(length, 1, COMBAT_DRAW_ACQUISITION_CAPACITY)
      && integer(revision, 1) && integer(sourceGeneration, 1) && next.playerId > 0;
    next.acquisitionRevision = hasAcquisition ? revision : 0;
    next.acquisitionSourceGeneration = hasAcquisition ? sourceGeneration : 0;
    next.acquisitionBytes = !hasAcquisition ? null
      : current?.acquisitionRevision === revision && current.acquisitionSourceGeneration === sourceGeneration
        && current.playerId === next.playerId && current.admissionGeneration === next.admissionGeneration
        && current.lifecycleGeneration === next.lifecycleGeneration
        && current.acquisitionBytes?.length === length
        ? current.acquisitionBytes : source.acquisition.slice(0, length);
    if (!validRows(next, seen)) return 'invalid';
    if (validateSample) {
      try {
        if (!validateSample(next)) return 'invalid';
      } catch {
        return 'invalid';
      }
    }
    return null;
  }

  function finish(result) {
    if (result) {
      stats[result]++;
      return;
    }
    const spare = previous;
    previous = current;
    current = next;
    next = spare ?? {};
    epoch = current.epoch;
    stats.accepted++;
  }

  function read() {
    if (!table) return current;
    const sequence = Atomics.load(table.control, PUBLISHED);
    if (sequence === 0 || sequence === attemptedShared) return current;
    const result = copySample(table.banks[sequence & 1], sequence);
    if (Atomics.load(table.control, PUBLISHED) !== sequence) {
      stats.raced++;
      return current;
    }
    attemptedShared = sequence;
    finish(result);
    return current;
  }

  // Return credit even when a valid envelope names a rejected payload.
  function acceptTransfer(envelope) {
    const { buffer, epoch: messageEpoch, sequence } = envelope ?? {};
    if (!(buffer instanceof ArrayBuffer) || !integer(messageEpoch, 1) || !integer(sequence, 1, MAX_SEQUENCE)) {
      stats.invalid++;
      return null;
    }
    if (buffer.byteLength < HEADER * 8 || table) {
      stats.invalid++;
      return envelope;
    }
    const header = new Float64Array(buffer, 0, HEADER);
    const layout = capacities(header[2], header[3], header[4], header[BEAM_CAPACITY]);
    if (!layout || buffer.byteLength !== payloadBytes(layout) || header[8] !== messageEpoch) stats.invalid++;
    else finish(copySample(bindPayload(buffer, layout), sequence));
    return envelope;
  }

  return {
    bindShared: bindSharedReader, acceptTransfer, read, reset,
    get previous() { return previous; },
    getStats: () => ({
      ...stats,
      overflow: table ? Atomics.load(table.control, OVERFLOW) >>> 0 : 0,
      producerInvalid: table ? Atomics.load(table.control, INVALID) >>> 0 : 0,
      writeErrors: table ? Atomics.load(table.control, WRITE_ERRORS) >>> 0 : 0,
      exhausted: table ? Atomics.load(table.control, EXHAUSTED) >>> 0 : 0,
    }),
  };
}
