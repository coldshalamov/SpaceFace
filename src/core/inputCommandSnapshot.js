// Bounded fixed-tick snapshots of the raw input command surface. Slots and readers are allocated
// once; normal reserve/capture/consume traffic retains no state.input object graphs.

import { finite } from './math.js';

const EMPTY_OBJECT = Object.freeze({});

const ACTION_KEYS = Object.freeze([
  'brake',
  'cruise',
  'tetherFire',
  'tetherCut',
  'reelDelta',
  'chargeThrow',
  'chargeDetonate',
  'scanPulse',
  'autopursuit',
  'deployBeacon',
  'deployShieldPylon',
  'cloakToggle',
  'throwArm',
  'throwTap',
  'throwLaunch',
  'travelBurn',
  'deployMassSeed',
  'deployWell',
  'deployRepulsor',
  'toggleClearingCone',
  'pullAimX', 'pullAimZ', 'pinAimX', 'pinAimZ', 'bombAimX', 'bombAimZ',
  'toggleSkimCollector',
  'gyreSnare',
  'siteBeam',
  'aimedMine',
  'contextWheel',
  // OVH-01c2 conjurer_deep_cast — the measured hold beside each one-shot power action, in
  // integer sim ticks (0 = tap). Numbers, not booleans; commandValue passes finite numbers
  // through, so the recorded command carries the depth into replays and the worker lane.
  'deployWellHoldTicks',
  'deployRepulsorHoldTicks',
  'deployMassSeedHoldTicks',
  'chargeThrowHoldTicks',
  // The one-shot action the bomb hold field deepens must ride the same record.
  'dropBomb',
  'dropBombHoldTicks',
]);

const MASSLINE_KEYS = Object.freeze([
  'phase',
  'latch',
  'cut',
  'lineControl',
  'lineLength',
  'reelIn',
  'payOut',
  'orbitDirection',
  'pump',
  'buffered',
  'source',
]);

const TRAVEL_KEYS = Object.freeze([
  'state',
  'cap',
  'ceiling',
  'rampMult',
  'spoolT',
  'cooldownT',
  'engagedT',
  'breakReason',
]);

const AXIS_KEYS = Object.freeze([
  'moveX',
  'moveZ',
  'turnIntent',
  'backing',
  'aimWorldX',
  'aimWorldY',
  'aimWorldZ',
  'aimAngle',
  'mouseNdcX',
  'mouseNdcY',
  'pointerScreenX',
  'pointerScreenY',
  'pointerScreenActive',
  'saucerViewYaw',
  'pitchIntent',
  'flyHeading',
]);

const AUTO_TARGET_KEYS = Object.freeze([
  'active',
  'screenX',
  'screenY',
  'worldX',
  'worldZ',
  'magnitude',
]);

const COMMAND_KEYS = Object.freeze([
  'boost',
  'brake',
  'fire',
  'fireGroup',
  'autoFire',
  'aimIntentActive',
  'deployCountermeasure',
  'tetherMode',
]);

const SLOT_FREE = 0;
const SLOT_RESERVED = 1;
const SLOT_CAPTURED = 2;
const SLOT_CONSUMING = 3;

function commandValue(value) {
  if (value == null || typeof value === 'string' || typeof value === 'boolean') return value;
  return Number.isFinite(value) ? value : null;
}

function createScalarMap(keys, initialValue = null) {
  const map = Object.create(null);
  for (const key of keys) map[key] = initialValue;
  return map;
}

export function createInputCommandSnapshotRecord() {
  return {
    sequence: 0,
    targetTick: 0,
    lifecycleGeneration: 0,
    boost: false,
    brake: false,
    fire: false,
    fireGroup: null,
    autoFire: false,
    aimIntentActive: false,
    deployCountermeasure: false,
    tetherMode: null,
    axes: createScalarMap(AXIS_KEYS, 0),
    actions: createScalarMap(ACTION_KEYS, false),
    massline: createScalarMap(MASSLINE_KEYS),
    travelDrive: createScalarMap(TRAVEL_KEYS),
    autoTarget: createScalarMap(AUTO_TARGET_KEYS, 0),
  };
}

function requireLease(slot, token) {
  if (slot.status !== SLOT_CONSUMING || token !== slot.activeLease) {
    throw new Error('InputCommandSnapshot lease is no longer active');
  }
  return slot.data;
}

function createSlot() {
  const slot = {
    status: SLOT_FREE,
    priorTargetTick: 0,
    activeLease: 0,
    data: { sequence: 0, targetTick: 0, lifecycleGeneration: 0 },
    row: new Array(COMMAND_WIDTH),
    view: null,
    reader: null,
  };
  slot.reader = Object.freeze({
    copyTo(token, target) {
      const header = requireLease(slot, token);
      if (!target || typeof target !== 'object') {
        throw new TypeError('InputCommandSnapshot reader requires a caller-owned record');
      }
      target.sequence = header.sequence;
      target.targetTick = header.targetTick;
      target.lifecycleGeneration = header.lifecycleGeneration;
      return unpackCommand(target, slot.row, 0);
    },
    read(token, group, key) {
      const header = requireLease(slot, token);
      if (group === 'metadata') return header[key];
      const data = slot.view ??= unpackCommand(createInputCommandSnapshotRecord(), slot.row, 0);
      if (group === 'command') return data[key];
      const values = data[group];
      return values && typeof values === 'object' ? values[key] : undefined;
    },
  });
  return slot;
}

// Both the observer queue and the replay ring use this scalar layout. Keep
// analog values at simulation precision and preserve nullable commands.
const COMMAND_WIDTH = COMMAND_KEYS.length + AXIS_KEYS.length + ACTION_KEYS.length
  + MASSLINE_KEYS.length + TRAVEL_KEYS.length + AUTO_TARGET_KEYS.length;

function packCommand(row, at, input) {
  const source = input && typeof input === 'object' ? input : EMPTY_OBJECT;
  const aimWorld = source.aimWorld || EMPTY_OBJECT;
  const mouseNdc = source.mouseNdc || EMPTY_OBJECT;
  const pointer = source.pointerScreen || EMPTY_OBJECT;
  const actions = source.actions || EMPTY_OBJECT;
  const massline = actions.massline || EMPTY_OBJECT;
  const travel = source.travelDrive || EMPTY_OBJECT;
  const autoTarget = source.autoTargetVector || EMPTY_OBJECT;

  row[at++] = source.boost === true;
  row[at++] = source.brake === true;
  row[at++] = source.fire === true;
  row[at++] = commandValue(source.fireGroup);
  row[at++] = source.autoFire === true;
  row[at++] = source.aimIntentActive === true;
  row[at++] = source.deployCountermeasure === true;
  row[at++] = commandValue(source.tetherMode);

  row[at++] = finite(source.moveX);
  row[at++] = finite(source.moveZ);
  row[at++] = finite(source.turnIntent);
  row[at++] = finite(source.backing);
  row[at++] = finite(aimWorld.x);
  row[at++] = Number.isFinite(aimWorld.y) ? aimWorld.y : null;
  row[at++] = finite(aimWorld.z);
  row[at++] = finite(source.aimAngle);
  row[at++] = finite(mouseNdc.x);
  row[at++] = finite(mouseNdc.y);
  row[at++] = finite(pointer.x);
  row[at++] = finite(pointer.y);
  row[at++] = pointer.active === true;
  row[at++] = Number.isFinite(source.saucerViewYaw) ? source.saucerViewYaw : null;
  row[at++] = Number.isFinite(source.pitchIntent) ? source.pitchIntent : null;
  row[at++] = Number.isFinite(source.flyHeading) ? source.flyHeading : null;

  for (const key of ACTION_KEYS) row[at++] = commandValue(actions[key]);
  for (const key of MASSLINE_KEYS) row[at++] = commandValue(massline[key]);
  for (const key of TRAVEL_KEYS) row[at++] = commandValue(travel[key]);

  row[at++] = autoTarget.active === true;
  row[at++] = finite(autoTarget.screenX);
  row[at++] = finite(autoTarget.screenY);
  row[at++] = finite(autoTarget.worldX);
  row[at++] = finite(autoTarget.worldZ);
  row[at++] = finite(autoTarget.magnitude);
}

function unpackCommand(data, row, at) {
  for (const key of COMMAND_KEYS) data[key] = row[at++];
  for (const key of AXIS_KEYS) data.axes[key] = row[at++];
  for (const key of ACTION_KEYS) data.actions[key] = row[at++];
  for (const key of MASSLINE_KEYS) data.massline[key] = row[at++];
  for (const key of TRAVEL_KEYS) data.travelDrive[key] = row[at++];
  for (const key of AUTO_TARGET_KEYS) data.autoTarget[key] = row[at++];
  return data;
}

/**
 * Project a captured input snapshot record back into the schema-bounded frame.input surface the
 * deterministic lab tape driver consumes (moveX/moveZ/turnIntent/boost/fire/aimAngle/reelDelta + the
 * massline grammar fields). Authored massline fields win when the caller supplies them.
 */
export function projectInputCommandRecord(data, keys = null, authored = null) {
  if (!data || typeof data !== 'object') return { moveX: 0, moveZ: 0, turnIntent: 0 };
  const axes = data.axes || EMPTY_OBJECT;
  const actions = data.actions || EMPTY_OBJECT;
  const massline = data.massline || EMPTY_OBJECT;
  const out = {
    moveX: finite(axes.moveX),
    moveZ: finite(axes.moveZ),
    turnIntent: finite(axes.turnIntent),
    boost: data.boost === true,
    fire: data.fire === true,
    // The winch axis lives on the action group (input.js writes actions.reelDelta every tick);
    // a massline-group value wins if a future command schema publishes one. finite() takes one
    // argument — the previous nested call silently discarded the action-group fallback and
    // replayed every captured reel as 0.
    reelDelta: Number.isFinite(massline.reelDelta)
      ? massline.reelDelta
      : finite(actions.reelDelta),
    // The held lash round-trips like masslineHeld — a captured gyreSnare:true
    // must not replay beam-silent.
    gyreSnare: actions.gyreSnare === true,
  };
  if (axes.backing > 0) out.backing = axes.backing;
  if (Number.isFinite(axes.flyHeading)) out.flyHeading = axes.flyHeading;
  if (Number.isFinite(axes.saucerViewYaw)) out.saucerViewYaw = axes.saucerViewYaw;
  if (Number.isFinite(axes.pitchIntent)) out.pitchIntent = axes.pitchIntent;
  if (Number.isFinite(axes.aimWorldY)) out.aimWorldY = axes.aimWorldY;
  if (authored && typeof authored === 'object') {
    if (Number.isFinite(authored.aimAngle)) out.aimAngle = Number(authored.aimAngle);
    if (typeof authored.masslineHeld === 'boolean') out.masslineHeld = authored.masslineHeld;
    if (typeof authored.gyreSnare === 'boolean') out.gyreSnare = authored.gyreSnare;
    if (Number.isFinite(authored.lineLength)) out.lineLength = Number(authored.lineLength);
    if (Number.isFinite(authored.orbitDirection)) out.orbitDirection = Number(authored.orbitDirection);
  }
  return out;
}

/**
 * Bounded fixed-tick history of input command records for replay (PQ-160.00).
 *
 * One reused slot per tick in a ring: capacity = windowSeconds * tickRate (30 s at 60 Hz = 1800).
 * Records are copied into caller-owned slot storage — no state.input object graph is retained.
 * `toTape()` reconstructs the runner-consumed { events, frames } tape for deterministic replay.
 */
export function createInputCommandHistory(options = {}) {
  const tickRate = Number.isFinite(options.tickRate) && options.tickRate > 0
    ? options.tickRate
    : 60;
  const seconds = Number.isFinite(options.seconds) && options.seconds > 0 ? options.seconds : 30;
  const capacity = Math.max(1, Math.floor(
    Number.isFinite(options.capacity) && options.capacity > 0
      ? options.capacity
      : Math.round(seconds * tickRate),
  ));
  // Three header fields followed by the sampled command. A flight writes
  // directly here without building 1,800 sets of nested dictionaries at boot.
  const width = 3 + COMMAND_WIDTH;
  const rows = new Array(width * capacity);
  const extras = new Array(capacity);
  let write = 0;
  let size = 0;
  let recorded = 0;
  let overwritten = 0;
  let firstTick = -1;
  let lastTick = -1;

  function record(tick, input, meta = EMPTY_OBJECT) {
    const t = Number.isFinite(tick) ? Math.max(0, Math.floor(tick)) : 0;
    if (size >= capacity) overwritten++;
    const at = write * width;
    rows[at] = t;
    rows[at + 1] = Number.isSafeInteger(meta.sequence) ? meta.sequence : recorded + 1;
    rows[at + 2] = Number.isSafeInteger(meta.lifecycleGeneration) && meta.lifecycleGeneration >= 0
      ? meta.lifecycleGeneration : 0;
    packCommand(rows, at + 3, input);
    extras[write] = meta.keys || meta.events?.length || meta.authored ? copyExtras(meta) : null;
    write = (write + 1) % capacity;
    if (size < capacity) size++;
    recorded++;
    if (firstTick < 0) firstTick = t;
    lastTick = t;
    return t;
  }

  // Lab recordings can include authored data and discrete events. Live
  // commands are already resolved by the input system and need neither.
  function copyExtras(meta) {
    const keys = Object.create(null);
    for (const key of Object.keys(meta.keys || EMPTY_OBJECT)) if (meta.keys[key]) keys[key] = true;
    const events = Array.isArray(meta.events)
      ? meta.events.map(ev => ev && typeof ev === 'object' ? { ...ev } : ev) : [];
    return { keys, events, authored: meta.authored ? { ...meta.authored } : null };
  }

  function index(i) {
    return (write + capacity - 1 - i) % capacity;
  }

  function slotAt(i) {
    const pos = index(i);
    const at = pos * width;
    return {
      tick: rows[at], sequence: rows[at + 1], lifecycleGeneration: rows[at + 2],
      data: unpackCommand(createInputCommandSnapshotRecord(), rows, at + 3),
      ...copyExtras(extras[pos] || EMPTY_OBJECT),
    };
  }

  function read(tick) {
    const t = Number.isFinite(tick) ? Math.floor(tick) : -1;
    for (let i = 0; i < size; i++) if (rows[index(i) * width] === t) return slotAt(i);
    return null;
  }

  function newest() { return size ? slotAt(0) : null; }
  function oldest() { return size ? slotAt(size - 1) : null; }

  function forEach(fn) {
    if (typeof fn !== 'function') return;
    for (let i = 0; i < size; i++) {
      const slot = slotAt(i);
      fn(slot, slot.tick);
    }
  }

  function toFrames() {
    const frames = [];
    const scratch = createInputCommandSnapshotRecord();
    for (let i = 0; i < size; i++) {
      const pos = index(i);
      const at = pos * width;
      const extra = extras[pos];
      unpackCommand(scratch, rows, at + 3);
      const input = projectInputCommandRecord(scratch, extra?.keys, extra?.authored);
      if (options.live) {
        input.aimAngle = scratch.axes.aimAngle;
        input.lineLength = scratch.massline.lineLength;
        input.orbitDirection = scratch.massline.orbitDirection;
      }
      frames.push({ tick: rows[at], input });
    }
    return frames.sort((a, b) => a.tick - b.tick);
  }

  function toEvents() {
    const events = [];
    for (let i = 0; i < size; i++) {
      const pos = index(i);
      const extra = extras[pos];
      if (extra) for (const ev of extra.events) events.push({ ...ev, tick: rows[pos * width] });
    }
    return events.sort((a, b) => (a.tick - b.tick) || ((a.sequence | 0) - (b.sequence | 0)));
  }

  function toTape() {
    return { events: toEvents(), frames: toFrames() };
  }

  function clear() {
    rows.fill(undefined);
    extras.fill(null);
    write = 0;
    size = 0;
    recorded = 0;
    overwritten = 0;
    firstTick = -1;
    lastTick = -1;
  }

  return {
    capacity,
    tickRate,
    windowSeconds: capacity / tickRate,
    record,
    read,
    newest,
    oldest,
    forEach,
    toFrames,
    toEvents,
    toTape,
    clear,
    get size() { return size; },
    get recorded() { return recorded; },
    get overwritten() { return overwritten; },
    get firstTick() { return firstTick; },
    get lastTick() { return lastTick; },
    get windowTicks() { return size > 0 ? Math.max(0, lastTick - firstTick) : 0; },
    diagnostics() {
      return {
        capacity,
        tickRate,
        windowSeconds: capacity / tickRate,
        size,
        recorded,
        overwritten,
        firstTick,
        lastTick,
        windowTicks: size > 0 ? Math.max(0, lastTick - firstTick) : 0,
      };
    },
  };
}

export function createInputCommandSnapshotQueue(capacity = 8) {
  const size = Math.max(1, Math.floor(Number.isFinite(capacity) ? capacity : 8));
  const slots = Array.from({ length: size }, () => createSlot());
  let read = 0;
  let write = 0;
  let count = 0;
  let leaseSequence = 0;
  let lastReservedSequence = 0;
  let lastReservedTargetTick = 0;
  let lastConsumedSequence = 0;
  let reserveCount = 0;
  let capturedCount = 0;
  let consumedCount = 0;
  let cancelledCount = 0;
  let overflowCount = 0;
  let orderErrorCount = 0;
  let consumerErrorCount = 0;

  function latestSlot(sequence) {
    if (count <= 0) return null;
    const slot = slots[(write - 1 + size) % size];
    return slot.data.sequence === sequence ? slot : null;
  }

  function cancelLatest(sequence) {
    const slot = latestSlot(sequence);
    if (!slot || slot.status === SLOT_CONSUMING) return false;
    write = (write - 1 + size) % size;
    count--;
    lastReservedSequence--;
    lastReservedTargetTick = slot.priorTargetTick;
    slot.status = SLOT_FREE;
    cancelledCount++;
    return true;
  }

  function reserve(sequence, targetTick, lifecycleGeneration) {
    if (count >= size) {
      overflowCount++;
      throw new Error(`InputCommandSnapshot queue overflow (${size})`);
    }
    if (!Number.isSafeInteger(sequence) || sequence !== lastReservedSequence + 1) {
      orderErrorCount++;
      throw new Error(`InputCommandSnapshot sequence is out of order (${sequence})`);
    }
    if (!Number.isSafeInteger(targetTick) || targetTick < 0) {
      orderErrorCount++;
      throw new Error(`InputCommandSnapshot target tick is invalid (${targetTick})`);
    }
    const slot = slots[write];
    slot.status = SLOT_RESERVED;
    slot.priorTargetTick = lastReservedTargetTick;
    slot.data.sequence = sequence;
    slot.data.targetTick = targetTick;
    slot.data.lifecycleGeneration = Number.isSafeInteger(lifecycleGeneration)
      && lifecycleGeneration >= 0
      ? lifecycleGeneration
      : 0;
    write = (write + 1) % size;
    count++;
    lastReservedSequence = sequence;
    lastReservedTargetTick = targetTick;
    reserveCount++;
    return sequence;
  }

  function capture(sequence, input, actualTick = null) {
    const slot = latestSlot(sequence);
    if (!slot || slot.status !== SLOT_RESERVED) {
      orderErrorCount++;
      throw new Error(`InputCommandSnapshot ${sequence} is not reserved`);
    }
    if (actualTick != null && actualTick !== slot.data.targetTick) {
      orderErrorCount++;
      throw new Error(
        `InputCommandSnapshot target mismatch (${actualTick} != ${slot.data.targetTick})`,
      );
    }
    packCommand(slot.row, 0, input);
    if (slot.view) unpackCommand(slot.view, slot.row, 0);
    slot.status = SLOT_CAPTURED;
    capturedCount++;
    return sequence;
  }

  function publish(sequence, targetTick, lifecycleGeneration, input) {
    reserve(sequence, targetTick, lifecycleGeneration);
    try {
      return capture(sequence, input, targetTick);
    } catch (error) {
      cancelLatest(sequence);
      throw error;
    }
  }

  function consume(sequence, consumer = null) {
    if (count <= 0) {
      orderErrorCount++;
      throw new Error(`InputCommandSnapshot ${sequence} is not pending`);
    }
    const slot = slots[read];
    if (slot.data.sequence !== sequence || slot.status !== SLOT_CAPTURED) {
      orderErrorCount++;
      throw new Error(
        `InputCommandSnapshot order mismatch (${sequence} != ${slot.data.sequence})`,
      );
    }

    slot.status = SLOT_CONSUMING;
    slot.activeLease = ++leaseSequence;
    let consumerError = null;
    try {
      if (typeof consumer === 'function') consumer(slot.reader, slot.activeLease);
    } catch (error) {
      consumerError = error;
      consumerErrorCount++;
    } finally {
      slot.activeLease = 0;
      slot.status = SLOT_FREE;
      read = (read + 1) % size;
      count--;
      lastConsumedSequence = sequence;
      consumedCount++;
    }
    return consumerError;
  }

  return {
    capacity: size,
    canReserve: () => count < size,
    getPendingCount: () => count,
    reserve,
    capture,
    publish,
    consume,
    cancel: cancelLatest,
    getDiagnostics() {
      return {
        capacity: size,
        pending: count,
        lastReservedSequence,
        lastReservedTargetTick,
        lastConsumedSequence,
        reserveCount,
        capturedCount,
        consumedCount,
        cancelledCount,
        overflowCount,
        orderErrorCount,
        consumerErrorCount,
      };
    },
  };
}
