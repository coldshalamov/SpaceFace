import { BufferAttribute, InterleavedBuffer } from 'three';

const DEFAULT_UPLOAD_CALLBACK = BufferAttribute.prototype.onUploadCallback;
const DEFAULT_INTERLEAVED_UPLOAD_CALLBACK = InterleavedBuffer.prototype.onUploadCallback;
const COORDINATORS = new WeakMap();
let uploadCallbackBinding = null;

function integer(value) {
  return Number.isInteger(value) ? value : -1;
}

function removeRangeByIdentity(attribute, record) {
  const ranges = attribute.updateRanges;
  const index = ranges.indexOf(record);
  if (index >= 0) ranges.splice(index, 1);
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
  const pending = binding.forceFull || binding.pending.end > binding.pending.start;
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

function resetBindingPending(binding) {
  binding.pending.start = binding.pending.capacity;
  binding.pending.end = 0;
  binding.pending.logicalComponents = 0;
}

function detachOwnerUploadCallbacks(owner) {
  if (!owner || !Array.isArray(owner.bindings)) return;
  for (let index = 0; index < owner.bindings.length; index++) {
    const binding = owner.bindings[index];
    const attribute = binding.attribute;
    if (binding.snapshot.active) {
      if (attribute) removeRangeByIdentity(attribute, binding.snapshot.record);
      binding.snapshot.active = false;
      binding.snapshot.attribute = null;
      binding.snapshot.record = null;
      owner.coordinator?.publishedBindings.delete(binding);
    }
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
    acknowledgeUpload(binding, this);
  };
  attribute.onUploadCallback = binding.callback;
}

function acceptSnapshotlessDriverUpload(binding, kind) {
  const owner = binding.owner;
  binding.contextRestoreUploadPending = false;
  if (kind === 'restore') {
    binding.forceFull = false;
    binding.forceReason = null;
    resetBindingPending(binding);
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

    // Ordinary bufferSubData clears the public list before this callback. Initial bufferData does not,
    // so remove only the exact record this owner appended and never erase foreign metadata.
    removeRangeByIdentity(binding.attribute, snapshot.record);
    if (binding.attribute.updateRanges.length !== 0) {
      markOwnerInvalid(owner, `${owner.id}:${binding.name} retained foreign update ranges`, 'callbackViolations');
      return;
    }

    snapshot.active = false;
    snapshot.attribute = null;
    snapshot.record = null;
    owner.coordinator.publishedBindings.delete(binding);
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
  if (snapshot.active) {
    removeRangeByIdentity(binding.attribute, snapshot.record);
    snapshot.active = false;
    snapshot.attribute = null;
    snapshot.record = null;
    binding.owner.coordinator.publishedBindings.delete(binding);
    binding.supersededGeneration = snapshot.generation;
    binding.owner.diagnostics.supersededGenerations++;
    binding.owner.coordinator.diagnostics.supersededUploads++;
  }
  binding.forceFull = true;
  binding.forceReason = reason;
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

function publishBinding(binding, index, epoch, forceFull, probeForced = false) {
  if (validateBindingForPublication(binding) !== true || binding.owner.invalid) return false;
  const attribute = binding.attribute;
  const start = forceFull ? 0 : binding.pending.start;
  const count = forceFull
    ? attribute.array.length
    : binding.pending.end - binding.pending.start;
  if (count <= 0) return false;

  // Three r184 reads `updateRanges` in place and clears the array before the upload callback.
  // Keep one owner-held record per attribute so a steady partial upload does not allocate here.
  const record = binding.rangeRecord;
  record.start = start;
  record.count = count;
  attribute.updateRanges.push(record);
  const snapshot = binding.snapshot;
  const generation = binding.publishedGeneration + 1;
  snapshot.active = true;
  snapshot.attribute = attribute;
  snapshot.record = record;
  snapshot.start = start;
  snapshot.count = count;
  snapshot.generation = generation;
  snapshot.epoch = epoch;
  snapshot.version = attribute.version + 1;
  binding.owner.coordinator.publishedBindings.add(binding);

  try {
    attribute.needsUpdate = true;
  } catch (error) {
    removeRangeByIdentity(attribute, record);
    snapshot.active = false;
    snapshot.attribute = null;
    snapshot.record = null;
    binding.owner.coordinator.publishedBindings.delete(binding);
    throw error;
  }
  if (attribute.version !== snapshot.version) {
    markOwnerInvalid(binding.owner, `${binding.owner.id}:${binding.name} did not advance one upload version`, 'callbackViolations');
  }

  binding.knownVersion = attribute.version;
  binding.publishedGeneration = generation;
  binding.contextRestoreUploadPending = false;
  binding.forceFull = false;
  binding.forceReason = null;

  const logicalComponents = Math.min(count, binding.pending.logicalComponents);
  const bytesPerComponent = attribute.array.BYTES_PER_ELEMENT;
  const diagnostics = binding.owner.diagnostics;
  diagnostics.logicalBytesChanged += logicalComponents * bytesPerComponent;
  diagnostics.requestedUploadBytes += count * bytesPerComponent;
  diagnostics.uploadRangeCount++;
  diagnostics.publishedGeneration = Math.max(diagnostics.publishedGeneration, generation);
  if (forceFull) diagnostics.forceFullUploads++;
  else diagnostics.partialUploads++;
  if (probeForced) diagnostics.probeFullUploads++;
  const coordinatorDiagnostics = binding.owner.coordinator.diagnostics;
  coordinatorDiagnostics.updateRangePublications++;
  if (binding.rangeRecordUses > 0) coordinatorDiagnostics.updateRangeRecordReuses++;
  binding.rangeRecordUses++;
  resetBindingPending(binding);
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
      } else if (eligibility >= 2 && binding.pending.end > binding.pending.start) {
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
  const { scene, workOwners, passOwners } = coordinator;
  // Producers append or remove owners without shifting peers. Order the existing pass snapshot
  // here, where successful publication can remove work without disturbing this pass.
  let ordered = true;
  let previous = -1;
  for (let index = 0; index < workOwners.length; index++) {
    const owner = workOwners[index];
    passOwners[index] = owner;
    if (owner.index < previous) ordered = false;
    previous = owner.index;
  }
  if (!ordered) passOwners.sort(compareOwnerOrder);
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

// Direct draws own one publisher per backing store. The shadow records the last
// submitted values, including writes still owed by an offscreen or refused draw.
// Three empties updateRanges on upload. Keep those records live until then.
// Batch textures also travel through inline uniforms, so every changed publish
// advances the version even when a texture upload is still outstanding.
const MAX_UPLOAD_SPANS = 8;
const MERGE_GAP = 64; // components: bridge small gaps instead of issuing another GL command

export function createBufferPublisher(buffer, textureItemSize = 4) {
  const texture = buffer.isDataTexture === true;
  const itemSize = texture ? textureItemSize : bufferItemSize(buffer);
  let data = texture ? buffer.image.data : buffer.array;
  let width = texture ? buffer.image.width * 4 : Infinity;
  let shadow = new data.constructor(data.length);
  let initialized = false;
  let full = false;
  const ranges = buffer.updateRanges;
  const pool = [];
  const previous = texture ? buffer.onUpdate : buffer.onUploadCallback;
  function uploaded(source) {
    // bufferData / fresh texture storage always takes the entire backing store.
    // It can be the first contact, before a producer has changed a single row.
    if (!initialized) {
      shadow.set(data);
      initialized = true;
    }
    ranges.length = 0;
    full = false;
    if (texture) previous?.call(buffer, source);
    else previous?.call(buffer);
  }
  if (texture) buffer.onUpdate = uploaded;
  else buffer.onUpload(uploaded);

  function queue(start, end) {
    if (full) return;
    // DataTexture ranges live on one RGBA row. Attribute ranges are in
    // components, so adjacent matrices and colours can share the same call.
    const row = texture ? Math.floor(start / width) : 0;
    if (texture) {
      start -= start % 4;
      end = Math.ceil(end / 4) * 4;
    }
    for (let i = ranges.length - 1; i >= 0; i--) {
      const old = ranges[i];
      if (texture && Math.floor(old.start / width) !== row) continue;
      if (old.start > end + MERGE_GAP || old.start + old.count + MERGE_GAP < start) continue;
      start = Math.min(start, old.start);
      end = Math.max(end, old.start + old.count);
      // Keep the free record outside the live prefix, without allocating.
      const last = ranges.length - 1;
      ranges[i] = ranges[last];
      pool[i] = ranges[i];
      pool[last] = old;
      ranges.length = last;
    }
    if (ranges.length === MAX_UPLOAD_SPANS) {
      // WebGL texture subranges cannot cross a row. Attributes can collapse
      // to the occupied interval without uploading unused tail capacity.
      if (texture) {
        ranges.length = 0;
        full = true;
        return;
      }
      for (const pending of ranges) {
        start = Math.min(start, pending.start);
        end = Math.max(end, pending.start + pending.count);
      }
      ranges.length = 0;
    }
    const range = pool[ranges.length] ??= { start: 0, count: 0 };
    range.start = start;
    range.count = end - start;
    ranges.push(range);
  }

  return function publish(first, count) {
    if (count <= 0) return 0;
    const array = texture ? buffer.image.data : buffer.array;
    if (array !== data || (texture && buffer.image.width * 4 !== width)) {
      data = array;
      width = texture ? buffer.image.width * 4 : Infinity;
      shadow = new data.constructor(data.length);
      initialized = false;
    }
    if (!initialized) {
      shadow.set(data);
      initialized = true;
      full = texture;
      ranges.length = 0;
      // Attribute storage may already be in use before the publisher is
      // attached. Keep the producer's initial active interval in that case.
      if (!texture) queue(first * itemSize, Math.min(data.length, (first + count) * itemSize));
    } else {
      let lo = first * itemSize;
      let end = Math.min(data.length, lo + count * itemSize);
      while (lo < end && data[lo] === shadow[lo]) ++lo;
      if (lo >= end) return 0;
      while (data[end - 1] === shadow[end - 1]) --end;
      let start = lo, last = lo;
      let boundary = texture ? (Math.floor(lo / width) + 1) * width : Infinity;
      for (let i = lo; i < end; ++i) {
        if (data[i] === shadow[i]) continue;
        if (!full && (i >= boundary || i - last > MERGE_GAP + 1)) {
          queue(start, last + 1);
          start = i;
          if (texture) boundary = (Math.floor(i / width) + 1) * width;
        }
        shadow[i] = data[i];
        last = i;
      }
      queue(start, end);
    }
    buffer.needsUpdate = true;
    if (full) return data.byteLength;
    let components = 0;
    for (let i = 0; i < ranges.length; ++i) components += ranges[i].count;
    return components * data.BYTES_PER_ELEMENT;
  };
}

export function createDynamicComponentSpan(componentCapacity) {
  const capacity = Math.max(0, Math.floor(Number(componentCapacity) || 0));
  return { capacity, start: capacity, end: 0, logicalComponents: 0 };
}

export function resetDynamicComponentSpan(span) {
  span.start = span.capacity;
  span.end = 0;
  span.logicalComponents = 0;
  return span;
}

export function markDynamicComponentRange(span, start, count) {
  if (integer(start) < 0 || integer(count) < 0 || start + count > span.capacity) {
    throw new RangeError(`dirty component range ${start}+${count} exceeds capacity ${span.capacity}`);
  }
  if (count === 0) return span;
  if (start < span.start) span.start = start;
  const end = start + count;
  if (end > span.end) span.end = end;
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
      rangeRecord: { start: 0, count: 0 },
      rangeRecordUses: 0,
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
        record: null,
        start: 0,
        count: 0,
        version: 0,
        generation: 0,
        epoch: 0,
      },
    };
    plannedAttributes.add(attribute);
    plannedBindings.push(binding);
    owner.capacity = Math.min(owner.capacity, itemCapacity);
    const view = attribute.array;
    coordinator.trackedViewCounts.set(view, (coordinator.trackedViewCounts.get(view) || 0) + 1);
  }

  for (let index = 0; index < plannedBindings.length; index++) {
    const binding = plannedBindings[index];
    installUploadCallback(binding);
    owner.bindings.push(binding);
    refreshBindingWork(binding);
    const { attribute } = binding;
    coordinator.attributeOwners.set(attribute, owner);
  }

  coordinator.diagnostics.updateRangeAllocations += owner.bindings.length;
  owner.diagnostics.capacity = Number.isFinite(owner.capacity) ? owner.capacity : 0;
  coordinator.owners.push(owner);
  diagnosticsAddOwner(coordinator, owner);
  return owner;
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
    coordinator.attributeOwners.delete(binding.attribute);
    if (binding.attribute.onUploadCallback === binding.callback) delete binding.attribute.onUploadCallback;
    const view = binding.attribute && binding.attribute.array;
    if (view) {
      const remaining = (coordinator.trackedViewCounts.get(view) || 0) - 1;
      if (remaining > 0) coordinator.trackedViewCounts.set(view, remaining);
      else coordinator.trackedViewCounts.delete(view);
    }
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

export const disposeDynamicBufferOwner = releaseDynamicBufferOwner;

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
    const componentLimit = Math.min(binding.pending.capacity, activeCount * binding.itemSize);
    if (binding.pending.start >= componentLimit) {
      resetBindingPending(binding);
      if (binding.hasWork && !binding.forceFull) refreshBindingWork(binding);
    } else if (binding.pending.end > componentLimit) {
      binding.pending.end = componentLimit;
      binding.pending.logicalComponents = Math.min(
        binding.pending.logicalComponents,
        binding.pending.end - binding.pending.start,
      );
    }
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
  coordinator.attributeOwners.delete(binding.attribute);
  if (binding.attribute.onUploadCallback === binding.callback) delete binding.attribute.onUploadCallback;
  binding.attribute = attribute;
  binding.itemSize = bufferItemSize(attribute);
  binding.itemCapacity = Math.floor(attribute.array.length / binding.itemSize);
  binding.pending = createDynamicComponentSpan(attribute.array.length);
  binding.touchedSinceCommit = false;
  binding.knownVersion = attribute.version;
  binding.forceFull = true;
  binding.forceReason = reason;
  binding.snapshot.active = false;
  binding.snapshot.attribute = null;
  binding.snapshot.record = null;
  installUploadCallback(binding);
  coordinator.attributeOwners.set(attribute, owner);

  let capacity = Infinity;
  for (let index = 0; index < owner.bindings.length; index++) {
    capacity = Math.min(capacity, owner.bindings[index].itemCapacity);
  }
  owner.capacity = capacity;
  owner.diagnostics.capacity = Number.isFinite(capacity) ? capacity : 0;
  forceOwnerFull(owner, reason);
  return binding;
}

export function getDynamicBufferOwnerDiagnostics(owner) {
  return owner ? owner.diagnostics : null;
}
