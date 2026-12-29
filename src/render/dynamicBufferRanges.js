import {
  BufferAttribute, DynamicDrawUsage, FloatType, InstancedInterleavedBuffer, InterleavedBuffer,
  InterleavedBufferAttribute, RGBAFormat,
} from 'three';

const DEFAULT_UPLOAD_CALLBACK = BufferAttribute.prototype.onUploadCallback;
const DEFAULT_INTERLEAVED_UPLOAD_CALLBACK = InterleavedBuffer.prototype.onUploadCallback;
const COORDINATORS = new WeakMap();
let uploadCallbackBinding = null;

function integer(value) {
  return Number.isInteger(value) ? value : -1;
}

function clearSnapshot(binding) {
  const snapshot = binding.snapshot;
  const ranges = snapshot.attribute.updateRanges;
  // bufferSubData clears the list before acknowledgement. Initial bufferData
  // and interrupted draws can leave it intact. Never remove foreign records.
  for (let i = snapshot.rangeCount - 1; i >= 0 && ranges.length; i--) {
    const index = ranges.indexOf(snapshot.records[i]);
    if (index >= 0) ranges.splice(index, 1);
  }
  snapshot.active = false;
  snapshot.attribute = null;
  snapshot.rangeCount = 0;
  binding.owner.coordinator?.publishedBindings.delete(binding);
}

function insertInOrder(list, value) {
  // Publication follows registration order even when producers write in reverse order.
  const last = list.length - 1;
  if (last < 0 || list[last].index <= value.index) {
    list.push(value);
    return;
  }
  let index = last;
  while (index > 0 && list[index - 1].index > value.index) index--;
  list.splice(index, 0, value);
}

function removeFromWorkset(list, value, knownIndex) {
  const index = knownIndex !== undefined && list[knownIndex] === value ? knownIndex : list.indexOf(value);
  if (index < 0) return;
  if (index === list.length - 1) list.pop();
  else list.splice(index, 1);
}

function addWorkOwner(owner) {
  const owners = owner.coordinator.workOwners;
  owner.workPosition = owners.length;
  owners.push(owner);
}

function removeWorkOwner(owner) {
  const position = owner.workPosition;
  if (position < 0) return;
  const owners = owner.coordinator.workOwners;
  const last = owners.pop();
  if (last !== owner) {
    owners[position] = last;
    last.workPosition = position;
  }
  owner.workPosition = -1;
}

function compareOwnerOrder(left, right) {
  return left.index - right.index;
}

function refreshBindingWork(binding, knownIndex) {
  const owner = binding.owner;
  if (owner.invalid || owner.disposed) return;
  const pending = binding.forceFull || binding.pending.start < binding.activeComponents;
  if (pending === binding.hasWork) return;
  binding.hasWork = pending;
  const bindings = owner.workBindings;
  if (pending) {
    if (bindings.length === 0) addWorkOwner(owner);
    insertInOrder(bindings, binding);
  } else {
    removeFromWorkset(bindings, binding, knownIndex);
    if (bindings.length === 0) removeWorkOwner(owner);
  }
}

function detachOwnerUploadCallbacks(owner) {
  if (!owner || !Array.isArray(owner.bindings)) return;
  for (let index = 0; index < owner.bindings.length; index++) {
    const binding = owner.bindings[index];
    const attribute = binding.attribute;
    if (binding.snapshot.active) clearSnapshot(binding);
    if (attribute && attribute.onUploadCallback === binding.callback) {
      delete attribute.onUploadCallback;
    }
  }
}

function markOwnerInvalid(owner, message, counter = null) {
  // Retire this owner only. Never throw: onUploadCallback runs inside WebGLRenderer.render.
  // A throw there aborts the rest of the frame, so the canvas keeps the last picture while the
  // HTML HUD and pause menu keep running. A single tracked buffer trap also used to latch
  // diagnostics.invalid and refuse every later 3D frame.
  if (!owner || owner.invalid) return false;
  owner.invalid = true;
  owner.diagnostics.invalid = true;
  owner.diagnostics.lastError = message;
  detachOwnerUploadCallbacks(owner);
  const coordinator = owner.coordinator;
  if (coordinator) {
    removeWorkOwner(owner);
    owner.workBindings.length = 0;
    coordinator.diagnostics.lastError = message;
    coordinator.diagnostics.retiredOwners++;
    if (counter) coordinator.diagnostics[counter]++;
  }
  return false;
}

function isTrackableBuffer(attribute) {
  return !!attribute
    && (attribute.isBufferAttribute === true || attribute.isInterleavedBuffer === true)
    && !!attribute.array;
}

function bufferItemSize(attribute) {
  const size = attribute.isInterleavedBuffer === true ? attribute.stride : attribute.itemSize;
  return Math.max(1, Math.floor(Number(size) || 1));
}

// Group attributes only when their rows are rewritten together. Keep static UVs,
// indices and any independently changing attributes outside this stream.
export function createDynamicStream(geometry, capacity, layout, instanced = true) {
  const stride = Object.values(layout).reduce((sum, size) => sum + size, 0);
  const BufferType = instanced ? InstancedInterleavedBuffer : InterleavedBuffer;
  const stream = new BufferType(new Float32Array(capacity * stride), stride).setUsage(DynamicDrawUsage);
  let offset = 0;
  for (const [name, size] of Object.entries(layout)) {
    geometry.setAttribute(name, new InterleavedBufferAttribute(stream, size, offset));
    offset += size;
  }
  return stream;
}

// Direct draw only. Every visible row is rewritten, so this prefix supersedes
// even an unacknowledged upload. Hidden rows will be rewritten before reuse.
export function publishDynamicPrefix(stream, count) {
  if (!count) return;
  const range = stream.sfPrefix ??= { start: 0, count: 0 };
  range.count = count * (stream.stride ?? stream.itemSize);
  stream.updateRanges[0] = range;
  stream.needsUpdate = true;
}

function defaultUploadCallback(attribute) {
  return attribute.isInterleavedBuffer === true
    ? DEFAULT_INTERLEAVED_UPLOAD_CALLBACK
    : DEFAULT_UPLOAD_CALLBACK;
}

function requireDefaultUploadCallback(attribute, ownerId, name) {
  if (Object.prototype.hasOwnProperty.call(attribute, 'onUploadCallback')
      || attribute.onUploadCallback !== defaultUploadCallback(attribute)) {
    throw new Error(`${ownerId}:${name} already owns an upload callback`);
  }
  if (!Array.isArray(attribute.updateRanges) || attribute.updateRanges.length !== 0) {
    throw new Error(`${ownerId}:${name} has pre-existing public update ranges`);
  }
}

function installUploadCallback(binding) {
  const { attribute } = binding;
  binding.callback = function acknowledgeDynamicBufferUpload() {
    // A withheld version or replaced backing can no longer acknowledge its successor.
    if (binding.callback === acknowledgeDynamicBufferUpload && !binding.owner.disposed) {
      acknowledgeUpload(binding, this);
    }
  };
  attribute.onUploadCallback = binding.callback;
}

function acceptSnapshotlessDriverUpload(binding, kind) {
  const owner = binding.owner;
  binding.contextRestoreUploadPending = false;
  if (kind === 'restore') {
    binding.forceFull = false;
    binding.forceReason = null;
    resetDynamicComponentSpan(binding.pending);
    refreshBindingWork(binding);
  }
  binding.publishedGeneration = Math.max(binding.publishedGeneration, 1);
  binding.acknowledgedGeneration = binding.publishedGeneration;
  owner.diagnostics.acknowledgements++;
  owner.diagnostics.acknowledgedGeneration = Math.max(
    owner.diagnostics.acknowledgedGeneration,
    binding.acknowledgedGeneration,
  );
  owner.coordinator.diagnostics.acknowledgedUploads++;
  if (kind === 'restore') {
    owner.diagnostics.contextRestoreAcknowledgements++;
    owner.coordinator.diagnostics.contextRestoreAcknowledgements++;
    return;
  }
  owner.diagnostics.initialDriverAcknowledgements++;
  owner.coordinator.diagnostics.initialDriverAcknowledgements++;
}

function acknowledgeUpload(binding, callbackAttribute) {
  const owner = binding.owner;
  const snapshot = binding.snapshot;
  if (uploadCallbackBinding) {
    markOwnerInvalid(owner, `${owner.id}:${binding.name} upload callback re-entered`, 'callbackViolations');
    return;
  }
  uploadCallbackBinding = binding;
  try {
    if (owner.invalid) return;
    if (!snapshot.active) {
      // THREE's first bufferData (and the one post-restore bufferData) has no publication
      // snapshot. That is driver residency, not a cheat. A later callback without a snapshot
      // still retires the owner — without throwing, so the rest of the frame can draw.
      if (binding.publishedGeneration === 0 && !binding.contextRestoreUploadPending) {
        acceptSnapshotlessDriverUpload(binding, 'initial');
        return;
      }
      if (!binding.contextRestoreUploadPending) {
        if (owner.coordinator && owner.coordinator.active === true) {
          // Shadow-map then color can bufferData twice in one armed epoch after first residency.
          return;
        }
        markOwnerInvalid(owner, `${owner.id}:${binding.name} received an unsolicited upload callback`, 'callbackViolations');
        return;
      }
      if (callbackAttribute !== binding.attribute) {
        markOwnerInvalid(owner, `${owner.id}:${binding.name} restored-context callback used a stale attribute`, 'callbackViolations');
        return;
      }
      if (binding.attribute.onUploadCallback !== binding.callback) {
        markOwnerInvalid(owner, `${owner.id}:${binding.name} restored-context callback identity changed`, 'callbackViolations');
        return;
      }
      if (binding.attribute.version !== binding.knownVersion) {
        markOwnerInvalid(owner, `${owner.id}:${binding.name} restored-context upload version changed outside its owner`, 'callbackViolations');
        return;
      }
      if (binding.attribute.updateRanges.length !== 0) {
        markOwnerInvalid(owner, `${owner.id}:${binding.name} restored-context upload retained foreign update ranges`, 'callbackViolations');
        return;
      }

      // THREE discards its WebGLAttributes cache when a context is restored and
      // performs a fresh bufferData upload from the current CPU array. That
      // upload preserves BufferAttribute.version and therefore has no owned
      // publication snapshot. Accept exactly the one callback armed by the
      // restore event; the full driver upload also consumes every dirty span.
      acceptSnapshotlessDriverUpload(binding, 'restore');
      return;
    }
    if (callbackAttribute !== binding.attribute || snapshot.attribute !== binding.attribute) {
      markOwnerInvalid(owner, `${owner.id}:${binding.name} upload callback used a stale attribute`, 'callbackViolations');
      return;
    }
    if (binding.attribute.onUploadCallback !== binding.callback) {
      markOwnerInvalid(owner, `${owner.id}:${binding.name} upload callback identity changed`, 'callbackViolations');
      return;
    }
    if (binding.attribute.version !== snapshot.version) {
      markOwnerInvalid(owner, `${owner.id}:${binding.name} upload version changed before acknowledgement`, 'callbackViolations');
      return;
    }

    clearSnapshot(binding);
    if (binding.attribute.updateRanges.length !== 0) {
      markOwnerInvalid(owner, `${owner.id}:${binding.name} retained foreign update ranges`, 'callbackViolations');
      return;
    }

    binding.contextRestoreUploadPending = false;
    binding.acknowledgedGeneration = snapshot.generation;
    owner.diagnostics.acknowledgedGeneration = Math.max(
      owner.diagnostics.acknowledgedGeneration,
      snapshot.generation,
    );
    owner.diagnostics.acknowledgements++;
    owner.coordinator.diagnostics.acknowledgedUploads++;
  } finally {
    uploadCallbackBinding = null;
  }
}

function supersedeBinding(binding, reason) {
  const snapshot = binding.snapshot;
  const retryPartial = reason === 'interrupted-render' && snapshot.active && !snapshot.full;
  if (snapshot.active) {
    if (retryPartial) {
      // Three never accepted this version. Return its exact coverage to the
      // producer queue alongside newer writes, without counting edits twice.
      for (let i = 0; i < snapshot.rangeCount; i++) {
        const { start, count } = snapshot.records[i];
        binding.pending.add(start, start + count);
      }
    }
    clearSnapshot(binding);
    if (binding.attribute.onUploadCallback === binding.callback) installUploadCallback(binding);
    binding.supersededGeneration = snapshot.generation;
    binding.owner.diagnostics.supersededGenerations++;
    binding.owner.coordinator.diagnostics.supersededUploads++;
  }
  if (!retryPartial) {
    binding.forceFull = true;
    binding.forceReason = reason;
  }
  refreshBindingWork(binding);
}

function forceOwnerFull(owner, reason) {
  for (let index = 0; index < owner.bindings.length; index++) {
    supersedeBinding(owner.bindings[index], reason);
  }
}

function validateBindingForPublication(binding) {
  const owner = binding.owner;
  const attribute = binding.attribute;
  if (attribute.onUploadCallback !== binding.callback) {
    return markOwnerInvalid(owner, `${owner.id}:${binding.name} upload callback identity changed`, 'callbackViolations');
  }
  if (attribute.version !== binding.knownVersion) {
    return markOwnerInvalid(owner, `${owner.id}:${binding.name} attribute version changed outside its owner`, 'callbackViolations');
  }
  if (binding.snapshot.active) {
    return markOwnerInvalid(owner, `${owner.id}:${binding.name} still has an unacknowledged publication`, 'callbackViolations');
  }
  if (attribute.updateRanges.length !== 0) {
    return markOwnerInvalid(owner, `${owner.id}:${binding.name} public update ranges changed outside its owner`, 'callbackViolations');
  }
  return true;
}

// Move the visible prefix into stable native records before exposing any of
// them to Three. A mark made during publication belongs to the next version.
function captureRanges(binding, forceFull) {
  const { pending, snapshot } = binding;
  if (forceFull) {
    const record = snapshot.records[0];
    record.start = 0;
    record.count = binding.attribute.array.length;
    snapshot.rangeCount = 1;
    pending.ranges.length = 0;
    return record.count;
  }
  const limit = binding.activeComponents;
  let count = 0, retained = 0;
  for (let i = 0; i < pending.ranges.length; i++) {
    const { start, count: length } = pending.ranges[i];
    const end = start + length;
    if (start < limit) {
      const index = snapshot.rangeCount++;
      let record = snapshot.records[index];
      if (!record) {
        record = snapshot.records[index] = { start: 0, count: 0 };
        binding.owner.coordinator.diagnostics.updateRangeAllocations++;
      }
      record.start = start;
      record.count = Math.min(limit, end) - start;
      count += record.count;
    }
    if (end > limit) {
      const from = Math.max(start, limit);
      pending.write(retained++, from, end - from);
    }
  }
  pending.ranges.length = retained;
  return count;
}

function publishBinding(binding, index, epoch, forceFull, probeForced = false) {
  if (validateBindingForPublication(binding) !== true || binding.owner.invalid) return false;
  const { attribute, snapshot, pending } = binding;
  if (!attribute.array.length) return false;
  const reusable = binding.publishedGeneration ? snapshot.records.length : 0;
  const count = captureRanges(binding, forceFull);
  if (count <= 0) return false;
  const rangeCount = snapshot.rangeCount;
  const logicalComponents = Math.min(count, pending.logicalComponents);
  pending.logicalComponents = pending.ranges.length ? pending.logicalComponents - logicalComponents : 0;
  const generation = binding.publishedGeneration + 1;
  snapshot.active = true;
  snapshot.attribute = attribute;
  snapshot.full = forceFull;
  snapshot.generation = generation;
  snapshot.epoch = epoch;
  snapshot.version = attribute.version + 1;
  binding.owner.coordinator.publishedBindings.add(binding);

  for (let i = 0; i < rangeCount; i++) attribute.updateRanges.push(snapshot.records[i]);
  attribute.needsUpdate = true;
  if (attribute.version !== snapshot.version) {
    return markOwnerInvalid(binding.owner, `${binding.owner.id}:${binding.name} did not advance one upload version`, 'callbackViolations');
  }

  binding.knownVersion = attribute.version;
  binding.publishedGeneration = generation;
  binding.contextRestoreUploadPending = false;
  binding.forceFull = false;
  binding.forceReason = null;

  const bytesPerComponent = attribute.array.BYTES_PER_ELEMENT;
  const diagnostics = binding.owner.diagnostics;
  diagnostics.logicalBytesChanged += logicalComponents * bytesPerComponent;
  diagnostics.requestedUploadBytes += count * bytesPerComponent;
  diagnostics.uploadRangeCount += rangeCount;
  diagnostics.publishedGeneration = Math.max(diagnostics.publishedGeneration, generation);
  if (forceFull) diagnostics.forceFullUploads++;
  else diagnostics.partialUploads++;
  if (probeForced) diagnostics.probeFullUploads++;
  const coordinatorDiagnostics = binding.owner.coordinator.diagnostics;
  coordinatorDiagnostics.updateRangePublications += rangeCount;
  coordinatorDiagnostics.updateRangeRecordReuses += Math.min(rangeCount, reusable);
  // A user-supplied attribute hook can enqueue work during publication and move this slot.
  refreshBindingWork(binding, index);
  return true;
}

function ownerEligibility(owner, scene, camera) {
  const mesh = owner.mesh;
  if (mesh.frustumCulled !== false) {
    markOwnerInvalid(owner, `${owner.id} became frustum-cullable`, 'eligibilityViolations');
    return 0;
  }
  if (Array.isArray(mesh.material)) {
    markOwnerInvalid(owner, `${owner.id} acquired a material array`, 'eligibilityViolations');
    return 0;
  }

  let node = mesh;
  while (node) {
    if (node.visible === false) return 0;
    if (node.isLOD && node.autoUpdate === true) {
      markOwnerInvalid(owner, `${owner.id} moved below an auto-updating LOD`, 'eligibilityViolations');
      return 0;
    }
    if (node === scene) break;
    node = node.parent;
  }
  if (node !== scene) return 0;
  if (!mesh.layers || !camera || !camera.layers || !mesh.layers.test(camera.layers)) return 0;
  return mesh.material && mesh.material.visible !== false && mesh.count > 0 ? 2 : 1;
}

function requiresFullPublication(binding) {
  return binding.forceFull && binding.forceReason !== 'interrupted-render';
}

function publishOwner(owner, scene, camera, epoch) {
  if (owner.invalid || owner.publishedEpoch === epoch) return;
  try {
    const bindings = owner.workBindings;
    if (bindings.length === 0) return;
    const eligibility = ownerEligibility(owner, scene, camera);
    if (eligibility === 0) {
      owner.diagnostics.processingEligibilitySkips++;
      owner.coordinator.diagnostics.processingEligibilitySkips++;
      return;
    }
    if (eligibility < 2) {
      if (!bindings.some(requiresFullPublication)) {
        owner.diagnostics.drawEligibilitySkips++;
        owner.coordinator.diagnostics.drawEligibilitySkips++;
        return;
      }
    }

    let published = false;
    const probeForceFull = owner.coordinator.diagnostics.probeForceFullUploads === true;
    let index = 0;
    while (index < bindings.length) {
      if (owner.invalid) return;
      const binding = bindings[index];
      if (binding.forceFull && (eligibility >= 2 || binding.forceReason !== 'interrupted-render')) {
        published = publishBinding(binding, index, epoch, true) || published;
      } else if (eligibility >= 2 && binding.pending.start < binding.activeComponents) {
        published = publishBinding(binding, index, epoch, probeForceFull, probeForceFull) || published;
      }
      // A completed publication may remove this binding from the workset.
      if (bindings[index] === binding) index++;
    }
    if (published) {
      owner.publishedEpoch = epoch;
      owner.coordinator.diagnostics.publishedOwners++;
    }
  } catch (error) {
    if (!owner.invalid) {
      try {
        markOwnerInvalid(
          owner,
          error && error.message ? error.message : String(error),
          'callbackViolations',
        );
      } catch (_) { /* owner retired; remaining owners must still publish */ }
    }
  }
}

function publishSceneOwners(coordinator, camera) {
  const { scene, owners, workOwners, passOwners } = coordinator;
  // Snapshot membership before any upload hook can change it. Dormant effects
  // awaiting first upload often keep most of the scene pending. Filter the
  // registration list in order then, instead of sorting the same work each pass.
  if (workOwners.length * 4 >= owners.length) {
    for (let index = 0; index < owners.length; index++) {
      const owner = owners[index];
      if (owner.workPosition >= 0) passOwners.push(owner);
    }
  } else {
    // Sparse writes only visit pending owners, even in a large scene.
    let ordered = true;
    let previous = -1;
    for (let index = 0; index < workOwners.length; index++) {
      const owner = workOwners[index];
      passOwners[index] = owner;
      if (owner.index < previous) ordered = false;
      previous = owner.index;
    }
    if (!ordered) passOwners.sort(compareOwnerOrder);
  }
  try {
    for (let index = 0; index < passOwners.length; index++) {
      publishOwner(passOwners[index], scene, camera, coordinator.epoch);
    }
  } finally {
    passOwners.length = 0;
  }
}

function supersedeIncompleteEpoch(coordinator, epoch, reason) {
  for (const binding of coordinator.publishedBindings) {
    if (binding.snapshot.epoch === epoch) {
      supersedeBinding(binding, reason);
    }
  }
}

const MAX_UPLOAD_SPANS = 8;
const MERGE_GAP = 64; // components: bridge small gaps instead of issuing another GL command

// Sorted, disjoint component intervals. Direct publishers use Three's list;
// registered producers keep the same intervals private until the scene hook.
class UploadRanges {
  constructor(ranges = []) {
    this.ranges = ranges;
    this.pool = [];
  }

  get start() {
    return this.ranges.length ? this.ranges[0].start : this.capacity;
  }

  get end() {
    const last = this.ranges[this.ranges.length - 1];
    return last ? last.start + last.count : 0;
  }

  // Records stay at their pool index even when intervals move or Three clears the list.
  write(index, start, count) {
    const record = this.pool[index] ??= { start: 0, count: 0 };
    record.start = start;
    record.count = count;
    this.ranges[index] = record;
  }

  add(start, end, width = Infinity, gap = MERGE_GAP) {
    const ranges = this.ranges;
    let left = start - gap, right = end + gap;
    if (width !== Infinity) {
      // Texture uploads must stay within a single RGBA row, even at a seam.
      const row = Math.floor(start / width) * width;
      start -= start % 4;
      end = Math.ceil(end / 4) * 4;
      left = Math.max(row + 1, left);
      right = Math.min(row + width - 1, right);
    }
    let first = 0;
    while (first < ranges.length && ranges[first].start + ranges[first].count < left) first++;
    let after = first;
    while (after < ranges.length && ranges[after].start <= right) after++;

    if (first !== after) {
      start = Math.min(start, ranges[first].start);
      end = Math.max(end, ranges[after - 1].start + ranges[after - 1].count);
      if (after > first + 1) {
        for (let i = after; i < ranges.length; i++) {
          this.write(first + 1 + i - after, ranges[i].start, ranges[i].count);
        }
        ranges.length -= after - first - 1;
      }
    } else {
      // Unpacked texture ranges must stay on a single scanline.
      if (width !== Infinity && ranges.length === MAX_UPLOAD_SPANS) {
        ranges.length = 0;
        return false;
      }
      for (let i = ranges.length; i > first; i--) {
        this.write(i, ranges[i - 1].start, ranges[i - 1].count);
      }
    }
    this.write(first, start, end - start);
    if (ranges.length > MAX_UPLOAD_SPANS) this.compact();
    return true;
  }

  compact() {
    const { ranges, start, end } = this;
    // Only split when skipping one gap saves at least 75% of the bytes
    // on overflow. Dense motion keeps one bounded upload.
    for (let i = 1; i < ranges.length; i++) {
      const left = ranges[i - 1].start + ranges[i - 1].count;
      const right = ranges[i].start;
      if ((right - left) * 4 < (end - start) * 3) continue;
      this.write(0, start, left - start);
      this.write(1, right, end - right);
      ranges.length = 2;
      return;
    }
    this.write(0, start, end - start);
    ranges.length = 1;
  }
}

// Vendored Three sends adjacent full float RGBA scanlines as one rectangle.
// Budget the changed intervals before splitting them into Three's legal rows.
// Otherwise nine consecutive edits to a ship's finish upload the entire fleet.
function publishTextureRows(texture, pending, output) {
  const width = texture.image.width * 4;
  const ranges = pending.ranges;
  let size = 0;
  for (let i = 0; i < ranges.length; i++) size += ranges[i].count;
  // Dense changes are cheaper as a single write, including the partial edges.
  if (size > MAX_UPLOAD_SPANS * width && size * 4 >= texture.image.data.length * 3) {
    output.ranges.length = 0;
    return true;
  }
  let count = 0;
  for (let i = 0; i < ranges.length; i++) {
    const span = ranges[i];
    const end = span.start + span.count;
    let start = span.start;
    while (start < end) {
      const next = Math.min(end, start + width - start % width);
      output.write(count++, start, next - start);
      start = next;
    }
  }
  output.ranges.length = count;
  return false;
}

// A direct producer that already compares against the packed GPU rows can
// queue the writes as it goes. No second copy or rescan of the carrier.
// Ranges survive skipped draws. Each flush still advances the version because
// small batches can also be read through inline uniforms before a texture draw.
export function createRowPublisher(buffer, stride = bufferItemSize(buffer), initialize) {
  const texture = buffer.isDataTexture === true;
  const packed = texture && stride >= 4 && stride % 4 === 0 && !buffer.flipY
    && buffer.type === FloatType && buffer.format === RGBAFormat;
  const output = packed ? new UploadRanges(buffer.updateRanges) : null;
  const pending = new UploadRanges(packed ? [] : buffer.updateRanges);
  const ranges = pending.ranges;
  const previous = texture ? buffer.onUpdate : buffer.onUploadCallback;
  let full = texture, dirty = false;

  function uploaded(source) {
    ranges.length = 0;
    if (output) output.ranges.length = 0;
    full = false;
    initialize?.();
    if (texture) previous?.call(buffer, source);
    else previous?.call(buffer);
  }
  if (texture) buffer.onUpdate = uploaded;
  else buffer.onUpload(uploaded);

  function mark(first, count = 1) {
    if (count <= 0) return;
    dirty = true;
    if (full) return;
    let start = first * stride;
    let end = start + count * stride;
    const width = texture && !packed ? buffer.image.width * 4 : Infinity;
    if (texture && !packed) {
      start -= start % 4;
      end = Math.ceil(end / 4) * 4;
    }
    const last = ranges[ranges.length - 1];
    // Adjacent packed records share one span even across a scanline.
    if (last && last.start + last.count === start &&
        (width === Infinity || end <= (Math.floor(last.start / width) + 1) * width)) {
      last.count += end - start;
      return;
    }
    while (start < end) {
      const next = width === Infinity ? end : Math.min(end, (Math.floor(start / width) + 1) * width);
      if (!pending.add(start, next, width, packed ? 0 : MERGE_GAP)) { full = true; break; }
      start = next;
    }
  }

  function flush() {
    if (!dirty) return;
    if (packed && !full) full = publishTextureRows(buffer, pending, output);
    buffer.needsUpdate = true;
    dirty = false;
  }

  function replace() {
    ranges.length = 0;
    if (output) output.ranges.length = 0;
    full = texture;
  }
  return { mark, flush, replace };
}

// Legacy producers that only know a candidate interval compare the submitted
// attributes once. An offscreen write stays queued in the same range list.
export function createBufferPublisher(buffer, textureItemSize = 4) {
  const texture = buffer.isDataTexture === true;
  const itemSize = texture ? textureItemSize : bufferItemSize(buffer);
  let data = texture ? buffer.image.data : buffer.array;
  let width = texture && buffer.image.width;
  let shadow;
  const rows = createRowPublisher(buffer, 1, () => { shadow ??= data.slice(); });
  return function publish(first, count) {
    if (count <= 0) return 0;
    const next = texture ? buffer.image.data : buffer.array;
    if (next !== data || (texture && buffer.image.width !== width)) {
      data = next;
      width = texture && buffer.image.width;
      rows.replace();
      shadow = null;
    }
    let start = first * itemSize;
    const end = Math.min(data.length, start + count * itemSize);
    if (!shadow) {
      shadow = data.slice();
      rows.mark(start, end - start);
    } else {
      while (start < end && data[start] === shadow[start]) ++start;
      if (start >= end) return 0;
      let last = start;
      for (let i = start; i < end; ++i) {
        if (data[i] === shadow[i]) continue;
        if (i - last > MERGE_GAP + 1) {
          rows.mark(start, last + 1 - start);
          start = i;
        }
        shadow[i] = data[i];
        last = i;
      }
      rows.mark(start, last + 1 - start);
    }
    rows.flush();
    let components = 0;
    const ranges = buffer.updateRanges;
    if (texture && !ranges.length) return data.byteLength;
    for (let i = 0; i < ranges.length; ++i) components += ranges[i].count;
    return components * data.BYTES_PER_ELEMENT;
  };
}

export function createDynamicComponentSpan(componentCapacity) {
  const capacity = Math.max(0, Math.floor(Number(componentCapacity) || 0));
  const span = new UploadRanges();
  span.capacity = capacity;
  span.logicalComponents = 0;
  return span;
}

export function resetDynamicComponentSpan(span) {
  // Popped, not truncated to 0: truncating drops the array's storage, to be allocated again next frame.
  while (span.ranges.length) span.ranges.pop();
  span.logicalComponents = 0;
  return span;
}

export function markDynamicComponentRange(span, start, count) {
  if (integer(start) < 0 || integer(count) < 0 || start + count > span.capacity) {
    throw new RangeError(`dirty component range ${start}+${count} exceeds capacity ${span.capacity}`);
  }
  if (count === 0) return span;
  span.add(start, start + count);
  span.logicalComponents = Math.min(span.capacity, span.logicalComponents + count);
  return span;
}

export function createDynamicBufferCoordinator(scene) {
  if (!scene || scene.isScene !== true) throw new TypeError('dynamic buffer coordinator requires a Scene');
  const existing = COORDINATORS.get(scene);
  if (existing) return existing;

  const diagnostics = {
    epochs: 0,
    sceneInvocations: 0,
    registeredOwners: 0,
    publishedOwners: 0,
    updateRangeAllocations: 0,
    updateRangePublications: 0,
    updateRangeRecordReuses: 0,
    acknowledgedUploads: 0,
    supersededUploads: 0,
    processingEligibilitySkips: 0,
    drawEligibilitySkips: 0,
    hookViolations: 0,
    callbackViolations: 0,
    writeViolations: 0,
    eligibilityViolations: 0,
    retiredOwners: 0,
    initialDriverAcknowledgements: 0,
    contextLosses: 0,
    contextRestores: 0,
    contextRestoreAcknowledgements: 0,
    probeForceFullUploads: false,
    invalid: false,
    lastError: null,
    owners: [],
  };
  // CPU-side views of every coordinator-tracked attribute, keyed for identity joins with the
  // partial-upload census. Values are live TypedArray references — non-enumerable so any
  // diagnostics serialization sees them as absent rather than embedding megabytes of floats.
  const trackedViewCounts = new Map();
  Object.defineProperty(diagnostics, 'trackedViews', {
    enumerable: false,
    get: () => new Set(trackedViewCounts.keys()),
  });
  const coordinator = {
    scene,
    owners: [],
    workOwners: [],
    passOwners: [],
    publishedBindings: new Set(),
    nextOwnerIndex: 0,
    attributeOwners: new WeakMap(),
    trackedViewCounts,
    diagnostics,
    epoch: 0,
    active: false,
    inSceneHook: false,
    disposed: false,
    priorHook: null,
    priorHookHadOwnProperty: false,
  };

  const wrapper = function dynamicBufferSceneBeforeRender(renderer, renderedScene, camera, renderTarget) {
    if (!coordinator.active || renderedScene !== scene) {
      diagnostics.hookViolations++;
      diagnostics.lastError = 'dynamic buffer scene hook invoked outside its renderer epoch';
      return;
    }
    if (coordinator.inSceneHook) {
      diagnostics.hookViolations++;
      diagnostics.lastError = 'dynamic buffer scene hook re-entered';
      return;
    }
    coordinator.inSceneHook = true;
    diagnostics.sceneInvocations++;
    try {
      if (typeof coordinator.priorHook === 'function') {
        coordinator.priorHook.call(this, renderer, renderedScene, camera, renderTarget);
      }
      if (scene.onBeforeRender !== wrapper) {
        diagnostics.hookViolations++;
        diagnostics.lastError = 'scene onBeforeRender ownership changed during publication';
      }
      publishSceneOwners(coordinator, camera);
    } finally {
      coordinator.inSceneHook = false;
    }
  };
  wrapper.spacefaceDynamicBufferHook = true;
  coordinator.wrapper = wrapper;

  coordinator.setProbeForceFullUploads = (on) => {
    if (coordinator.disposed) throw new Error('dynamic buffer coordinator is disposed');
    if (coordinator.active) {
      throw new Error('dynamic buffer probe mode cannot change while a renderer epoch is active');
    }
    diagnostics.probeForceFullUploads = !!on;
    return diagnostics.probeForceFullUploads;
  };
  Object.defineProperty(diagnostics, 'setProbeForceFullUploads', {
    value: coordinator.setProbeForceFullUploads,
    configurable: false,
    enumerable: false,
    writable: false,
  });

  coordinator.arm = () => {
    if (coordinator.disposed) throw new Error('dynamic buffer coordinator is disposed');
    if (coordinator.active) {
      diagnostics.hookViolations++;
      diagnostics.lastError = 'dynamic buffer renderer epoch re-entered';
      throw new Error(diagnostics.lastError);
    }
    coordinator.active = true;
    coordinator.epoch++;
    diagnostics.epochs++;
    coordinator.priorHookHadOwnProperty = Object.prototype.hasOwnProperty.call(scene, 'onBeforeRender');
    coordinator.priorHook = scene.onBeforeRender;
    scene.onBeforeRender = wrapper;
    return coordinator.epoch;
  };

  coordinator.disarm = (epoch) => {
    if (!coordinator.active) return;
    if (epoch !== coordinator.epoch) {
      diagnostics.hookViolations++;
      diagnostics.lastError = 'dynamic buffer renderer epoch disarmed out of order';
    }
    try {
      supersedeIncompleteEpoch(coordinator, coordinator.epoch, 'interrupted-render');
      if (scene.onBeforeRender === wrapper) {
        if (coordinator.priorHookHadOwnProperty) scene.onBeforeRender = coordinator.priorHook;
        else delete scene.onBeforeRender;
      } else {
        diagnostics.hookViolations++;
        diagnostics.lastError = 'scene onBeforeRender ownership was lost before disarm';
      }
    } finally {
      coordinator.active = false;
      coordinator.priorHook = null;
      coordinator.priorHookHadOwnProperty = false;
    }
  };

  coordinator.handleContextLost = () => {
    if (coordinator.disposed) return;
    diagnostics.contextLosses++;
    for (let index = 0; index < coordinator.owners.length; index++) {
      const owner = coordinator.owners[index];
      forceOwnerFull(owner, 'context-loss');
      for (let bindingIndex = 0; bindingIndex < owner.bindings.length; bindingIndex++) {
        owner.bindings[bindingIndex].contextRestoreUploadPending = false;
      }
    }
  };

  coordinator.handleContextRestored = () => {
    if (coordinator.disposed) return;
    diagnostics.contextRestores++;
    for (let index = 0; index < coordinator.owners.length; index++) {
      const owner = coordinator.owners[index];
      forceOwnerFull(owner, 'context-restore');
      for (let bindingIndex = 0; bindingIndex < owner.bindings.length; bindingIndex++) {
        owner.bindings[bindingIndex].contextRestoreUploadPending = true;
      }
    }
  };

  coordinator.getDiagnostics = () => diagnostics;
  coordinator.dispose = () => disposeDynamicBufferCoordinator(coordinator);
  COORDINATORS.set(scene, coordinator);
  return coordinator;
}

export function registerDynamicBufferOwner(scene, spec) {
  const coordinator = scene && COORDINATORS.get(scene);
  if (!coordinator || coordinator.disposed) return null;
  const id = String(spec && spec.id || 'dynamic-buffer-owner');
  const mesh = spec && spec.mesh;
  const attributes = spec && spec.attributes;
  if (!mesh || !Array.isArray(attributes) || attributes.length === 0) {
    throw new TypeError(`${id} requires a mesh and tracked attributes`);
  }
  if (mesh.frustumCulled !== false) throw new Error(`${id} must disable frustum culling`);
  if (Array.isArray(mesh.material)) throw new Error(`${id} cannot track a material array`);

  const owner = {
    id,
    mesh,
    coordinator,
    index: coordinator.nextOwnerIndex++,
    workPosition: -1,
    bindings: [],
    workBindings: [],
    capacity: Infinity,
    logicalGeneration: 0,
    publishedEpoch: 0,
    touched: false,
    invalid: false,
    disposed: false,
    diagnostics: {
      id,
      activeCount: mesh.count || 0,
      capacity: 0,
      logicalBytesChanged: 0,
      requestedUploadBytes: 0,
      uploadRangeCount: 0,
      forceFullUploads: 0,
      partialUploads: 0,
      probeFullUploads: 0,
      acknowledgements: 0,
      initialDriverAcknowledgements: 0,
      contextRestoreAcknowledgements: 0,
      pendingGeneration: 0,
      publishedGeneration: 0,
      acknowledgedGeneration: 0,
      supersededGenerations: 0,
      processingEligibilitySkips: 0,
      drawEligibilitySkips: 0,
      invalid: false,
      disposed: false,
      lastError: null,
    },
  };
  owner.release = () => releaseDynamicBufferOwner(owner);

  const plannedBindings = [];
  const plannedAttributes = new Set();
  for (let index = 0; index < attributes.length; index++) {
    const source = attributes[index];
    const attribute = source && source.attribute;
    const name = String(source && source.name || `attribute-${index}`);
    if (!isTrackableBuffer(attribute)) {
      throw new TypeError(`${id}:${name} is not a BufferAttribute or InterleavedBuffer`);
    }
    requireDefaultUploadCallback(attribute, id, name);
    if (plannedAttributes.has(attribute)) {
      throw new Error(`${id}:${name} repeats an attribute in the same owner`);
    }
    const priorOwner = coordinator.attributeOwners.get(attribute);
    if (priorOwner) throw new Error(`${id}:${name} shares an attribute with ${priorOwner.id}`);
    const itemSize = bufferItemSize(attribute);
    const itemCapacity = Math.floor(attribute.array.length / itemSize);
    const binding = {
      owner,
      index,
      name,
      attribute,
      itemSize,
      itemCapacity,
      activeComponents: itemCapacity * itemSize,
      pending: createDynamicComponentSpan(attribute.array.length),
      touchedSinceCommit: false,
      hasWork: false,
      forceFull: true,
      forceReason: 'initial',
      knownVersion: attribute.version,
      publishedGeneration: 0,
      acknowledgedGeneration: 0,
      supersededGeneration: 0,
      contextRestoreUploadPending: false,
      callback: null,
      snapshot: {
        active: false,
        attribute: null,
        records: [{ start: 0, count: 0 }],
        rangeCount: 0,
        full: false,
        version: 0,
        generation: 0,
        epoch: 0,
      },
    };
    plannedAttributes.add(attribute);
    plannedBindings.push(binding);
    owner.capacity = Math.min(owner.capacity, itemCapacity);
  }

  for (let index = 0; index < plannedBindings.length; index++) {
    const binding = plannedBindings[index];
    installUploadCallback(binding);
    owner.bindings.push(binding);
    refreshBindingWork(binding);
    const { attribute } = binding;
    trackAttribute(coordinator, attribute, owner);
  }

  coordinator.diagnostics.updateRangeAllocations += owner.bindings.length;
  owner.diagnostics.capacity = Number.isFinite(owner.capacity) ? owner.capacity : 0;
  coordinator.owners.push(owner);
  diagnosticsAddOwner(coordinator, owner);
  return owner;
}

function trackAttribute(coordinator, attribute, owner) {
  coordinator.attributeOwners.set(attribute, owner);
  const views = coordinator.trackedViewCounts;
  views.set(attribute.array, (views.get(attribute.array) || 0) + 1);
}

function untrackAttribute(coordinator, binding) {
  const { attribute, callback } = binding;
  coordinator.attributeOwners.delete(attribute);
  if (attribute.onUploadCallback === callback) delete attribute.onUploadCallback;
  const views = coordinator.trackedViewCounts;
  const remaining = views.get(attribute.array) - 1;
  if (remaining > 0) views.set(attribute.array, remaining);
  else views.delete(attribute.array);
}

function diagnosticsAddOwner(coordinator, owner) {
  coordinator.diagnostics.registeredOwners = coordinator.owners.length;
  coordinator.diagnostics.owners.push(owner.diagnostics);
}

export function unregisterDynamicBufferOwner(owner) {
  if (!owner || owner.disposed) return false;
  if (!owner.coordinator) {
    detachOwnerUploadCallbacks(owner);
    if (Array.isArray(owner.bindings)) owner.bindings.length = 0;
    else owner.bindings = [];
    owner.mesh = null;
    owner.capacity = 0;
    owner.disposed = true;
    if (owner.diagnostics) {
      owner.diagnostics.activeCount = 0;
      owner.diagnostics.disposed = true;
    }
    return true;
  }
  assertDynamicBufferOwnerLifecycleSafe(owner);
  const coordinator = owner.coordinator;
  const ownerIndex = coordinator.owners.indexOf(owner);
  if (ownerIndex >= 0) coordinator.owners.splice(ownerIndex, 1);
  const diagnosticIndex = coordinator.diagnostics.owners.indexOf(owner.diagnostics);
  if (diagnosticIndex >= 0) coordinator.diagnostics.owners.splice(diagnosticIndex, 1);
  for (let index = 0; index < owner.bindings.length; index++) {
    const binding = owner.bindings[index];
    if (binding.snapshot.active) supersedeBinding(binding, 'unregister');
    untrackAttribute(coordinator, binding);
  }
  removeWorkOwner(owner);
  owner.workBindings.length = 0;
  owner.coordinator = null;
  coordinator.diagnostics.registeredOwners = coordinator.owners.length;
  owner.bindings.length = 0;
  owner.mesh = null;
  owner.capacity = 0;
  owner.touched = false;
  owner.disposed = true;
  owner.diagnostics.activeCount = 0;
  owner.diagnostics.disposed = true;
  return true;
}

/**
 * Release an owner and all callback/range references held by the coordinator.
 * The owner does not own the BufferAttribute itself; callers that created an attribute
 * must dispose that attribute separately (for example, an InstancedMesh instanceMatrix).
 */
export function releaseDynamicBufferOwner(owner) {
  return unregisterDynamicBufferOwner(owner);
}

/**
 * Dispose a coordinator and release every owner it registered. Idempotent so teardown paths
 * may race with a second cleanup attempt without retaining the scene hook or callback state.
 */
export function disposeDynamicBufferCoordinator(coordinator) {
  if (!coordinator || coordinator.disposed) return false;
  const scene = coordinator.scene;
  if (coordinator.active) coordinator.disarm(coordinator.epoch);
  if (scene && coordinator.wrapper && scene.onBeforeRender === coordinator.wrapper) {
    if (coordinator.priorHookHadOwnProperty) scene.onBeforeRender = coordinator.priorHook;
    else delete scene.onBeforeRender;
  }
  for (const owner of [...coordinator.owners]) releaseDynamicBufferOwner(owner);
  if (scene) COORDINATORS.delete(scene);
  coordinator.owners.length = 0;
  coordinator.diagnostics.owners.length = 0;
  coordinator.diagnostics.registeredOwners = 0;
  coordinator.disposed = true;
  coordinator.active = false;
  coordinator.inSceneHook = false;
  coordinator.priorHook = null;
  coordinator.priorHookHadOwnProperty = false;
  coordinator.attributeOwners = new WeakMap();
  coordinator.scene = null;
  coordinator.wrapper = null;
  return true;
}

function assertDynamicBufferOwnerLifecycleSafe(owner) {
  if (!owner || owner.invalid) return;
  const coordinator = owner.coordinator;
  if (!coordinator) return;
  if (uploadCallbackBinding) {
    coordinator.diagnostics.writeViolations++;
    throw new Error(`${owner.id} cannot write during an upload callback`);
  }
  if (coordinator.active && owner.publishedEpoch === coordinator.epoch) {
    coordinator.diagnostics.writeViolations++;
    throw new Error(`${owner.id} cannot write after publication in renderer epoch ${coordinator.epoch}`);
  }
}

export function assertDynamicBufferOwnerWritable(owner) {
  if (!owner || owner.invalid || owner.disposed) return;
  assertDynamicBufferOwnerLifecycleSafe(owner);
}

export function markDynamicBufferItems(owner, bindingIndex, itemStart, itemCount = 1) {
  if (!owner || owner.invalid || owner.disposed) return;
  const binding = owner.bindings[bindingIndex];
  if (!binding) throw new RangeError(`${owner.id} has no tracked attribute ${bindingIndex}`);
  if (integer(itemStart) < 0 || integer(itemCount) < 0 || itemStart + itemCount > binding.itemCapacity) {
    throw new RangeError(`${owner.id}:${binding.name} item range ${itemStart}+${itemCount} exceeds ${binding.itemCapacity}`);
  }
  markDynamicComponentRange(
    binding.pending,
    itemStart * binding.itemSize,
    itemCount * binding.itemSize,
  );
  binding.touchedSinceCommit = itemCount > 0 || binding.touchedSinceCommit;
  owner.touched = binding.touchedSinceCommit || owner.touched;
  if (itemCount > 0 && !binding.hasWork) refreshBindingWork(binding);
}

export function commitDynamicBufferOwner(owner, activeCount) {
  if (!owner || owner.disposed) return false;
  if (owner.invalid) {
    if (integer(activeCount) >= 0 && owner.mesh) owner.mesh.count = activeCount;
    for (let index = 0; index < owner.bindings.length; index++) {
      const attribute = owner.bindings[index].attribute;
      if (attribute) attribute.needsUpdate = true;
    }
    return false;
  }
  assertDynamicBufferOwnerWritable(owner);
  if (integer(activeCount) < 0 || activeCount > owner.capacity) {
    throw new RangeError(`${owner.id} active count ${activeCount} exceeds capacity ${owner.capacity}`);
  }
  owner.mesh.count = activeCount;
  owner.diagnostics.activeCount = activeCount;
  if (owner.touched) owner.logicalGeneration++;

  for (let index = 0; index < owner.bindings.length; index++) {
    const binding = owner.bindings[index];
    // Keep undrawn tail edits private. Regrowth can reveal them even when
    // the producer sees identical CPU values and makes no further writes.
    binding.activeComponents = activeCount * binding.itemSize;
    refreshBindingWork(binding);
    if (binding.touchedSinceCommit) {
      binding.touchedSinceCommit = false;
      owner.diagnostics.pendingGeneration = owner.logicalGeneration;
    }
  }
  owner.touched = false;
  return true;
}

export function replaceDynamicBufferAttribute(owner, bindingIndex, attribute, reason = 'replacement') {
  if (!owner || owner.invalid || owner.disposed) return;
  assertDynamicBufferOwnerWritable(owner);
  const binding = owner && owner.bindings[bindingIndex];
  if (!binding) throw new RangeError(`${owner && owner.id || 'owner'} has no tracked attribute ${bindingIndex}`);
  if (!isTrackableBuffer(attribute)) {
    throw new TypeError(`${owner.id}:${binding.name} is not a BufferAttribute or InterleavedBuffer`);
  }
  requireDefaultUploadCallback(attribute, owner.id, binding.name);
  const coordinator = owner.coordinator;
  const priorOwner = coordinator.attributeOwners.get(attribute);
  if (priorOwner && priorOwner !== owner) {
    throw new Error(`${owner.id}:${binding.name} shares a replacement attribute with ${priorOwner.id}`);
  }

  if (binding.snapshot.active) supersedeBinding(binding, reason);
  untrackAttribute(coordinator, binding);
  binding.attribute = attribute;
  binding.itemSize = bufferItemSize(attribute);
  binding.itemCapacity = Math.floor(attribute.array.length / binding.itemSize);
  binding.activeComponents = binding.itemCapacity * binding.itemSize;
  binding.pending = createDynamicComponentSpan(attribute.array.length);
  binding.touchedSinceCommit = false;
  binding.knownVersion = attribute.version;
  binding.forceFull = true;
  binding.forceReason = reason;
  installUploadCallback(binding);
  trackAttribute(coordinator, attribute, owner);

  let capacity = Infinity;
  for (let index = 0; index < owner.bindings.length; index++) {
    capacity = Math.min(capacity, owner.bindings[index].itemCapacity);
  }
  owner.capacity = capacity;
  owner.diagnostics.capacity = Number.isFinite(capacity) ? capacity : 0;
  forceOwnerFull(owner, reason);
  return binding;
}
