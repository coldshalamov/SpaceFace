// The instance layer: ONE instanced draw per (geometry, material) "draw key" for every dynamic body
// (ships, rocks, bolts, pickups, debris, wrecks). No per-member Object3D, no cohort cap.
//
// Lifecycle
//   load   registerArchetype(name, parts, {budget})   once per hull/rock/bolt family, from the content
//          manifest. Capacity of each key is the sum of its archetypes' budgets x 2 (Phase 0 budget
//          x2 headroom). freeze() then materialises one InstancedMesh per key.
//   sector appendArchetype(name, parts, {budget})   after freeze(), at a sector load (behind the veil or
//          during the jump charge). Append-only: every existing key, slot and GPU buffer is untouched.
//          A part whose draw key already exists gets its own new key (and InstancedMesh) for the
//          appended capacity; the member tables (CPU only) grow. registerArchetype after freeze()
//          is this same path. Live buffers never reallocate.
//   frame  beginFrame(group) -> setMember(...) per live body -> sweep(group) -> commit()
//   exit   removeMember(id) any time (swap-remove, O(parts)).
//   parts  setMemberParts(id, overrides) binds a REUSED per-member override record (driven part
//          locals, part visibility, per-part appearance); setMember reads it every call.
//
// Rules the code keeps (tests pin them)
//   * Stable member -> slot map: every member owns one slot per archetype part, in that part's key.
//     Removal moves the key's LAST slot into the hole; the moved member's record is repointed.
//   * setMember compares what it would write against what is already stored and marks a slot dirty
//     only when a float actually changed, so sleeping rocks upload nothing.
//   * commit() uploads one contiguous [lo, hi] instance range per attribute per dirty key (a reused
//     range object pushed on attribute.updateRanges: the same contract as addUpdateRange without a
//     per-frame allocation). Buffers are never reallocated during play; a full key refuses the write
//     and counts it in stats.overflow rather than growing.
//   * Per-key bounding sphere (from the members' translations) feeds three's frustum test; there is
//     no per-member culling object. Frustum culling is therefore per draw key, not per body.
//   * castShadow / receiveShadow / renderOrder are part of the draw key identity: one shadow
//     decision and one sort order per key.
//   * Materials are cloned once per source material (same maps, same lighting model) with the
//     per-instance appearance hook installed; the source material is never mutated.
//
// Per-member part overrides (setMemberParts)
//   overrides = { locals: Float32Array(16 x drivenCount) | null, visibleMask: Uint32Array | null,
//                 appearance: (appearance record | null)[] | null }, owned and reused by the caller.
//   * A part registered with driven:true gets the next driven index (archetype.driven lists the
//     part indices in that order). Its slot is root * (hull if it banks) * locals[16 x index], the
//     local being the part's whole chain below the root or hull (parent chain -> leaf), column-major
//     like Matrix4.elements. locals:null draws every driven part at its registered rest local.
//   * visibleMask bit p (word p >> 5) clear hides part p: the slot gets a zero-scale matrix at the
//     part's translation, so the draw count, the slot map and the buffers never change.
//   * appearance[p] (a full record) is written to part p's slot instead of the member appearance;
//     null entries take the member appearance as usual. Unbinding leaves the last per-part values
//     until the next setMember that carries an appearance.
//   * A part registered with flash:false (a blink / plume leaf hullHitFlash skips) never takes
//     the flash channel.
//   * The layer keeps the last root/hull of members that need it (driven parts or a binding), so
//     setMemberParts after setMember in the same frame recomposes at once; the cheaper order is to
//     fill the record first and call setMember. Changing archetype or leaving drops the binding.
import * as THREE from 'three';
import { cloneMaterialPreservingShaderHooks } from '../materialClone.js';
import {
  INSTANCE_PARAMS_ATTRIBUTE, INSTANCE_PARAMS_STRIDE, INSTANCE_PARAMS2_ATTRIBUTE, INSTANCE_PARAMS2_STRIDE,
  installInstanceAppearance, installSurfaceAppearance, SURFACE_ATTRIBUTES, SURFACE_STRIDE, writeSurface,
} from './instanceAppearance.js';
import { installPlowRimMaterial, ROCK_APPEARANCE, markPlowRim, setRockHitFlash } from '../forceLanguage/plowRim.js';
import { stampOpeningSubmissionPackage } from '../openingSubmissionPlan.js';
import { dedupWarn } from '../../core/warnDedup.js';
import { assertPackageGeometryRefillReady, isPackageGeometryDetached, rehydrateDetachedGeometries,
  registerPackageGeometryView, retainPackageGeometryCpu } from '../packageCpuDetach.js';
import { composePoseOffset } from './poseOffsets.js';
import {
  assertDynamicBufferOwnerWritable,
  commitDynamicBufferOwner,
  createAttributePublisher,
  markDynamicBufferItems,
  registerDynamicBufferOwner,
  releaseDynamicBufferOwner,
} from '../dynamicBufferRanges.js';

const MAT = 16;
const COL = 3;
const PAR = INSTANCE_PARAMS_STRIDE;
const PA2 = INSTANCE_PARAMS2_STRIDE;
const BASE = 32; // stored root (16) + hull (16) per member
const MAX_GROUPS = 8;
const _rootHull = new THREE.Matrix4();
const _part = new THREE.Matrix4();
const _local = new THREE.Matrix4();
const _baseRoot = new THREE.Matrix4();
const _baseHull = new THREE.Matrix4();
const NO_OVERRIDES = Object.freeze({ locals: null, visibleMask: null, appearance: null });

const objectIds = new WeakMap();
let nextObjectId = 1;
function objectId(object) {
  let id = objectIds.get(object);
  if (id === undefined) { id = nextObjectId++; objectIds.set(object, id); }
  return id;
}

/** Matrix of one part: root * (hull if the part banks) * local. Same order as an Object3D chain. */
export function composePartMatrix(out, root, hull, local, banks) {
  const base = banks && hull ? _rootHull.multiplyMatrices(root, hull) : root;
  if (local) out.multiplyMatrices(base, local); else out.copy(base);
  return out;
}

function shallowKeyGeometry(source) {
  // A per-key wrapper that shares the source's GPU attribute objects (uploaded once) but owns the
  // per-instance attribute, so two keys over one geometry never fight over `aInstParams`.
  const g = new THREE.BufferGeometry();
  for (const name of Object.keys(source.attributes)) g.setAttribute(name, source.attributes[name]);
  if (source.index) g.setIndex(source.index);
  for (const grp of source.groups) g.addGroup(grp.start, grp.count, grp.materialIndex);
  g.drawRange.start = source.drawRange.start;
  g.drawRange.count = source.drawRange.count;
  if (!source.boundingSphere) source.computeBoundingSphere();
  g.boundingSphere = source.boundingSphere;
  return g;
}

function newRange() { return { start: 0, count: 0 }; }

function publishRange(attribute, range, lo, hi, stride) {
  const ranges = attribute.updateRanges;
  if (ranges.length > 0 && ranges[0] === range) {
    // A previous commit has not been uploaded yet: widen, never narrow.
    const end = Math.max(range.start + range.count, (hi + 1) * stride);
    range.start = Math.min(range.start, lo * stride);
    range.count = end - range.start;
  } else {
    ranges.length = 0;
    range.start = lo * stride;
    range.count = (hi - lo + 1) * stride;
    ranges.push(range);
  }
  attribute.needsUpdate = true;
}

export class InstanceLayer {
  /**
   * @param {object} [options]
   * @param {boolean} [options.cloneMaterials=true]  clone each source material once and patch the clone
   * @param {number[]} [options.glowColor]           default damage/heat glow colour
   * @param {(name:string, mesh:THREE.InstancedMesh)=>void} [options.onMeshCreated]  admission hook
   */
  constructor(options = {}) {
    this.options = options;
    this.root = new THREE.Group();
    this.root.name = 'InstanceLayer';
    // Per-instance transforms are world-space. The mount never drives them.
    this.root.matrixAutoUpdate = false;
    this.root.userData.worldInstanceLayer = true;
    this.archetypes = new Map();
    this.keys = new Map();
    this.keyList = [];
    this.frozen = false;
    this._materialClones = new WeakMap();
    this.stats = {
      keys: 0, archetypes: 0, members: 0, slots: 0, overflow: 0, unknownArchetype: 0,
      commits: 0, keysUploaded: 0, instancesUploaded: 0, reallocations: 0, memberCapacity: 0, appended: 0,
    };
    this._byId = new Map();
    this._maxParts = 1;
    this._groupStamp = new Uint32Array(MAX_GROUPS);
  }

  /**
   * Declare a body family. parts: [{ geometry, material, localMatrix?, castShadow?, receiveShadow?,
   * banks?, renderOrder?, driven?, flash? }]. `banks` (default true) means the part hangs under the hull node that
   * takes the bank/pitch rotation; a part that does not (contact shadow, boundary ring) passes
   * banks:false. `renderOrder` (default 0) is part of the draw key and lands on the key's mesh, so
   * a plume or glow sorts where the leaf it came from sorted. `driven` (default false) gives the
   * part a slot in a member's override locals; `flash:false` keeps the hit flash off the part.
   */
  registerArchetype(name, parts, { budget = 16, group = 0 } = {}) {
    return this._register(name, parts, budget, group, this.frozen);
  }

  /** The sector-load path: register one more archetype on a frozen layer (see the header). */
  appendArchetype(name, parts, { budget = 16, group = 0 } = {}) {
    return this._register(name, parts, budget, group, this.frozen);
  }

  _register(name, parts, budget, group, appending) {
    if (this.archetypes.has(name)) throw new Error(`archetype ${name} already registered`);
    if (!Array.isArray(parts) || parts.length === 0) throw new Error(`archetype ${name} has no parts`);
    if (!(group >= 0 && group < MAX_GROUPS)) throw new Error('group out of range');
    const need = Math.max(1, Math.ceil(budget)) * 2;
    const arch = { name, index: this.archetypes.size, group, budget: need, parts: [], driven: [], drivenCount: 0, maskWords: 1 };
    const minted = appending ? new Map() : null;
    const newKeys = appending ? [] : null;
    for (const p of parts) {
      const material = this._prepareMaterial(p.material);
      const castShadow = p.castShadow !== false;
      const receiveShadow = p.receiveShadow !== false;
      const renderOrder = Number.isFinite(p.renderOrder) ? p.renderOrder : 0;
      const keyName = `${objectId(p.geometry)}:${objectId(material)}:${castShadow ? 1 : 0}${receiveShadow ? 1 : 0}`
        + (renderOrder !== 0 ? `:o${renderOrder}` : '');
      let key = appending ? minted.get(keyName) : this.keys.get(keyName);
      if (!key) {
        // An appended part never adds capacity to a live key (its GPU buffers stay as they are): the
        // appended capacity is a new key with its own mesh, named after the draw key it duplicates.
        const uniqueName = appending && this.keys.has(keyName) ? `${keyName}+${arch.index}` : keyName;
        key = {
          name: uniqueName, index: this.keyList.length, geometry: p.geometry, material, castShadow, receiveShadow, renderOrder,
          capacity: 0, count: 0, mesh: null, matrices: null, colors: null, params: null, params2: null,
          slotMember: null, slotPart: null, sphere: new THREE.Sphere(), geomRadius: 0,
          mLo: Infinity, mHi: -1, aLo: Infinity, aHi: -1, boundsDirty: true,
          mRange: newRange(), cRange: newRange(), pRange: newRange(), p2Range: newRange(), label: p.label || name,
        };
        this.keys.set(uniqueName, key);
        this.keyList.push(key);
        if (appending) { minted.set(keyName, key); newKeys.push(key); }
      }
      key.capacity += need;
      const local = p.localMatrix
        ? (p.localMatrix.isMatrix4 ? p.localMatrix.clone() : new THREE.Matrix4().fromArray(p.localMatrix))
        : null;
      const driven = p.driven === true;
      if (driven) arch.driven.push(arch.parts.length);
      arch.parts.push({ key, local, banks: p.banks !== false, drivenIndex: driven ? arch.driven.length - 1 : -1, flash: p.flash !== false });
    }
    arch.drivenCount = arch.driven.length;
    arch.maskWords = (arch.parts.length + 31) >>> 5;
    this._maxParts = Math.max(this._maxParts, arch.parts.length);
    this.archetypes.set(name, arch);
    this.stats.archetypes = this.archetypes.size;
    if (appending) {
      this._growMembers(arch);
      this._archList.push(arch);
      for (const key of newKeys) this._materialiseKey(key);
      this.stats.keys = this.keyList.length;
      this.stats.appended += 1;
    }
    return arch;
  }

  /** Grow the CPU member tables for an appended archetype. Slot tables keep every live member's slots. */
  _growMembers(arch) {
    const oldCap = this._memberCapacity;
    const newCap = oldCap + arch.budget;
    const stride = this._slotStride;
    const newStride = Math.max(stride, arch.parts.length);
    const arrN = (Type, n, fill) => { const a = new Type(n); if (fill !== undefined) a.fill(fill); return a; };
    const memberArch = arrN(Int32Array, newCap, -1); memberArch.set(this._memberArch);
    const memberStamp = arrN(Uint32Array, newCap); memberStamp.set(this._memberStamp);
    const memberId = arrN(Float64Array, newCap); memberId.set(this._memberId);
    const memberBase = arrN(Float64Array, newCap * BASE); memberBase.set(this._memberBase);
    const baseState = arrN(Uint8Array, newCap); baseState.set(this._memberBaseState);
    const freeStack = arrN(Int32Array, newCap); freeStack.set(this._freeStack);
    const overrides = new Array(newCap).fill(null);
    for (let i = 0; i < oldCap; i++) overrides[i] = this._memberOverrides[i];
    const slots = arrN(Int32Array, newCap * newStride, -1);
    if (newStride === stride) slots.set(this._memberSlots);
    else for (let h = 0; h < oldCap; h++) for (let p = 0; p < stride; p++) slots[h * newStride + p] = this._memberSlots[h * stride + p];
    this._memberArch = memberArch; this._memberStamp = memberStamp; this._memberId = memberId;
    this._memberBase = memberBase; this._memberBaseState = baseState; this._freeStack = freeStack;
    this._memberOverrides = overrides; this._memberSlots = slots;
    this._memberCapacity = newCap;
    this._slotStride = newStride;
    this.stats.memberCapacity = newCap;
  }

  _prepareMaterial(source) {
    if (this.options.cloneMaterials === false) {
      return installInstanceAppearance(source, { glowColor: this.options.glowColor });
    }
    let clone = this._materialClones.get(source);
    if (!clone) {
      clone = cloneMaterialPreservingShaderHooks(source);
      installInstanceAppearance(clone, { glowColor: this.options.glowColor });
      this._materialClones.set(source, clone);
    }
    return clone;
  }

  /** Materialise one InstancedMesh per key and the member tables. After this nothing reallocates. */
  freeze() {
    if (this.frozen) return this;
    this.frozen = true;
    let memberCapacity = 0;
    for (const arch of this.archetypes.values()) memberCapacity += arch.budget;
    memberCapacity = Math.max(1, memberCapacity);
    this._memberCapacity = memberCapacity;
    this._memberArch = new Int32Array(memberCapacity).fill(-1);
    this._memberStamp = new Uint32Array(memberCapacity);
    this._memberId = new Float64Array(memberCapacity);
    this._slotStride = this._maxParts;
    this._memberSlots = new Int32Array(memberCapacity * this._slotStride).fill(-1);
    this._memberOverrides = new Array(memberCapacity).fill(null);
    this._memberBase = new Float64Array(memberCapacity * BASE);
    this._memberBaseState = new Uint8Array(memberCapacity); // 0 none, 1 root, 2 root + hull
    this._freeStack = new Int32Array(memberCapacity);
    this._freeTop = 0;
    this._highWater = 0;
    this._archList = [...this.archetypes.values()];
    for (const key of this.keyList) this._materialiseKey(key);
    this.stats.keys = this.keyList.length;
    this.stats.memberCapacity = memberCapacity;
    return this;
  }

  /** The InstancedMesh and slot tables of one key (at freeze, and for each key an append mints). */
  _materialiseKey(key) {
    {
      const cap = key.capacity;
      const mesh = new THREE.InstancedMesh(shallowKeyGeometry(key.geometry), key.material, cap);
      registerPackageGeometryView(key.geometry, mesh);
      mesh.name = `Instances:${key.label}`;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.instanceMatrix.updateRanges.length = 0;
      const colors = new Float32Array(cap * COL).fill(1);
      mesh.instanceColor = new THREE.InstancedBufferAttribute(colors, COL);
      mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
      const params = new Float32Array(cap * PAR);
      const paramAttr = new THREE.InstancedBufferAttribute(params, PAR);
      paramAttr.setUsage(THREE.DynamicDrawUsage);
      mesh.geometry.setAttribute(INSTANCE_PARAMS_ATTRIBUTE, paramAttr);
      const params2 = new Float32Array(cap * PA2);
      for (let i = 0; i < cap; i++) { params2[i * PA2] = 1; params2[i * PA2 + 1] = 1; }
      const param2Attr = new THREE.InstancedBufferAttribute(params2, PA2);
      param2Attr.setUsage(THREE.DynamicDrawUsage);
      mesh.geometry.setAttribute(INSTANCE_PARAMS2_ATTRIBUTE, param2Attr);
      mesh.count = 0;
      mesh.visible = false;
      mesh.castShadow = key.castShadow;
      mesh.receiveShadow = key.receiveShadow;
      mesh.renderOrder = key.renderOrder;
      mesh.matrixAutoUpdate = false;
      mesh.frustumCulled = true;
      mesh.boundingSphere = key.sphere;
      mesh.userData.instanceLayerKey = key.name;
      key.mesh = mesh;
      key.matrices = mesh.instanceMatrix.array;
      key.colors = colors;
      key.params = params;
      key.paramAttr = paramAttr;
      key.params2 = params2;
      key.param2Attr = param2Attr;
      key.slotMember = new Int32Array(cap).fill(-1);
      key.slotPart = new Uint32Array(cap);
      key.geomRadius = key.geometry.boundingSphere
        ? key.geometry.boundingSphere.radius + key.geometry.boundingSphere.center.length() : 1;
      this.root.add(mesh);
      if (typeof this.options.onMeshCreated === 'function') this.options.onMeshCreated(key.name, mesh);
    }
  }

  /** Every InstancedMesh the layer draws (admission / compile census). */
  meshes() { if (!this.frozen) this.freeze(); return this.keyList.map(k => k.mesh); }
  drawKeyCount() { return this.keyList.length; }
  hasMember(entityId) { return this._byId.has(entityId); }
  memberCount() { return this._byId.size; }

  beginFrame(group = 0) { this._groupStamp[group] += 1; }

  /**
   * Insert or update one body. `world` is the root matrix (Matrix4); `hull` the optional bank/pitch
   * matrix applied to banking parts; `appearance` a REUSED {r,g,b,glow,flash,dissolve,flags,alpha,
   * emissiveScale} (null = leave a live member's appearance alone, defaults for a new one). A bound
   * override record (setMemberParts) is applied on every call.
   * Refusal leaves the old slots intact and current for this frame.
   */
  setMember(entityId, archetype, world, appearance = null, hull = null) {
    if (!this.frozen) this.freeze();
    const arch = typeof archetype === 'string' ? this.archetypes.get(archetype) : archetype;
    let h = this._byId.get(entityId);
    const previous = h === undefined ? null : this._archList[this._memberArch[h]];
    if (previous && previous !== arch) this._memberStamp[h] = this._groupStamp[previous.group];
    if (!arch || this._archList[arch.index] !== arch) { this.stats.unknownArchetype++; return false; }
    let fresh = false;
    if (previous !== arch) {
      h = this._acquire(entityId, arch, previous);
      if (h < 0) return false;
      fresh = true;
    }
    this._memberStamp[h] = this._groupStamp[arch.group];
    const overrides = this._memberOverrides[h];
    if (overrides !== null || arch.drivenCount > 0) this._storeBase(h, world, hull);
    if (overrides !== null) { this._composeMember(h, arch, world, hull, overrides, appearance, fresh); return true; }
    const parts = arch.parts;
    const base = hull ? _rootHull.multiplyMatrices(world, hull) : world;
    const slots = this._memberSlots;
    const so = h * this._slotStride;
    for (let p = 0; p < parts.length; p++) {
      const part = parts[p];
      const key = part.key;
      const slot = slots[so + p];
      const src = part.banks ? base : world;
      const e = (part.local ? _part.multiplyMatrices(src, part.local) : src).elements;
      this._writeMatrix(key, slot, e, fresh);
      if (appearance) this._writeAppearance(key, slot, appearance, part.flash);
      else if (fresh) this._writeAppearance(key, slot, null, true);
    }
    return true;
  }

  /**
   * Bind (or with null, unbind) the member's REUSED override record. The record is read on every
   * setMember; this call also applies it now from the member's last root and hull. Returns false
   * when the member is not live. Throws when an array is too short for the archetype.
   */
  setMemberParts(entityId, overrides) {
    if (!this.frozen) this.freeze();
    const h = this._byId.get(entityId);
    if (h === undefined) return false;
    const arch = this._archList[this._memberArch[h]];
    if (overrides) checkOverrides(arch, overrides);
    this._memberOverrides[h] = overrides || null;
    const state = this._memberBaseState[h];
    if (state !== 0) {
      const bo = h * BASE;
      _baseRoot.fromArray(this._memberBase, bo);
      const hull = state === 2 ? _baseHull.fromArray(this._memberBase, bo + 16) : null;
      this._composeMember(h, arch, _baseRoot, hull, overrides || NO_OVERRIDES, null, false);
      // Unbound with no driven parts: setMember stops refreshing the base, so forget it rather
      // than recompose from a stale one on a later bind (the slots are all at rest now).
      if (!overrides && arch.drivenCount === 0) this._memberBaseState[h] = 0;
    } else if (overrides) {
      // No base was kept: the archetype has no driven parts and the member was never bound, so
      // every slot holds its rest matrix and nothing is hidden. Hide at the slot's own
      // translation and write per-part appearance; the next setMember keeps a base.
      const so = h * this._slotStride;
      const mask = overrides.visibleMask;
      const looks = overrides.appearance;
      for (let p = 0; p < arch.parts.length; p++) {
        const part = arch.parts[p];
        const key = part.key;
        const slot = this._memberSlots[so + p];
        if (mask && ((mask[p >>> 5] >>> (p & 31)) & 1) === 0) {
          const m = key.matrices; const o = slot * MAT;
          this._writeHidden(key, slot, m[o + 12], m[o + 13], m[o + 14], false);
        }
        const look = looks ? looks[p] : null;
        if (look) this._writeAppearance(key, slot, look, part.flash);
      }
    }
    return true;
  }

  /** A fresh override record sized for `archetype`: rest locals, every part visible, no per-part looks. */
  createPartOverrides(archetype) {
    const arch = typeof archetype === 'string' ? this.archetypes.get(archetype) : archetype;
    if (!arch) throw new Error(`unknown archetype ${archetype}`);
    const locals = new Float32Array(MAT * arch.drivenCount);
    for (let d = 0; d < arch.drivenCount; d++) {
      const local = arch.parts[arch.driven[d]].local;
      if (local) for (let i = 0; i < MAT; i++) locals[d * MAT + i] = local.elements[i];
      else { locals[d * MAT] = 1; locals[d * MAT + 5] = 1; locals[d * MAT + 10] = 1; locals[d * MAT + 15] = 1; }
    }
    const visibleMask = new Uint32Array(arch.maskWords);
    for (let p = 0; p < arch.parts.length; p++) visibleMask[p >>> 5] |= (1 << (p & 31));
    return { locals, visibleMask, appearance: null };
  }

  _storeBase(h, world, hull) {
    const b = this._memberBase; const bo = h * BASE;
    const we = world.elements;
    for (let i = 0; i < MAT; i++) b[bo + i] = we[i];
    if (hull) {
      const he = hull.elements;
      for (let i = 0; i < MAT; i++) b[bo + 16 + i] = he[i];
      this._memberBaseState[h] = 2;
    } else this._memberBaseState[h] = 1;
  }

  _composeMember(h, arch, world, hull, overrides, appearance, fresh) {
    const parts = arch.parts;
    const base = hull ? _rootHull.multiplyMatrices(world, hull) : world;
    const slots = this._memberSlots;
    const so = h * this._slotStride;
    const locals = overrides.locals;
    const mask = overrides.visibleMask;
    const looks = overrides.appearance;
    for (let p = 0; p < parts.length; p++) {
      const part = parts[p];
      const key = part.key;
      const slot = slots[so + p];
      const src = part.banks ? base : world;
      let local = part.local;
      if (part.drivenIndex >= 0 && locals) local = _local.fromArray(locals, part.drivenIndex * MAT);
      const e = (local ? _part.multiplyMatrices(src, local) : src).elements;
      if (mask && ((mask[p >>> 5] >>> (p & 31)) & 1) === 0) this._writeHidden(key, slot, e[12], e[13], e[14], fresh);
      else this._writeMatrix(key, slot, e, fresh);
      const look = looks ? looks[p] : null;
      if (look) this._writeAppearance(key, slot, look, part.flash);
      else if (appearance) this._writeAppearance(key, slot, appearance, part.flash);
      else if (fresh) this._writeAppearance(key, slot, null, true);
    }
  }

  _acquire(entityId, arch, previous) {
    const parts = arch.parts;
    // Reserve all parts first, including slots the old member would free.
    for (let p = 0; p < parts.length; p++) {
      const key = parts[p].key;
      let wanted = 1;
      for (let q = 0; q < p; q++) if (parts[q].key === key) wanted++;
      if (key.count + wanted <= key.capacity) continue;
      if (previous) for (const part of previous.parts) if (part.key === key) wanted--;
      if (key.count + wanted > key.capacity) { this.stats.overflow++; return -1; }
    }
    if (previous) this.removeMember(entityId);
    let h;
    if (this._freeTop > 0) h = this._freeStack[--this._freeTop];
    else if (this._highWater < this._memberCapacity) h = this._highWater++;
    else { this.stats.overflow++; return -1; }
    this._memberArch[h] = arch.index;
    this._memberId[h] = entityId;
    this._byId.set(entityId, h);
    const so = h * this._slotStride;
    for (let p = 0; p < parts.length; p++) {
      const key = parts[p].key;
      const slot = key.count++;
      key.slotMember[slot] = h;
      key.slotPart[slot] = p;
      this._memberSlots[so + p] = slot;
      key.mesh.count = key.count;
      key.boundsDirty = true;
    }
    this.stats.members = this._byId.size;
    this.stats.slots += parts.length;
    return h;
  }

  removeMember(entityId) {
    const h = this._byId.get(entityId);
    if (h === undefined) return false;
    const arch = this._archList[this._memberArch[h]];
    const so = h * this._slotStride;
    for (let p = 0; p < arch.parts.length; p++) {
      const key = arch.parts[p].key;
      const slot = this._memberSlots[so + p];
      const last = key.count - 1;
      if (slot !== last) {
        const m = key.matrices; const c = key.colors; const q = key.params; const q2 = key.params2;
        m.copyWithin(slot * MAT, last * MAT, (last + 1) * MAT);
        c.copyWithin(slot * COL, last * COL, (last + 1) * COL);
        q.copyWithin(slot * PAR, last * PAR, (last + 1) * PAR);
        q2.copyWithin(slot * PA2, last * PA2, (last + 1) * PA2);
        const movedMember = key.slotMember[last];
        const movedPart = key.slotPart[last];
        key.slotMember[slot] = movedMember;
        key.slotPart[slot] = movedPart;
        this._memberSlots[movedMember * this._slotStride + movedPart] = slot;
        this._dirtyMatrix(key, slot);
        this._dirtyAppearance(key, slot);
      }
      key.slotMember[last] = -1;
      key.count = last;
      key.mesh.count = last;
      key.boundsDirty = true;
      this._memberSlots[so + p] = -1;
    }
    this._memberArch[h] = -1;
    this._memberOverrides[h] = null;
    this._memberBaseState[h] = 0;
    this._byId.delete(entityId);
    this._freeStack[this._freeTop++] = h;
    this.stats.members = this._byId.size;
    this.stats.slots -= arch.parts.length;
    return true;
  }

  /** Drop every member of `group` that was not set since beginFrame(group). */
  sweep(group = 0) {
    const stamp = this._groupStamp[group];
    for (let h = 0; h < this._highWater; h++) {
      const a = this._memberArch[h];
      if (a < 0 || this._archList[a].group !== group || this._memberStamp[h] === stamp) continue;
      this.removeMember(this._memberId[h]);
    }
  }

  clear() { for (let h = 0; h < this._highWater; h++) if (this._memberArch[h] >= 0) this.removeMember(this._memberId[h]); }

  _dirtyMatrix(key, slot) { if (slot < key.mLo) key.mLo = slot; if (slot > key.mHi) key.mHi = slot; key.boundsDirty = true; }
  _dirtyAppearance(key, slot) { if (slot < key.aLo) key.aLo = slot; if (slot > key.aHi) key.aHi = slot; }

  _writeMatrix(key, slot, e, force) {
    // One pass: store (the Float32Array rounds) and note whether any float moved.
    const m = key.matrices;
    const o = slot * MAT;
    let changed = force;
    for (let i = 0; i < MAT; i++) {
      const v = Math.fround(e[i]);
      if (m[o + i] !== v) { m[o + i] = v; changed = true; }
    }
    if (changed) this._dirtyMatrix(key, slot);
  }

  _writeHidden(key, slot, tx, ty, tz, force) {
    // Zero scale at the part's own translation: nothing rasterises (shadow pass included), the key
    // bounds stay where the body is, and the slot keeps its place.
    const m = key.matrices;
    const o = slot * MAT;
    let changed = force;
    for (let i = 0; i < 12; i++) if (m[o + i] !== 0) { m[o + i] = 0; changed = true; }
    const x = Math.fround(tx); const y = Math.fround(ty); const z = Math.fround(tz);
    if (m[o + 12] !== x) { m[o + 12] = x; changed = true; }
    if (m[o + 13] !== y) { m[o + 13] = y; changed = true; }
    if (m[o + 14] !== z) { m[o + 14] = z; changed = true; }
    if (m[o + 15] !== 1) { m[o + 15] = 1; changed = true; }
    if (changed) this._dirtyMatrix(key, slot);
  }

  _writeAppearance(key, slot, a, flashes) {
    const c = key.colors; const q = key.params; const q2 = key.params2;
    const co = slot * COL; const po = slot * PAR; const p2 = slot * PA2;
    const r = a ? a.r : 1; const g = a ? a.g : 1; const b = a ? a.b : 1;
    const x = a ? a.glow : 0; const y = a && flashes ? a.flash : 0; const z = a ? a.dissolve : 0; const w = a ? a.flags : 0;
    const al = a && a.alpha !== undefined ? a.alpha : 1;
    const es = a && a.emissiveScale !== undefined ? a.emissiveScale : 1;
    if (c[co] === Math.fround(r) && c[co + 1] === Math.fround(g) && c[co + 2] === Math.fround(b)
      && q[po] === Math.fround(x) && q[po + 1] === Math.fround(y) && q[po + 2] === Math.fround(z)
      && q[po + 3] === Math.fround(w) && q2[p2] === Math.fround(al) && q2[p2 + 1] === Math.fround(es)) return;
    c[co] = r; c[co + 1] = g; c[co + 2] = b;
    q[po] = x; q[po + 1] = y; q[po + 2] = z; q[po + 3] = w;
    q2[p2] = al; q2[p2 + 1] = es;
    this._dirtyAppearance(key, slot);
  }

  /**
   * Upload this frame's changes: one range per dirty attribute per key, refreshed key bounds.
   * Returns the persistent stats object.
   */
  commit() {
    const stats = this.stats;
    let keysUploaded = 0; let instances = 0;
    for (let k = 0; k < this.keyList.length; k++) {
      const key = this.keyList[k];
      const mesh = key.mesh;
      const count = key.count;
      let touched = false;
      if (key.mHi >= 0) {
        const hi = Math.min(key.mHi, count - 1);
        if (hi >= key.mLo) {
          publishRange(mesh.instanceMatrix, key.mRange, key.mLo, hi, MAT);
          instances += hi - key.mLo + 1; touched = true;
        }
        key.mLo = Infinity; key.mHi = -1;
      }
      if (key.aHi >= 0) {
        const hi = Math.min(key.aHi, count - 1);
        if (hi >= key.aLo) {
          publishRange(mesh.instanceColor, key.cRange, key.aLo, hi, COL);
          publishRange(key.paramAttr, key.pRange, key.aLo, hi, PAR);
          publishRange(key.param2Attr, key.p2Range, key.aLo, hi, PA2);
          touched = true;
        }
        key.aLo = Infinity; key.aHi = -1;
      }
      if (touched) keysUploaded++;
      if (key.boundsDirty) { this._refreshBounds(key); key.boundsDirty = false; }
      mesh.visible = count > 0;
    }
    stats.commits++;
    stats.keysUploaded = keysUploaded;
    stats.instancesUploaded = instances;
    return stats;
  }

  _refreshBounds(key) {
    const m = key.matrices; const n = key.count;
    if (n === 0) { key.sphere.radius = 0; return; }
    let x0 = Infinity; let y0 = Infinity; let z0 = Infinity; let x1 = -Infinity; let y1 = -Infinity; let z1 = -Infinity;
    let s2 = 0;
    for (let i = 0, o = 0; i < n; i++, o += MAT) {
      const x = m[o + 12]; const y = m[o + 13]; const z = m[o + 14];
      if (x < x0) x0 = x; if (x > x1) x1 = x;
      if (y < y0) y0 = y; if (y > y1) y1 = y;
      if (z < z0) z0 = z; if (z > z1) z1 = z;
      // Frobenius norm of the 3x3 bounds every axis length (looser than the largest by < sqrt 3).
      const t = m[o] * m[o] + m[o + 1] * m[o + 1] + m[o + 2] * m[o + 2]
        + m[o + 4] * m[o + 4] + m[o + 5] * m[o + 5] + m[o + 6] * m[o + 6]
        + m[o + 8] * m[o + 8] + m[o + 9] * m[o + 9] + m[o + 10] * m[o + 10];
      if (t > s2) s2 = t;
    }
    const cx = (x0 + x1) * 0.5; const cy = (y0 + y1) * 0.5; const cz = (z0 + z1) * 0.5;
    const hx = (x1 - x0) * 0.5; const hy = (y1 - y0) * 0.5; const hz = (z1 - z0) * 0.5;
    key.sphere.center.set(cx, cy, cz);
    key.sphere.radius = Math.sqrt(hx * hx + hy * hy + hz * hz) + Math.sqrt(s2) * key.geomRadius;
  }

  dispose() {
    for (const key of this.keyList) {
      if (key.mesh) { this.root.remove(key.mesh); key.mesh.dispose(); }
    }
    this._byId.clear();
  }
}

function checkOverrides(arch, o) {
  if (arch.drivenCount > 0 && o.locals && !(o.locals.length >= arch.drivenCount * MAT)) {
    throw new Error(`archetype ${arch.name}: locals need ${arch.drivenCount * MAT} floats`);
  }
  if (o.visibleMask && !(o.visibleMask.length >= arch.maskWords)) {
    throw new Error(`archetype ${arch.name}: visibleMask needs ${arch.maskWords} words`);
  }
  if (o.appearance && !(o.appearance.length >= arch.parts.length)) {
    throw new Error(`archetype ${arch.name}: appearance needs ${arch.parts.length} entries`);
  }
}

export function createInstanceLayer(options) { return new InstanceLayer(options); }

// A repeated shape uses vertex attributes. A fitting with several different
// shapes uses Three's native multi-draw indirection, keeping one private matrix
// per joint and one shared copy of each piece of geometry. Both take the same
// packed surface values and the same admission and lifetime path below.
const surfaceStream = Symbol('crowdSurface');

function createSurfaceCarrier(geometries, base, capacity) {
  const material = cloneMaterialPreservingShaderHooks(base);
  const values = new Float32Array(capacity * SURFACE_STRIDE);
  if (geometries.length === 1) {
    const geometry = shallowKeyGeometry(geometries[0]);
    const buffer = new THREE.InstancedInterleavedBuffer(values, SURFACE_STRIDE).setUsage(THREE.DynamicDrawUsage);
    SURFACE_ATTRIBUTES.forEach((name, i) => {
      geometry.setAttribute(name, new THREE.InterleavedBufferAttribute(buffer, 4, i * 4));
    });
    const mesh = new THREE.InstancedMesh(geometry, installSurfaceAppearance(material, null), capacity);
    registerPackageGeometryView(geometries[0], mesh);
    mesh[surfaceStream] = { values, publish: createAttributePublisher(buffer) };
    return mesh;
  }
  let vertices = 0, indices = 0;
  for (const g of geometries) {
    vertices += g.attributes.position.count;
    indices += g.index?.count || 0;
  }
  const palette = new THREE.DataTexture(values, SURFACE_ATTRIBUTES.length, capacity, THREE.RGBAFormat, THREE.FloatType);
  palette.needsUpdate = true;
  const mesh = new THREE.BatchedMesh(capacity, vertices, indices, installSurfaceAppearance(material, palette));
  for (const g of geometries) mesh.addGeometry(g);
  // Keep a valid specimen for colour and depth staging. Later rows take
  // their geometry ids from the same admission-time table.
  for (let i = 0; i < capacity; i++) {
    mesh.addInstance(0);
    if (i) mesh.setVisibleAt(i, false);
  }
  mesh.sortObjects = false;
  mesh[surfaceStream] = {
    values, palette, count: 1,
    publish: texturePublisher(palette, SURFACE_STRIDE),
    publishPoses: texturePublisher(mesh._matricesTexture, MAT),
  };
  return mesh;
}

// Batch textures can also be served as inline uniforms by the renderer.
// Publish only on a change, with row-aligned subuploads for a sparse edit.
// A moving formation uses one upload instead of a call per matrix.
function texturePublisher(texture, itemSize) {
  const { data, width } = texture.image;
  const shadow = new Float32Array(data.length);
  const stride = width * 4;
  const row = { start: 0, count: stride };
  let first = true, pending = false;
  texture.onUpdate = () => { pending = false; };
  return (_, count) => {
    const end = count * itemSize;
    let lo = 0, hi = end - 1;
    if (!first) {
      while (lo < end && data[lo] === shadow[lo]) lo++;
      if (lo === end) return;
      while (hi > lo && data[hi] === shadow[hi]) hi--;
    }
    for (let i = lo; i <= hi; i++) shadow[i] = data[i];
    const start = lo - lo % stride;
    if (!first && !pending && hi < start + stride && !texture.updateRanges.length) {
      row.start = start;
      texture.updateRanges.push(row);
    } else texture.clearUpdateRanges();
    first = false;
    pending = true;
    texture.needsUpdate = true;
  };
}

function disposeCarrier(mesh) {
  const stream = mesh[surfaceStream];
  if (stream) {
    if (mesh.isInstancedMesh) {
      // Detach borrowed buffers before disposing the wrapper's own attributes.
      const geometry = mesh.geometry;
      geometry.setIndex(null);
      for (const name of Object.keys(geometry.attributes)) {
        if (!SURFACE_ATTRIBUTES.includes(name)) geometry.deleteAttribute(name);
      }
      geometry.dispose();
    }
    stream.palette?.dispose();
    mesh.material.dispose();
  }
  mesh.dispose();
}

export function writeCrowdPart(mesh, slot, row) {
  const stream = mesh[surfaceStream];
  if (stream) writeSurface(stream.values, slot, row);
  if (mesh.isBatchedMesh) {
    if (mesh.getGeometryIdAt(slot) !== row.part) mesh.setGeometryIdAt(slot, row.part);
    if (slot >= stream.count) mesh.setVisibleAt(slot, true);
    row.leaf.matrixWorld.toArray(mesh._matricesTexture.image.data, slot * MAT);
  } else mesh.setMatrixAt(slot, row.leaf.matrixWorld);
}

export function createCrowdRange(scene, geometry, material, label, options) {
  const range = {
    geometry, material, label, mesh: null, pending: null, capacity: 0,
    publishMatrices: null, publishColors: null, rows: [],
    cast: options.cast, receive: options.receive, order: options.order,
    pulse: options.pulse, chip: options.chip, localMatrix: options.localMatrix,
    lastUse: 0, refs: 0, retryAt: 0,
  };

  function retire(mesh) {
    if (!mesh) return;
    mesh.visible = false;
    mesh.userData.crowdRetired = true;
    mesh.removeFromParent();
    scene.userData.shadowMeshNotes?.removed?.(mesh);
    // A compile/touch can still own a carrier when the last actor goes away.
    // Detach now, release its instance buffers once that exact work settles.
    const work = mesh[rangeAdmission];
    if (work) work.then(() => disposeCarrier(mesh), () => disposeCarrier(mesh));
    else disposeCarrier(mesh);
  }

  function allocate(capacity) {
    const mesh = options.surfaces
      ? createSurfaceCarrier(options.surfaces, material, capacity)
      : new THREE.InstancedMesh(geometry, material, capacity);
    mesh.name = label;
    mesh.count = 0;
    mesh.visible = false;
    mesh.matrixAutoUpdate = false;
    mesh.frustumCulled = false; // rows have already passed the owner's visibility test
    mesh.receiveShadow = range.receive;
    mesh.castShadow = range.cast;
    mesh.renderOrder = range.order;
    mesh.instanceMatrix?.setUsage(THREE.DynamicDrawUsage);
    if (range.pulse) mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * COL), COL)
      .setUsage(THREE.DynamicDrawUsage);
    const data = mesh.userData;
    data.borrowedGeometryMaterial = true;
    data.instanceLayerKey = label;
    if (options.category) data.sfCategory = options.category;
    if (range.chip) data.creditChipInstances = true;
    if (options.pickup) data.pickupInstances = true;
    stampOpeningSubmissionPackage(mesh, {
      schema: 'spaceface.crowdInstances.v1', producer: 'crowd-instances', part: label,
      geometry: { type: geometry.type },
      material: { type: material.type || 'MaterialArray', transparent: material.transparent === true },
      instanceAbi: options.surfaces ? [mesh.isBatchedMesh ? 'batchingTexture' : 'instanceMatrix', ...SURFACE_ATTRIBUTES]
        : range.pulse ? ['instanceMatrix', 'instanceColor'] : ['instanceMatrix'],
    }, { assetId: label, producer: 'crowd-instances' });
    scene.add(mesh);
    scene.userData.shadowMeshNotes?.added?.(mesh);
    try {
      const work = options.onMeshCreated?.(mesh);
      if (work?.then) {
        mesh[rangeAdmission] = work;
        const settled = () => {
          mesh[rangeAdmission] = null;
          // A world transition can cancel a touch without rejecting the
          // promise. Drop only this failed request. Retry on sustained demand.
          if (range.pending !== mesh || poolBatchDrawReady(mesh)) return;
          range.pending = null;
          range.retryAt = range.lastUse + 60;
          retire(mesh);
        };
        work.then(settled, settled);
      }
    } catch (error) {
      retire(mesh);
      throw error;
    }
    return mesh;
  }

  let refill = null;
  function stage(capacity) {
    const next = allocate(capacity);
    retire(range.pending);
    range.pending = next;
  }

  // Multi-draw copies vertex bytes. A package may already have returned its
  // CPU copy after upload. Refill under the normal lease, leaving its current
  // draw live until the copy is built and admitted.
  function refillAndStage(capacity) {
    const sources = options.surfaces;
    const release = retainPackageGeometryCpu(sources);
    const task = rehydrateDetachedGeometries(sources).then(receipt => {
      if (refill !== task || !range.refs) return;
      assertPackageGeometryRefillReady(sources, receipt);
      stage(capacity);
    }).catch(error => {
      if (refill !== task) return;
      range.retryAt = range.lastUse + 60;
      dedupWarn('crowd.refill', '[render] keeping source fitting during geometry refill', error);
    }).finally(() => {
      release();
      if (refill === task) refill = null;
    });
    refill = task;
  }

  range.reserve = (count) => {
    // Keep the old carrier drawable until its replacement has passed the
    // pipeline, exact-target and shadow gates. Overspill stays in the same
    // list as unique leaves and keeps its own draw until then.
    if (!refill && count > range.capacity && range.lastUse >= range.retryAt
        && (!range.pending || count > (range.pending.maxInstanceCount ?? range.pending.instanceMatrix.count))) {
      const capacity = THREE.MathUtils.ceilPowerOfTwo(Math.max(range.chip ? 64 : 16, count));
      if (options.surfaces?.some(isPackageGeometryDetached)) refillAndStage(capacity);
      else stage(capacity);
    }
    if (range.pending?.parent === scene && !range.pending[rangeAdmission] && poolBatchDrawReady(range.pending)
        && (!range.cast || range.pending.castShadow)) {
      retire(range.mesh);
      range.mesh = range.pending;
      range.mesh.count = 0;
      range.pending = null;
      range.capacity = range.mesh.maxInstanceCount ?? range.mesh.instanceMatrix.count;
      range.publishMatrices = range.mesh[surfaceStream]?.publishPoses
        || createAttributePublisher(range.mesh.instanceMatrix);
      range.publishColors = range.pulse ? createAttributePublisher(range.mesh.instanceColor) : null;
    }
    return range.mesh?.parent === scene && poolBatchDrawReady(range.mesh)
      && (!range.cast || range.mesh.castShadow) ? range.capacity : 0;
  };

  range.publish = (count) => {
    const mesh = range.mesh;
    if (!mesh) return;
    if (mesh.count !== count) mesh.userData.instanceCountChanged = true;
    mesh.count = count;
    mesh.visible = count > 0;
    if (count) {
      const stream = mesh[surfaceStream];
      if (stream) {
        if (mesh.isBatchedMesh) {
          for (let i = count; i < stream.count; i++) mesh.setVisibleAt(i, false);
          stream.count = count;
        }
        stream.publish(0, count);
      }
      range.publishMatrices(0, count);
      if (range.publishColors) range.publishColors(0, count);
    }
  };

  range.dispose = () => {
    refill = null;
    retire(range.pending);
    retire(range.mesh);
    range.mesh = range.pending = null;
    range.publishMatrices = range.publishColors = null;
    range.capacity = range.retryAt = 0;
    range.rows.length = 0;
  };
  return range;
}
const rangeAdmission = Symbol('crowdAdmission');

// ---------------------------------------------------------------------------------------------
// Rock submission pool (folded in from asteroidInstancePool.js; the one instanced rock draw).
//
// Quality-preserving asteroid submission pool.
//
// The procedural asteroid builder still owns the exact geometry, PBR material, scale, rotation,
// shadows, entity root, and all valuable-ore detail children. This pool only replaces separate
// opaque submissions with compact InstancedMesh draws: untinted common-rock bodies group into
// the five displacement-variant chunks, while every other opaque body leaf (tinted, non-common,
// optic skins) lands in a keyed bucket bound to its exact shared (geometry, material) pair —
// as do the stamped detail children (ore veins, crystal shards, prism inclusions; never the
// translucent gas hull). A kind swap (optic diamond↔spent) releases + re-registers so records
// migrate to the swapped material's bucket.
// Renderer view culling is applied before compaction, avoiding sector-wide always-visible batches.
export const ASTEROID_INSTANCE_TYPE_ID = 'ast_common_rock';
export const ASTEROID_INSTANCE_VARIANT_COUNT = 5;
const INITIAL_CAPACITY = 64;
const INSTANCE_MATRIX_BYTES = 64;
const _viewProjection = new THREE.Matrix4();
const _shadowProjection = new THREE.Matrix4();
const _viewFrustum = new THREE.Frustum();
const _shadowFrustum = new THREE.Frustum();
const _worldSphere = new THREE.Sphere();
const rockPoseStamp = Symbol('rock pose');
const rockMotionPending = Symbol('rock motion pending');
const rockPoseChanged = Symbol('rock pose changed');
let rockPosePass = 0;
// Non-serialised back pointer. Cloning a scene must never clone a bucket or
// accidentally inherit another rock's pick identity.
const rockMember = new WeakMap();

function createVariantStats(variant) {
  return { variant, registered: 0, submitted: 0, capacity: 0, uploads: 0, reuses: 0 };
}

export function createAsteroidInstancePool(scene, options = {}) {
  const variants = new Array(ASTEROID_INSTANCE_VARIANT_COUNT);
  const variantStats = new Array(ASTEROID_INSTANCE_VARIANT_COUNT);
  for (let variant = 0; variant < ASTEROID_INSTANCE_VARIANT_COUNT; variant++) {
    variants[variant] = {
      variant,
      geometry: null,
      material: null,
      mesh: null,
      dynamicBufferOwner: null,
      retiring: null,
      capacity: 0,
      reservedCapacity: 0,
      records: [],
      submittedRecords: [],
    };
    variantStats[variant] = createVariantStats(variant);
  }
  const pool = {
    scene,
    // A freshly created variant InstancedMesh carries a never-compiled instanced program. The
    // renderer's hook routes it through the admission latch so its first live draw is not a
    // synchronous link inside a presented pass.
    onMeshCreated: typeof options.onMeshCreated === 'function' ? options.onMeshCreated : null,
    onMeshRekick: typeof options.onMeshRekick === 'function' ? options.onMeshRekick : null,
    // Whether the owner can currently run the deferred depth-stage arm that restores a
    // withheld authored castShadow after the variant links. Read at mint time only.
    shadowStageGate: typeof options.shadowStageGate === 'function' ? options.shadowStageGate : null,
    variants,
    // Beyond the five fixed common-rock variant buckets, every other repeated asteroid leaf
    // (non-common bodies, tinted rocks, optic cells, and stamped detail children — veins,
    // crystal shards, prism inclusions) pools into buckets keyed by the exact shared
    // (geometry, material) object pair the factory hands it.
    keyed: new Map(),
    nextKeyedIndex: 0,
    byEntity: new Map(),
    // Detail records are 1:N per entity (`entityId#d<index>`); they stay out of byEntity so the
    // classified-record dirty check keeps comparing presentation rows to body records 1:1.
    byDetail: new Map(),
    // entityId -> Set<detailKey> index: a mass-depart evict burst used to scan the
    // whole byDetail map per released row.
    byDetailOwner: new Map(),
    appearanceQueue: new Set(),
    motionDirty: false,
    stats: {
      registered: 0,
      registeredDetails: 0,
      submitted: 0,
      visibleBatches: 0,
      matrixUploads: 0,
      matrixReuses: 0,
      matrixEvaluations: 0,
      shadowMatrixUploads: 0,
      powerOfTwoRebuilds: 0,
      reservedRosterCount: 0,
      reservedCapacityCount: 0,
      variants: variantStats,
      keyed: [],
    },
    dirty: true,
    disposed: false,
    cameraState: {
      view: createCameraState(),
      shadow: createCameraState(),
    },
  };
  pool.dispose = () => disposeAsteroidInstancePool(pool);
  return pool;
}

export function collectAsteroidInstancePoolRoots(pool) {
  if (!pool || pool.disposed || !Array.isArray(pool.variants)) return [];
  const roots = [];
  for (const bucket of allBuckets(pool)) {
    // Dormant buckets are admission subjects too: count is still zero when the opening
    // cook runs, but the first activation is a real bloom-scene draw. The leaf/pooled
    // censuses decide what is drawable; hiding them here would defer exactly the
    // SF_CommonRockInstances_v* / SF_KeyedAsteroidInstances_* links they must warm.
    if (bucket && bucket.mesh) roots.push(bucket.mesh);
    // The outgoing batch bridging a growth is still a drawing pool root.
    const retiring = bucket && bucket.retiring && bucket.retiring.mesh;
    if (retiring) roots.push(retiring);
  }
  return roots;
}

function* allBuckets(pool) {
  for (const bucket of pool.variants) yield bucket;
  for (const bucket of pool.keyed.values()) yield bucket;
}

function createKeyedBucket(key, geometry, material, castShadow, receiveShadow, logicalKey) {
  return {
    variant: -1,
    key,
    logicalKey,
    geometry,
    material,
    castShadow: castShadow !== false,
    receiveShadow: receiveShadow !== false,
    mesh: null,
    dynamicBufferOwner: null,
    // Outgoing batch kept drawing while a grown replacement clears the admission latch.
    retiring: null,
    capacity: 0,
    reservedCapacity: 0,
    records: [],
    submittedRecords: [],
    retiredOwnerCount: 0,
    stats: createVariantStats(logicalKey || key),
  };
}

function keyedBucketFor(pool, key, leaf) {
  let bucket = pool.keyed.get(key);
  if (!bucket) {
    bucket = createKeyedBucket(key, leaf.geometry, leaf.material, leaf.castShadow, leaf.receiveShadow, null);
    pool.keyed.set(key, bucket);
    pool.stats.keyed.push(bucket.stats);
  }
  return bucket;
}

function leafPoolKey(leaf) {
  const geometry = leaf && leaf.geometry;
  const material = leaf && leaf.material;
  return (geometry && material) ? `${geometry.uuid}|${material.uuid}` : null;
}

function adoptPoolLeaf(pool, entity, ownerRoot, leaf, detail) {
  const info = leaf && leaf.userData;
  if (!leaf || !info) return false;
  if (!leaf.geometry || !leaf.material || Array.isArray(leaf.material) || leaf.material.transparent) return false;

  let bucket = null;
  const isCommon = info.asteroidInstanceTypeId === ASTEROID_INSTANCE_TYPE_ID;
  if (!detail && isCommon) {
    const variant = info.asteroidInstanceVariant | 0;
    if (variant < 0 || variant >= ASTEROID_INSTANCE_VARIANT_COUNT) return false;
    bucket = pool.variants[variant];
    if (bucket.geometry && (bucket.geometry !== leaf.geometry || bucket.material !== leaf.material)) return false;
    bucket.geometry = leaf.geometry;
    bucket.material = leaf.material;
  } else {
    bucket = keyedBucketFor(pool, leafPoolKey(leaf), leaf);
  }
  ensureCapacity(pool, bucket, bucket.records.length + 1);
  if (!bucket.mesh) return false;

  // A LATER record landing in a bucket whose batch is still behind the admission latch
  // re-kicks that admission once (the renderer's rekick callback stamps flight urgency).
  // The creating registration does not — its kick is the onMeshCreated call ensureCapacity
  // just made — but a cook-warmed bucket still pending when the shell lifts, or a family
  // whose first live registration beat its ambient admission, otherwise bills every later
  // adoptee the remaining ambient FIFO wait (the rescue-rock cold-bucket blink).
  const hadRecords = bucket.records.length > 0;
  const record = { entityId: entity.id, generation: entity.occupantGeneration, ownerRoot, leaf,
    bucket, slot: -1, bridgeSlot: -1, detail: detail === true,
    appearanceQueue: pool.appearanceQueue, frost: 0, poseFrame: -1 };
  if (!detail || !ownerRoot[ROCK_APPEARANCE]) ownerRoot[ROCK_APPEARANCE] = record;
  rockMember.set(leaf, record);
  bucket.records.push(record);
  const bucketMesh = bucket.mesh;
  if (hadRecords && bucketMesh && bucketMesh.userData
      && bucketMesh.userData.pipelinesPending === true
      && bucketMesh.userData.sfPoolAdoptRekick !== true
      && typeof pool.onMeshRekick === 'function') {
    bucketMesh.userData.sfPoolAdoptRekick = true;
    try { pool.onMeshRekick(bucketMesh); } catch (_) { /* admission must never break registration */ }
  }
  if (detail === true) {
    // The pool parks leaf.visible=false for the life of the record, so a LOD-hidden detail
    // leaf keeps its "would draw" state in poolLeafVisible (hlod writes it instead of visible).
    if (info.poolLeafVisible === undefined) info.poolLeafVisible = leaf.visible !== false;
    record.detailKey = `${entity.id}#${leaf.uuid}`;
    pool.byDetail.set(record.detailKey, { bucket, record });
    let ownerKeys = pool.byDetailOwner.get(entity.id);
    if (!ownerKeys) pool.byDetailOwner.set(entity.id, ownerKeys = new Set());
    ownerKeys.add(record.detailKey);
  } else {
    pool.byEntity.set(entity.id, { bucket, record });
  }
  pool.dirty = true;
  // Defer hiding the source leaf to the sync that first submits its instance:
  // the bucket's count still excludes this record until then, so the leaf keeps
  // drawing directly across the adoption frame instead of blinking for the
  // presents between adoption and the next submission pass (the promotion-window
  // poolNotSubmitted blink, 2026-10-18 asteroid-appear probe). syncPoolBucket
  // re-hides every adopted leaf each pass before writing matrices.
  info.asteroidInstanceAdopted = true;
  return true;
}

export function registerAsteroidBaseLeaf(pool, entity, ownerRoot) {
  if (!pool || pool.disposed || !entity || !ownerRoot || entity.type !== 'asteroid') return false;
  const leaf = ownerRoot.userData && ownerRoot.userData.asteroidInstanceBody;
  const old = pool.byEntity.get(entity.id)?.record;
  if (old && (old.ownerRoot !== ownerRoot || old.generation !== entity.occupantGeneration || old.leaf !== leaf)) {
    releaseAsteroidInstancesForEntity(pool, entity.id, old.ownerRoot);
    if (old.ownerRoot === ownerRoot && old.generation !== entity.occupantGeneration) {
      setRockHitFlash(ownerRoot, 0);
      if (ownerRoot.userData.powerPlowRim) markPlowRim(ownerRoot, 0);
    }
  }
  const info = leaf && leaf.userData;
  if (!leaf || !info) return false;

  let adopted = false;
  if (!pool.byEntity.has(entity.id)) {
    adopted = adoptPoolLeaf(pool, entity, ownerRoot, leaf, false);
  }
  // Stamped detail children share geometry+material across every rock of their kind — each
  // pools into its own keyed chunk under an `entityId#leafUuid` detail record.
  if (typeof ownerRoot.traverse === 'function') {
    ownerRoot.traverse((child) => {
      const ud = child && child.userData;
      if (!ud || ud.asteroidInstanceDetail !== true || ud.asteroidInstanceAdopted === true) return;
      // A retired-bucket direct-draw fallback clears the adopted flag but keeps the record —
      // re-registration must not duplicate it.
      if (pool.byDetail.has(`${entity.id}#${child.uuid}`)) return;
      adoptPoolLeaf(pool, entity, ownerRoot, child, true);
    });
  }
  return adopted;
}

export function isBorrowedAsteroidInstanceResource(object) {
  const userData = object && object.userData;
  return !!(userData && (
    userData.borrowedGeometryMaterial
    || userData.asteroidInstancePool
    || userData.asteroidInstanceTypeId
    || userData.asteroidInstanceAdopted
    || userData.asteroidInstanceDetail
  ));
}

function releasePoolRecord(pool, bucket, record) {
  unbindAppearance(record);
  const index = bucket.records.indexOf(record);
  if (index >= 0) bucket.records.splice(index, 1);
  const bridge = bucket.retiring;
  if (bridge?.submittedRecords.delete(record)) {
    const slot = record.bridgeSlot;
    const last = bridge.instanceRecords.length - 1;
    if (slot < last) {
      bridge.instanceRecords[slot] = bridge.instanceRecords[last];
      bridge.instanceRecords[slot].bridgeSlot = slot;
      // The growth bridge is still drawn. Move the same owner's pose AND
      // appearance together when its predecessor releases a slot.
      for (let i = 0; i < 2; i++) {
        const attribute = i ? bridge.mesh.instanceColor : bridge.mesh.instanceMatrix;
        const stride = attribute.itemSize;
        attribute.array.copyWithin(slot * stride, last * stride, (last + 1) * stride);
        if (bridge.owner) markDynamicBufferItems(bridge.owner, i, slot);
        else attribute.needsUpdate = true;
      }
    }
    bridge.instanceRecords.pop();
    if (bridge.owner) commitDynamicBufferOwner(bridge.owner, last);
    else bridge.mesh.count = last;
    if (last === 0) bridge.mesh.visible = false;
  }
  const leaf = record.leaf;
  if (leaf) {
    rockMember.delete(leaf);
    const ud = leaf.userData;
    if (record.detail === true) {
      leaf.visible = !ud || ud.poolLeafVisible !== false;
      if (ud) delete ud.poolLeafVisible;
    } else {
      leaf.visible = true;
    }
    if (ud) ud.asteroidInstanceAdopted = false;
  }
  pool.dirty = true;
}

function unbindAppearance(record) {
  if (record.ownerRoot[ROCK_APPEARANCE] !== record) return;
  record.appearanceQueue.delete(record);
  delete record.ownerRoot[ROCK_APPEARANCE];
}

export function releaseAsteroidInstancesForEntity(pool, entityId, ownerRoot = null) {
  if (!pool || pool.disposed) return false;
  let released = false;
  const owned = pool.byEntity.get(entityId);
  if (owned && (!ownerRoot || owned.record.ownerRoot === ownerRoot)) {
    releasePoolRecord(pool, owned.bucket, owned.record);
    pool.byEntity.delete(entityId);
    released = true;
  }
  const ownedKeys = pool.byDetailOwner.get(entityId);
  if (ownedKeys) {
    for (const key of ownedKeys) {
      const ownedDetail = pool.byDetail.get(key);
      if (!ownedDetail || (ownerRoot && ownedDetail.record.ownerRoot !== ownerRoot)) continue;
      ownedKeys.delete(key);
      releasePoolRecord(pool, ownedDetail.bucket, ownedDetail.record);
      pool.byDetail.delete(key);
      released = true;
    }
    if (!ownerRoot || ownedKeys.size === 0) pool.byDetailOwner.delete(entityId);
  }
  return released;
}

/**
 * Move one entity's pool membership onto a reissued id. Same-sector save restores keep GPU
 * meshes while assigning fresh entity ids; the renderer rekeys its `_meshes` map and must rekey
 * this record with it — otherwise the adopted leaf's record is stranded under a dead id: every
 * release misses, the record keeps pinning ownerRoot+leaf, and the classified-record dirty check
 * misses every frame (forcing a full matrix reclassify). Only the entity id changes — the record
 * keeps the exact ownerRoot/leaf slot it already owns in its bucket.
 */
export function rekeyAsteroidInstanceEntity(pool, oldId, newId) {
  if (!pool || pool.disposed || oldId == null || newId == null || oldId === newId) return false;
  const owned = pool.byEntity.get(oldId);
  if (!owned) return false;
  pool.byEntity.delete(oldId);
  if (pool.byEntity.has(newId)) {
    // The new id already owns a different leaf's record — this one can never be reached through
    // its entity again. Splice it out like a release so it cannot pin its mesh tree forever,
    // and drop the orphaned entity's detail records alongside it.
    releasePoolRecord(pool, owned.bucket, owned.record);
    releaseEntityDetailRecords(pool, oldId);
    return false;
  }
  owned.record.entityId = newId;
  owned.record.poseFrame = -1;
  pool.byEntity.set(newId, owned);
  // Detail records ride the same entity id under their `oldId#leaf` composite keys.
  const ownedKeys = pool.byDetailOwner.get(oldId);
  if (ownedKeys) {
    pool.byDetailOwner.delete(oldId);
    let newKeys = pool.byDetailOwner.get(newId);
    if (!newKeys) pool.byDetailOwner.set(newId, newKeys = new Set());
    for (const key of ownedKeys) {
      const ownedDetail = pool.byDetail.get(key);
      if (!ownedDetail) continue;
      pool.byDetail.delete(key);
      ownedDetail.record.entityId = newId;
      ownedDetail.record.detailKey = `${newId}#${ownedDetail.record.leaf && ownedDetail.record.leaf.uuid}`;
      pool.byDetail.set(ownedDetail.record.detailKey, ownedDetail);
      newKeys.add(ownedDetail.record.detailKey);
    }
  }
  pool.dirty = true;
  return true;
}

function releaseEntityDetailRecords(pool, entityId) {
  const ownedKeys = pool.byDetailOwner.get(entityId);
  if (!ownedKeys) return;
  pool.byDetailOwner.delete(entityId);
  for (const key of ownedKeys) {
    const ownedDetail = pool.byDetail.get(key);
    if (!ownedDetail) continue;
    releasePoolRecord(pool, ownedDetail.bucket, ownedDetail.record);
    pool.byDetail.delete(key);
  }
}

export function invalidateAsteroidInstancePool(pool) {
  if (pool && !pool.disposed) pool.dirty = true;
}

export function submitAsteroidPose(pool, body, pose) {
  if (!composePoseOffset(body, pose)) return false;
  if (body.userData?.asteroidInstanceAdopted === true && pool) {
    const record = rockMember.get(body);
    if (record) {
      record.ownerRoot[rockMotionPending] = true;
      pool.motionDirty = true;
    } else invalidateAsteroidInstancePool(pool);
  }
  return true;
}

// Admission can change between presents with no camera or record mutation.
export function invalidateAsteroidInstanceAdmission(pool, mesh) {
  const data = mesh?.userData;
  if (!pool || pool.disposed || !data?.asteroidInstancePool || mesh.parent !== pool.scene) return false;
  const bucket = data.asteroidInstanceBucket || pool.variants[data.asteroidInstanceVariant | 0];
  if (bucket?.mesh !== mesh || bucket.records.length === 0) return false;
  pool.dirty = true;
  return true;
}

// Origin rebase companion: every stored instanceMatrix is frame-local, so a
// quantum crossing shifts each stored translation by (dx,dz) — elements 12/14
// of each column-major 4x4. Translating the stored bytes plus one upload per
// bucket replaces the full updateWorldMatrix re-eval + per-record compare the
// invalidate path pays on the next sync; subsequent syncs then compare equal
// and write nothing.
export function translateAsteroidInstancePool(pool, dx, dz) {
  if (!pool || pool.disposed || (!dx && !dz)) return;
  for (const bucket of allBuckets(pool)) {
    translateRockBatch(bucket.mesh, bucket.dynamicBufferOwner, dx, dz);
    const bridge = bucket.retiring;
    if (bridge) translateRockBatch(bridge.mesh, bridge.owner, dx, dz);
  }
}

function translateRockBatch(mesh, owner, dx, dz) {
  if (!mesh?.count || !mesh.instanceMatrix) return;
  const array = mesh.instanceMatrix.array;
  for (let offset = 0; offset < mesh.count * MAT; offset += MAT) {
    array[offset + 12] += dx;
    array[offset + 14] += dz;
  }
  if (owner) {
    markDynamicBufferItems(owner, 0, 0, mesh.count);
    commitDynamicBufferOwner(owner, mesh.count);
  } else mesh.instanceMatrix.needsUpdate = true;
}

/**
 * Pre-size variant buckets so later registrations never trigger a capacity rebuild — a rebuild
 * allocates a fresh instanceMatrix buffer (a bufferData a fight would otherwise pay mid-round).
 * The reserve is remembered even when the bucket has no mesh yet, so the first create is born
 * at the roster size. Instance-matrix bytes (64 per slot) stay inside the residency ceiling.
 * @param {object} pool
 * @param {Array<number>} requiredByVariant - total records each variant may ever hold
 * @param {{rosterCount?: number, byteCeiling?: number}} [options]
 */
export function reserveAsteroidInstanceCapacity(pool, requiredByVariant, options = {}) {
  if (!pool || pool.disposed || !Array.isArray(requiredByVariant)) return false;
  const ceiling = Number(options.byteCeiling) > 0 ? Number(options.byteCeiling) : Number.POSITIVE_INFINITY;
  let byteBudget = ceiling;
  const rosterCount = Math.max(0, Math.trunc(Number(options.rosterCount) || 0));
  if (pool.stats) pool.stats.reservedRosterCount = rosterCount;
  let reservedCapacity = 0;
  let reserved = false;
  for (let variant = 0; variant < pool.variants.length; variant++) {
    const required = Math.max(0, Math.trunc(Number(requiredByVariant[variant]) || 0));
    if (required <= 0) continue;
    const bucket = pool.variants[variant];
    if (!bucket) continue;
    const affordable = Math.floor(byteBudget / INSTANCE_MATRIX_BYTES);
    const capped = Math.min(required, Math.max(0, affordable));
    if (capped <= 0) continue;
    bucket.reservedCapacity = Math.max(bucket.reservedCapacity | 0, capped);
    reservedCapacity += bucket.reservedCapacity;
    byteBudget -= capped * INSTANCE_MATRIX_BYTES;
    if (bucket.mesh && bucket.capacity < bucket.reservedCapacity) {
      ensureCapacity(pool, bucket, bucket.reservedCapacity);
    }
    reserved = true;
  }
  if (pool.stats) pool.stats.reservedCapacityCount = reservedCapacity;
  return reserved;
}

/**
 * Create (or rebind while empty) each variant's InstancedMesh chunk before flight. A chunk can
 * otherwise only appear on the first live registration of that variant — inside a presented
 * frame — where its fresh instanced program links and its buffers upload mid-round. Warming
 * behind the loading shell publishes the chunk so the first real rock of each variant is only a
 * matrix write.
 * @param {object} pool
 * @param {Array<{variant:number, geometry:object, material:object}>} resources - shared leaf
 *   geometry/material per variant (the exact objects registerAsteroidBaseLeaf binds)
 * @param {Array<number>} [requiredByVariant] - optional per-variant capacity floor (the cook's
 *   field census). A chunk created or rebound here must not come up short of it, and a rebind
 *   must never shrink a bucket the reserve pass already sized — either mistake hands the
 *   power-of-two rebuild (a fresh instanceMatrix bufferData) back to a live registration.
 */
export function warmAsteroidInstanceVariants(pool, resources, requiredByVariant) {
  if (!pool || pool.disposed || !Array.isArray(resources)) return 0;
  let warmed = 0;
  for (const res of resources) {
    const variant = res && (res.variant | 0);
    const bucket = variant >= 0 && variant < pool.variants.length ? pool.variants[variant] : null;
    if (!bucket || !res.geometry || !res.material) continue;
    // A live bucket's bound resources are authoritative — records already draw through the
    // chunk built from them. Only an empty bucket may rebind (e.g. a warm landed before the
    // rock surface library decoded and the leaf material was re-skinned in place). Exception:
    // a bucket that bound a BARE rock material before the library decoded must follow the
    // reskin even with records — upgradeBareRockMaterials already rebound every registered
    // leaf's material object to this exact resource, so the bucket reference is the stale one.
    // Without it the chunk keeps drawing the mapless variant and its depth program links cold
    // the first time the shadow camera covers a pooled rock in flight (Asteroid_368 NOVEL).
    const boundBare = bucket.material && bucket.material.userData
      && bucket.material.userData.spacefaceBareRock;
    if (bucket.records.length > 0 && !(boundBare && bucket.geometry === res.geometry)) continue;
    if (bucket.mesh && bucket.geometry === res.geometry && bucket.material === res.material) continue;
    bucket.geometry = res.geometry;
    // Decoded mapped materials may replace a live bare-material batch during the existing
    // cook. Patch this exact material before that cook admits its mapped shader variant.
    installPlowRimMaterial(res.material);
    bucket.material = res.material;
    if (bucket.records.length > 0) {
      // Live chunk: swap the material in place — the instanceMatrix buffer and committed
      // record slots are untouched, so no rebuild or fresh bufferData is needed.
      if (bucket.mesh) bucket.mesh.material = res.material;
      warmed += 1;
      continue;
    }
    // Create/rebind at the larger of the bucket's current capacity and the field census —
    // never below either: a bare 1 would shrink a reserved (or previously grown) empty bucket
    // back to the 64 default and return its next growth rebuild to a mid-round registration.
    const censusFloor = Array.isArray(requiredByVariant)
      ? Math.max(0, Math.trunc(Number(requiredByVariant[variant]) || 0)) : 0;
    ensureCapacity(pool, bucket, Math.max(1, bucket.capacity | 0, censusFloor), bucket.mesh != null);
    if (bucket.mesh) warmed += 1;
  }
  return warmed;
}

/**
 * Adoptable-leaf census feeding warmAsteroidInstanceKeys: walk each root for its body leaf
 * (root.userData.asteroidInstanceBody) and stamped detail children — the same leaves
 * registerAsteroidBaseLeaf would adopt — and return one warm resource per unique
 * (geometry, material) pair. Prepared authored roots and held live builds carry decoded
 * asteroid leaves outside asteroidPoolWarmResources' procedural table; pre-publishing a
 * chunk per pair keeps the first live registration from minting an instanced program
 * inside the fight (the +28 s keyed-bucket link).
 */
export function collectAsteroidInstancePoolLeafResources(roots) {
  const resources = [];
  const seen = new Set();
  const push = (leaf) => {
    const geometry = leaf && leaf.geometry;
    const material = leaf && leaf.material;
    // Mirrors adoptPoolLeaf's poolable gate: no multi-material or transparent leaves.
    if (!geometry || !material || Array.isArray(material) || material.transparent) return;
    const key = `${geometry.uuid}|${material.uuid}`;
    if (seen.has(key)) return;
    seen.add(key);
    resources.push({
      key, geometry, material,
      castShadow: leaf.castShadow,
      receiveShadow: leaf.receiveShadow,
    });
  };
  for (const root of Array.isArray(roots) ? roots : [roots]) {
    if (!root) continue;
    push(root.userData && root.userData.asteroidInstanceBody);
    if (typeof root.traverse === 'function') {
      root.traverse((child) => {
        const ud = child && child.userData;
        if (ud && ud.asteroidInstanceDetail === true) push(child);
      });
    }
  }
  return resources;
}

/**
 * Keyed-bucket counterpart of warmAsteroidInstanceVariants: publish one InstancedMesh per
 * shared (geometry, material) pair a non-common body or stamped detail child can register
 * with — valuable-ore bodies, optic cell skins, veins, crystal shards and prism inclusions —
 * so their chunk and its instanced program exist before the first live registration rather
 * than linking inside a presented frame.
 * @param {object} pool
 * @param {Array<{key:string, geometry:object, material:object, castShadow?:boolean, receiveShadow?:boolean}>} resources
 * @param {Map<string, number>} [requiredByKey] - optional per-logical-key capacity floor
 */
export function warmAsteroidInstanceKeys(pool, resources, requiredByKey) {
  if (!pool || pool.disposed || !Array.isArray(resources)) return 0;
  let warmed = 0;
  for (const res of resources) {
    if (!res || !res.geometry || !res.material) continue;
    const key = `${res.geometry.uuid}|${res.material.uuid}`;
    const logical = res.key || key;
    const floor = requiredByKey
      ? Math.max(0, Math.trunc(Number(typeof requiredByKey.get === 'function' ? requiredByKey.get(logical) : requiredByKey[logical]) || 0))
      : 0;
    let bucket = pool.keyed.get(key);
    if (!bucket) {
      bucket = createKeyedBucket(key, res.geometry, res.material, res.castShadow, res.receiveShadow, res.key || key);
      pool.keyed.set(key, bucket);
      pool.stats.keyed.push(bucket.stats);
    } else if (bucket.mesh && bucket.capacity >= Math.max(1, floor)) {
      // Bound resources are authoritative — an identical re-warm is a no-op, not a rebuild.
      continue;
    }
    ensureCapacity(pool, bucket, Math.max(1, bucket.capacity | 0, floor), bucket.mesh != null);
    if (bucket.mesh) warmed += 1;
  }
  return warmed;
}

export function syncAsteroidInstancePool(pool, options = {}) {
  if (!pool || pool.disposed) return null;
  if (!pool.cameraState) return null;
  const classifiedRecords = Array.isArray(options.records) ? options.records : null;
  const viewCameraDirty = cameraStateChanged(options.camera, pool.cameraState.view);
  const shadowCameraDirty = cameraStateChanged(options.shadowCamera, pool.cameraState.shadow);
  const cameraDirty = viewCameraDirty || shadowCameraDirty;
  const classifiedDirty = options.recordsDirty === true
    ? true
    : options.recordsDirty === false
      ? false
      : classifiedRecords
        ? hasDirtyClassifiedRecord(classifiedRecords, pool)
        : true;
  // Moving either camera changes membership, never the rocks' world transforms.
  pool._reuseRockWorld = !pool.dirty && !classifiedDirty;
  const retainMembership = pool._reuseRockWorld && !cameraDirty;
  const canReuseStaticSubmission = retainMembership && !pool.motionDirty && !options.poseDirty;
  const stats = pool.stats;
  stats.registered = pool.byEntity.size;
  stats.registeredDetails = pool.byDetail.size;
  stats.matrixUploads = 0;
  stats.matrixReuses = 0;
  stats.matrixEvaluations = 0;
  stats.shadowMatrixUploads = 0;

  if (canReuseStaticSubmission) {
    if (pool.appearanceQueue.size) flushRockAppearance(pool);
    stats.matrixReuses = stats.visibleBatches;
    for (let variant = 0; variant < pool.variants.length; variant++) {
      const variantStats = stats.variants[variant];
      variantStats.uploads = 0;
      variantStats.reuses = variantStats.submitted > 0 ? 1 : 0;
    }
    for (const bucketStats of stats.keyed) {
      bucketStats.uploads = 0;
      bucketStats.reuses = bucketStats.submitted > 0 ? 1 : 0;
    }
    return stats;
  }

  // During growth the outgoing slots still draw until the replacement links.
  if (pool.appearanceQueue.size && pool.dirty) flushRockAppearance(pool, true);
  // The render table feeds the rock poses (presented()); the pool writes the root pose itself.
  pool._presentedFeed = typeof options.presented === 'function' && options.origin ? options : null;
  pool._retainMembership = retainMembership;
  const viewFrustumReady = prepareFrustum(options.camera, _viewProjection, _viewFrustum);
  const shadowFrustumReady = prepareFrustum(options.shadowCamera, _shadowProjection, _shadowFrustum);
  rockPosePass++;
  stats.submitted = 0;
  stats.visibleBatches = 0;

  let retiring = false;
  for (let variant = 0; variant < pool.variants.length; variant++) {
    const bucket = pool.variants[variant];
    syncPoolBucket(pool, bucket, stats.variants[variant], viewFrustumReady, shadowFrustumReady);
    if (settleRetiringBucketMesh(pool, bucket)) retiring = true;
  }
  for (const bucket of pool.keyed.values()) {
    syncPoolBucket(pool, bucket, bucket.stats, viewFrustumReady, shadowFrustumReady);
    if (settleRetiringBucketMesh(pool, bucket)) retiring = true;
  }
  // A bucket bridging a growth stays off the static fast path so the settle check runs each
  // sync; the outgoing batch is released the frame its replacement clears the admission latch.
  pool.dirty = retiring;
  pool.motionDirty = false;
  pool.appearanceQueue.clear();
  return stats;
}

// Longest an outgoing batch may bridge a pending replacement. The latch normally clears in a
// few presents; this only bounds a replacement whose admission never settles.
const RETIRING_BATCH_MAX_SYNCS = 300;

function poolBatchDrawReady(mesh) {
  const data = mesh && mesh.userData;
  if (!mesh || !data || data.pipelinesPending === true) return false;
  // The admission latch clears even on a failed compile/touch path. Only the accepted-admission
  // receipt proves the instanced batch can be submitted; without it source leaves must keep drawing.
  if (data.sfPoolAdmissionLatched === true && data.sfAdmittedOnce !== true) return false;
  return true;
}

/**
 * Release a bucket's outgoing batch once its replacement is drawable (pipelinesPending cleared by
 * the admission latch and the accepted-admission receipt stamped) or the bridge has run its course.
 * Returns true while still bridging.
 */
function settleRetiringBucketMesh(pool, bucket) {
  const retiring = bucket.retiring;
  if (!retiring) return false;
  const next = bucket.mesh;
  const nextPending = !poolBatchDrawReady(next);
  retiring.frames += 1;
  // Hold the bridge only while an admission is actually in flight. A latch that cleared
  // without the accepted-admission receipt has nothing left to wait for.
  const nextLatched = next?.userData?.pipelinesPending === true;
  if (nextPending && nextLatched && retiring.frames < RETIRING_BATCH_MAX_SYNCS) return true;
  // Cap hit with the replacement still latched: releasing blind lands the
  // family-wide blink exactly when the admission lane is wedged — the defect
  // this bridge exists to prevent. Re-kick the admission once (the lane
  // dedupes a live request) and run one more window; a lane that truly never
  // settles still releases at the second cap.
  if (nextPending && retiring.rekick !== true && typeof pool.onMeshCreated === 'function') {
    retiring.rekick = true;
    retiring.frames = 0;
    try { pool.onMeshCreated(next); } catch (_) { /* admission must never break the sync pass */ }
    return true;
  }
  bucket.retiring = null;
  disposeOwnedInstanceMesh(retiring.mesh, retiring.owner, pool.scene);
  if (nextPending && next) {
    // Same-sync handoff to the source leaves: the bridge is gone and the replacement cannot draw.
    drawPendingBucketLeaves(bucket);
    next.visible = false;
    bucket.submittedRecords.length = 0;
  }
  return false;
}

// The pool is the one owner of a rock root's x, z and heading once the render table has posed it:
// the presentation pass never writes a pool rock's root, and the pose is read here, at the drawn
// moment, from presented(). A rock with no table row yet keeps the ordinary mesh pose.
const _rockPose = { x: 0, z: 0, rot: 0 };
const _rockBlend = { x: 0, z: 0, yaw: 0 };

/**
 * Where the render table draws a pool rock, in frame-local units, or null when the pool does not own
 * its pose (not registered, or no table row). The presentation pass classifies view and band from this,
 * not from the root transform, so a hidden rock wakes when its table pose enters view.
 */
export function readAsteroidTablePosition(pool, presented, origin, entityId, y, out, frame) {
  if (!pool || pool.disposed || typeof presented !== 'function' || !origin) return null;
  const record = pool.byEntity.get(entityId)?.record;
  if (!record && !pool.byDetailOwner.has(entityId)) return null;
  const pose = presented(entityId, _rockPose);
  if (!pose) return null;
  // Store the raw sample on the existing member for this one frame. Classification
  // already resolved the displayed pose. Submission applies the current origin.
  if (record && frame > 0) {
    record.poseFrame = frame;
    record.x = pose.x; record.z = pose.z; record.rot = pose.rot;
  }
  out.set(pose.x - (Number.isFinite(origin.x) ? origin.x : 0), y, pose.z - (Number.isFinite(origin.z) ? origin.z : 0));
  return out;
}

function poseRootFromTable(feed, record) {
  if (!feed) return false;
  const {entityId, ownerRoot: root} = record;
  const primary = record.detail ? root[ROCK_APPEARANCE] : record;
  const pose = feed.poseFrame > 0 && primary?.poseFrame === feed.poseFrame
    ? primary : feed.presented(entityId, _rockPose);
  if (!pose) return false;
  const origin = feed.origin;
  let gx = pose.x;
  let gz = pose.z;
  let yaw = -pose.rot;
  // The same correction heal the ordinary pose path ran: a snapshot correction slides, never snaps.
  if (typeof feed.blend === 'function') {
    const healed = feed.blend(entityId, gx, gz, yaw, _rockBlend);
    if (healed) { gx = healed.x; gz = healed.z; yaw = healed.yaw; }
  }
  const x = gx - (Number.isFinite(origin.x) ? origin.x : 0);
  const z = gz - (Number.isFinite(origin.z) ? origin.z : 0);
  if (root.position.x !== x || root.position.z !== z || root.rotation.y !== yaw) {
    root.position.x = x;
    root.position.z = z;
    root.rotation.y = yaw;
    if (root.matrixAutoUpdate === false) root.updateMatrix();
    return true;
  }
  return false;
}

// A bucket that is not drawing instanced still draws its source leaves under their roots, so the pool
// poses every root of the bucket from the table (the presentation pass leaves pool rocks alone).
function poseBucketRootsFromTable(pool, bucket) {
  const feed = pool._presentedFeed;
  if (!feed) return;
  for (let i = 0; i < bucket.records.length; i++) {
    const record = bucket.records[i];
    const root = record.ownerRoot;
    if (root && poseRootFromTable(feed, record)) root[rockMotionPending] = true;
  }
}

// The existing instance color carries three independent signals. Negative
// green/blue distinguish effects from authored pigment, with white neutral.
function writeRockAppearance(mesh, owner, slot, record) {
  const colors = mesh.instanceColor;
  if (!colors) return false;
  const root = record.ownerRoot;
  const strength = Number(root.userData.powerPlowRim) || 0;
  const red = Math.fround(1 + strength);
  const flash = root.userData.rockHitFlash;
  const green = flash > 0 ? Math.fround(-1 - flash) : 1;
  const frost = record.detail ? root[ROCK_APPEARANCE]?.frost : record.frost;
  const blue = frost > 0 && mesh.material.userData.powerPlowRimInstalled ? Math.fround(-1 - frost) : 1;
  if (colors.getX(slot) === red && colors.getY(slot) === green && colors.getZ(slot) === blue) return false;
  markDynamicBufferItems(owner, 1, slot);
  colors.setXYZ(slot, red, green, blue);
  if (!owner) colors.needsUpdate = true;
  return true;
}

function updateDrawnAppearance(record, bridgeOnly) {
  const { bucket, slot, bridgeSlot } = record;
  const bridge = bucket.retiring;
  if (bridge && bridge.instanceRecords[bridgeSlot] === record) {
    if (writeRockAppearance(bridge.mesh, bridge.owner, bridgeSlot, record) && bridge.owner) {
      commitDynamicBufferOwner(bridge.owner, bridge.mesh.count);
    }
  } else if (!bridgeOnly && bucket.submittedRecords[slot] === record) {
    const owner = bucket.dynamicBufferOwner;
    if (writeRockAppearance(bucket.mesh, owner, slot, record) && owner) {
      commitDynamicBufferOwner(owner, bucket.mesh.count);
    }
  }
}

function flushRockAppearance(pool, bridgeOnly = false) {
  for (const record of pool.appearanceQueue) {
    if (!record.detail) updateDrawnAppearance(record, bridgeOnly);
    const keys = pool.byDetailOwner.get(record.entityId);
    if (keys) for (const key of keys) updateDrawnAppearance(pool.byDetail.get(key).record, bridgeOnly);
  }
  pool.appearanceQueue.clear();
}

function syncPoolBucket(pool, bucket, variantStats, viewFrustumReady, shadowFrustumReady) {
  const stats = pool.stats;
  variantStats.registered = bucket.records.length;
  variantStats.submitted = 0;
  variantStats.capacity = bucket.capacity;
  variantStats.uploads = 0;
  variantStats.reuses = 0;
  if (!bucket.mesh) { poseBucketRootsFromTable(pool, bucket); return; }

  // A batch still behind the admission latch cannot draw its records — the
  // instanced variant is linking. With no retiring batch bridging them either,
  // keep the source leaves drawing directly: hiding an adopted leaf for a chunk
  // that issues no GL call is the first-of-family cold-bucket blink (the rescue
  // rock's 106 ms programUnready window, 2026-10-19 probe). Submission and the
  // leaf hide stay one pass — the first sync after the latch clears writes
  // matrices and re-hides every leaf, so the handoff stays blinkless. A leaf
  // whose own program is still cold is hidden by the unready walk exactly as an
  // unadopted leaf would be, so this never widens a miss.
  const replacementPending = !poolBatchDrawReady(bucket.mesh);
  const bridgedRecords = replacementPending ? bucket.retiring?.submittedRecords : null;
  if (replacementPending && !bucket.retiring) {
    poseBucketRootsFromTable(pool, bucket);
    drawPendingBucketLeaves(bucket);
    bucket.mesh.visible = false;
    bucket.submittedRecords.length = 0;
    return;
  }

  let submitted = 0;
  let matrixDirty = false;
  let shadowDirty = false;
  if (bucket.dynamicBufferOwner && bucket.dynamicBufferOwner.invalid
    && !recoverRetiredBucket(pool, bucket, variantStats)) {
    // Out of rebuilds: the rocks still exist, so they are drawn one by one. Never nothing.
    poseBucketRootsFromTable(pool, bucket);
    drawBucketLeavesDirectly(bucket);
    variantStats.submitted = 0;
    return;
  }
  const matrixArray = bucket.mesh.instanceMatrix.array;
  const retained = pool._retainMembership;
  const dynamicBufferOwner = bucket.dynamicBufferOwner;
  assertDynamicBufferOwnerWritable(dynamicBufferOwner);
  for (let index = 0; index < bucket.records.length; index++) {
    const record = bucket.records[index];
    const root = record.ownerRoot;
    const leaf = record.leaf;
    if (!root || !leaf) continue;
    const previous = record.slot;
    record.slot = -1;
    // The old batch covers only the records in its last published matrices.
    // Keep newcomers and previously culled records on the ordinary leaf draw path.
    leaf.visible = !!bridgedRecords && !bridgedRecords.has(record)
      && (record.detail !== true || leaf.userData?.poolLeafVisible !== false);
    // A LOD-hidden detail leaf (hlod parks it via poolLeafVisible, not visible) submits
    // nothing while the hide holds.
    if (record.detail === true && leaf.userData && leaf.userData.poolLeafVisible === false) continue;
    if (!root.parent || root.visible === false) continue;
    // Per-record leaf.updateWorldMatrix(true, false) re-walks the whole ancestor chain for every
    // record — updateWorldMatrix has no dirty gate. One refresh per root covers its leaves too.
    if (root[rockPoseStamp] !== rockPosePass) {
      const moved = poseRootFromTable(pool._presentedFeed, record);
      root[rockPoseChanged] = moved || root[rockMotionPending] || !pool._reuseRockWorld
        || root[rockPoseStamp] !== rockPosePass - 1;
      root[rockPoseStamp] = rockPosePass;
      root[rockMotionPending] = false;
      if (root[rockPoseChanged]) root.updateWorldMatrix(true, true);
    }
    const sameSlot = !root[rockPoseChanged] && previous === submitted
      && bucket.submittedRecords[submitted] === record;
    if (retained && !root[rockPoseChanged] && previous < 0) continue;
    // With no live shadow ortho the upload cannot move a readable texel anyway, so records
    // stay shadow-relevant whenever the shadow frustum was not tested.
    let recordInShadow = true;
    const classify = !retained || !sameSlot;
    if (classify && (viewFrustumReady || shadowFrustumReady)) {
      const geometry = leaf.geometry;
      if (!geometry || !geometry.attributes || !geometry.attributes.position) continue;
      if (!geometry.boundingSphere) geometry.computeBoundingSphere();
      if (!geometry.boundingSphere) continue;
      const localSphere = geometry.boundingSphere;
      _worldSphere.center.copy(localSphere.center).applyMatrix4(leaf.matrixWorld);
      _worldSphere.radius = localSphere.radius * leaf.matrixWorld.getMaxScaleOnAxis();
      const inView = viewFrustumReady && _viewFrustum.intersectsSphere(_worldSphere);
      const inShadow = shadowFrustumReady && _shadowFrustum.intersectsSphere(_worldSphere);
      if (!inView && !inShadow) continue;
      recordInShadow = !shadowFrustumReady || inShadow;
    } else if (classify && root.userData.asteroidInstanceViewCulled) {
      continue;
    }
    if (classify) stats.matrixEvaluations++;
    // A pan still tests both frusta. Only a moved rock or a compacted slot
    // needs a fresh transform and colour in the upload buffer.
    if (sameSlot) {
      if (pool.appearanceQueue.size && pool.appearanceQueue.has(root[ROCK_APPEARANCE])) {
        writeRockAppearance(bucket.mesh, dynamicBufferOwner, submitted, record);
      }
      record.slot = submitted++;
      continue;
    }
    const elements = leaf.matrixWorld.elements;
    const offset = submitted * 16;
    let slotDirty = false;
    for (let component = 0; component < 16; component++) {
      const value = Math.fround(elements[component]);
      if (matrixArray[offset + component] !== value) {
        if (!slotDirty) {
          markDynamicBufferItems(dynamicBufferOwner, 0, submitted);
          slotDirty = true;
          matrixDirty = true;
          if (recordInShadow) shadowDirty = true;
        }
        matrixArray[offset + component] = value;
      }
    }
    writeRockAppearance(bucket.mesh, dynamicBufferOwner, submitted, record);
    record.slot = submitted;
    bucket.submittedRecords[submitted] = record;
    submitted++;
  }


  const countChanged = bucket.mesh.count !== submitted;
  if (dynamicBufferOwner) commitDynamicBufferOwner(dynamicBufferOwner, submitted);
  else bucket.mesh.count = submitted;
  bucket.mesh.visible = submitted > 0
    && (!replacementPending || bucket.mesh.userData?.pipelinesPending === true);
  const uploadDirty = matrixDirty || (!dynamicBufferOwner && countChanged);
  if (uploadDirty) {
    if (!dynamicBufferOwner) bucket.mesh.instanceMatrix.needsUpdate = true;
    stats.matrixUploads++;
    variantStats.uploads++;
    if (shadowDirty) stats.shadowMatrixUploads++;
  } else if (submitted > 0) {
    stats.matrixReuses++;
    variantStats.reuses++;
  }
  variantStats.submitted = submitted;
  stats.submitted += submitted;
  if (submitted > 0) stats.visibleBatches++;
  bucket.submittedRecords.length = submitted;
}

export function resolveAsteroidInstanceEntityId(pool, object, instanceId) {
  if (!pool || pool.disposed || !object || !object.userData || !object.userData.asteroidInstancePool) return null;
  const bucket = object.userData.asteroidInstanceBucket
    || pool.variants[object.userData.asteroidInstanceVariant | 0];
  if (!bucket || !Number.isInteger(instanceId) || instanceId < 0) return null;
  const record = bucket.retiring?.mesh === object ? bucket.retiring.instanceRecords[instanceId]
    : bucket.mesh === object ? bucket.submittedRecords[instanceId] : null;
  if (!record) return null;
  const owned = record.detail ? pool.byDetail.get(record.detailKey) : pool.byEntity.get(record.entityId);
  return owned?.record === record ? record.entityId : null;
}

// Use the exact pose the player can see, including the outgoing draw during
// growth. A slot is only valid while its reverse mapping still names this life.
// undefined means an ordinary leaf. null means an owned but absent draw.
export function readAsteroidDraw(leaf, out) {
  const record = rockMember.get(leaf);
  if (!record) return undefined;
  if (leaf.visible !== false) {
    out.copy(leaf.matrixWorld);
    return record;
  }
  const { bucket, slot, bridgeSlot } = record;
  const bridge = bucket.retiring;
  const bridged = bridge && bridge.instanceRecords[bridgeSlot] === record;
  if (!bridged && bucket.submittedRecords[slot] !== record) return null;
  const mesh = bridged ? bridge.mesh : bucket.mesh;
  if (!mesh?.visible || !mesh.parent || !poolBatchDrawReady(mesh)) return null;
  mesh.getMatrixAt(bridged ? bridgeSlot : slot, out);
  return record;
}

// Read-only acceptance surface for diagnosing source-mesh/instance handoff stability. It identifies
// both ownership sides and the submitted slot without changing matrices, culling, or residency.
export function asteroidInstanceMembership(pool, entityId) {
  const owned = pool && !pool.disposed && pool.byEntity.get(entityId);
  if (!owned) return {
    entityId,
    registered: false,
    adopted: false,
    submitted: false,
    submittedIndex: -1,
  };
  const { bucket, record } = owned;
  const submittedIndex = bucket.submittedRecords[record.slot] === record ? record.slot : -1;
  return {
    entityId,
    registered: true,
    variant: bucket.variant,
    adopted: record.leaf?.userData?.asteroidInstanceAdopted === true,
    sourceRootUuid: record.ownerRoot?.uuid || null,
    sourceLeafUuid: record.leaf?.uuid || null,
    sourceGeometryUuid: record.leaf?.geometry?.uuid || null,
    sourceMaterialUuid: record.leaf?.material?.uuid || null,
    poolMeshUuid: bucket.mesh?.uuid || null,
    submitted: submittedIndex >= 0,
    submittedIndex,
  };
}

// Detail-only geology (the authored-skin path has no base asteroidInstanceBody) still draws
// through keyed instance records. Report those submissions separately from base membership.
export function asteroidInstanceDetailSubmission(pool, entityId) {
  const keys = pool && !pool.disposed && pool.byDetailOwner instanceof Map
    ? pool.byDetailOwner.get(entityId) : null;
  let registeredCount = 0;
  let submittedCount = 0;
  if (keys) {
    for (const key of keys) {
      const owned = pool.byDetail.get(key);
      if (!owned) continue;
      registeredCount += 1;
      if (owned.bucket.submittedRecords[owned.record.slot] === owned.record) submittedCount += 1;
    }
  }
  return {
    entityId,
    registered: registeredCount > 0,
    submitted: submittedCount > 0,
    registeredCount,
    submittedCount,
  };
}

export function clearAsteroidInstancePool(pool) {
  if (!pool || pool.disposed) return;
  for (const bucket of allBuckets(pool)) {
    for (const record of bucket.records) {
      unbindAppearance(record);
      const leaf = record.leaf;
      if (!leaf) continue;
      if (record.detail === true) {
        const ud = leaf.userData;
        leaf.visible = !ud || ud.poolLeafVisible !== false;
        if (ud) delete ud.poolLeafVisible;
      } else {
        leaf.visible = true;
      }
      rockMember.delete(leaf);
      if (leaf.userData) leaf.userData.asteroidInstanceAdopted = false;
    }
    bucket.records.length = 0;
    bucket.submittedRecords.length = 0;
    if (bucket.mesh) {
      if (bucket.dynamicBufferOwner) commitDynamicBufferOwner(bucket.dynamicBufferOwner, 0);
      else bucket.mesh.count = 0;
      bucket.mesh.visible = false;
    }
    // A cleared pool draws nothing: the bridging batch goes with its records.
    if (bucket.retiring) {
      const retiring = bucket.retiring;
      bucket.retiring = null;
      disposeOwnedInstanceMesh(retiring.mesh, retiring.owner, pool.scene);
    }
  }
  pool.byEntity.clear();
  pool.byDetail.clear();
  pool.byDetailOwner.clear();
  pool.dirty = true;
}

export function disposeAsteroidInstancePool(pool) {
  if (!pool || pool.disposed) return false;
  clearAsteroidInstancePool(pool);
  const scene = pool.scene;
  for (const bucket of allBuckets(pool)) {
    const mesh = bucket.mesh;
    if (mesh) disposeOwnedInstanceMesh(mesh, bucket.dynamicBufferOwner, scene);
    else if (bucket.dynamicBufferOwner) releaseDynamicBufferOwner(bucket.dynamicBufferOwner);
    bucket.dynamicBufferOwner = null;
    bucket.geometry = null;
    bucket.material = null;
    bucket.mesh = null;
    bucket.capacity = 0;
    bucket.records.length = 0;
  }
  pool.keyed.clear();
  pool.byEntity.clear();
  pool.byDetail.clear();
  pool.byDetailOwner.clear();
  pool.stats.registered = 0;
  pool.stats.registeredDetails = 0;
  pool.stats.submitted = 0;
  pool.stats.visibleBatches = 0;
  pool.stats.matrixUploads = 0;
  pool.stats.matrixReuses = 0;
  pool.stats.matrixEvaluations = 0;
  for (const variantStats of pool.stats.variants) {
    variantStats.registered = 0;
    variantStats.submitted = 0;
    variantStats.capacity = 0;
    variantStats.uploads = 0;
    variantStats.reuses = 0;
  }
  for (const keyedStats of pool.stats.keyed) {
    keyedStats.registered = 0;
    keyedStats.submitted = 0;
    keyedStats.capacity = 0;
    keyedStats.uploads = 0;
    keyedStats.reuses = 0;
  }
  pool.dirty = false;
  pool.disposed = true;
  pool.cameraState = null;
  pool.scene = null;
  return true;
}

export function getAsteroidInstancePoolDiagnostics(pool) {
  return pool ? pool.stats : null;
}

// A dynamic-buffer owner retires itself (and never un-retires) when it sees an upload it did not
// ask for, a version it did not write, or a throw inside a publish. The pool used to answer that
// by setting the variant's count to zero and hiding it — for the rest of the session. Every leaf
// in the bucket is already hidden in favour of the instanced draw, so one fifth of every common
// rock on screen vanished at once and never came back: "asteroids pop out of existence all the
// time." A retired owner is a bookkeeping fault, not a reason to stop drawing rocks.
const MAX_RETIRED_BUCKET_REBUILDS = 3;

function recoverRetiredBucket(pool, bucket, variantStats) {
  const retired = bucket.dynamicBufferOwner;
  bucket.retiredOwnerCount = (bucket.retiredOwnerCount | 0) + 1;
  if (variantStats) variantStats.retiredOwners = bucket.retiredOwnerCount;
  const reason = retired && retired.diagnostics && retired.diagnostics.lastError;
  if (bucket.retiredOwnerCount <= MAX_RETIRED_BUCKET_REBUILDS + 1 && typeof console !== 'undefined') {
    dedupWarn('asteroid-pool.variant-retire', `[asteroid-pool] variant ${bucket.variant} buffer owner retired (${reason || 'unknown'}); `
      + (bucket.retiredOwnerCount <= MAX_RETIRED_BUCKET_REBUILDS
        ? 'rebuilding the instanced batch'
        : 'drawing its rocks individually from now on'));
  }
  if (bucket.retiredOwnerCount > MAX_RETIRED_BUCKET_REBUILDS) {
    if (bucket.mesh) {
      bucket.mesh.count = 0;
      bucket.mesh.visible = false;
    }
    return false;
  }
  ensureCapacity(pool, bucket, Math.max(bucket.capacity | 0, bucket.records.length, 1), true);
  return !!bucket.mesh && !(bucket.dynamicBufferOwner && bucket.dynamicBufferOwner.invalid);
}

// The pending-batch counterpart of drawBucketLeavesDirectly: restores each record's
// would-draw leaf state for the latch window WITHOUT surrendering adoption — the
// detail path keeps asteroidInstanceAdopted so hlod keeps writing poolLeafVisible
// (the would-draw proxy) instead of stomping visible back, and the submit pass that
// clears the latch re-hides every leaf by the ordinary record loop.
function drawPendingBucketLeaves(bucket) {
  for (let index = 0; index < bucket.records.length; index++) {
    const record = bucket.records[index];
    const leaf = record && record.leaf;
    if (!leaf || !leaf.userData) continue;
    leaf.visible = record.detail === true
      ? leaf.userData.poolLeafVisible !== false
      : true;
  }
}

function drawBucketLeavesDirectly(bucket) {
  for (let index = 0; index < bucket.records.length; index++) {
    const record = bucket.records[index];
    const leaf = record && record.leaf;
    if (!leaf) continue;
    if (record.detail === true) {
      // A parked detail leaf draws directly again under its own hlod state: drop the
      // adoption flag once so projected-detail LOD writes `visible`, not the proxy field.
      // Guarded — hlod may already own `visible` on a repeat call and must not be stomped.
      const ud = leaf.userData;
      if (ud && ud.asteroidInstanceAdopted === true) {
        leaf.visible = ud.poolLeafVisible !== false;
        delete ud.poolLeafVisible;
        ud.asteroidInstanceAdopted = false;
      }
    } else {
      leaf.visible = true;
    }
  }
}

function ensureCapacity(pool, bucket, required, rebuild = false) {
  const need = Math.max(required | 0, bucket.reservedCapacity | 0);
  if (!rebuild && bucket.mesh && bucket.capacity >= need) return;
  const capacity = Math.max(INITIAL_CAPACITY, nextPowerOfTwo(Math.max(need, 1)));
  const previous = bucket.mesh;
  const previousCapacity = bucket.capacity | 0;
  const previousOwner = bucket.dynamicBufferOwner;
  const mesh = new THREE.InstancedMesh(bucket.geometry, bucket.material, capacity);
  const isVariantBucket = bucket.variant >= 0;
  if (!isVariantBucket && bucket.chunkIndex === undefined) {
    bucket.chunkIndex = pool.nextKeyedIndex++;
  }
  mesh.name = isVariantBucket
    ? `SF_CommonRockInstances_v${bucket.variant}`
    : `SF_KeyedAsteroidInstances_${bucket.chunkIndex}`;
  mesh.count = 0;
  mesh.visible = false;
  mesh.frustumCulled = false;
  // An authored-cast family first minted mid-session may never have entered the warm
  // census — minting the flag straight on cold-links its depth variant inside the first
  // presented shadow refresh. Mint withheld while a live depth-stage latch can queue the
  // variant's arm (the arm's restore lands the authored flag); pools with no latch —
  // previews, tests — keep the immediate authored mint.
  mesh.castShadow = bucket.castShadow !== false
    && !(pool.shadowStageGate && pool.shadowStageGate() === true);
  mesh.receiveShadow = bucket.receiveShadow !== false;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  // One per-body rim value in the existing instance-color ABI; the material removes the
  // encoded value from pigment and adds it only at grazing angles. No extra rock draw.
  installPlowRimMaterial(bucket.material);
  mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(mesh.instanceMatrix.count * 3).fill(1), 3);
  mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
  mesh.matrixAutoUpdate = false;
  mesh.userData.asteroidInstancePool = true;
  if (bucket.castShadow !== false) mesh.userData.sfPoolCastAuthored = true;
  if (isVariantBucket) mesh.userData.asteroidInstanceVariant = bucket.variant;
  else mesh.userData.asteroidInstanceBucket = bucket;
  mesh.userData.borrowedGeometryMaterial = true;
  stampOpeningSubmissionPackage(mesh, {
    schema: 'spaceface.asteroidInstancePoolProducer.v1',
    producer: 'asteroid-instance-pool',
    variant: bucket.variant,
    geometry: {
      type: bucket.geometry && bucket.geometry.type || 'BufferGeometry',
      attributes: Object.keys(bucket.geometry?.attributes || {}).sort().map((name) => {
        const attribute = bucket.geometry.attributes[name];
        return {
          name,
          itemSize: attribute && attribute.itemSize || 0,
          normalized: attribute && attribute.normalized === true,
        };
      }),
    },
    material: {
      type: bucket.material && bucket.material.type || 'Material',
      transparent: bucket.material && bucket.material.transparent === true,
      vertexColors: bucket.material && bucket.material.vertexColors === true,
    },
    instanceAbi: ['instanceMatrix', 'instanceColor'],
  }, {
    assetId: `asteroid-instance-pool-v${bucket.variant}`,
    producer: 'asteroid-instance-pool',
  });
  // A second growth can replace an unready batch. Its staged matrices never reached
  // the picture, so keep the existing drawable bridge and discard that batch.
  const keepExistingBridge = !rebuild && bucket.retiring
    && !poolBatchDrawReady(previous);
  if (bucket.retiring && !keepExistingBridge) {
    const stale = bucket.retiring;
    bucket.retiring = null;
    disposeOwnedInstanceMesh(stale.mesh, stale.owner, pool.scene);
  }
  if (previous) {
    // OWNER 2026-09-29 ("asteroids on screen blip gone and come back"): growing a bucket used to
    // dispose the drawing batch on the spot while its replacement sat hidden behind the
    // pipeline-admission latch (count 0, then bloom's unready-drawable hide) for however many
    // presents the compile → residency → touch chain took — every rock of that kind vanished
    // together and came back. Keep the outgoing batch drawing its last committed matrices until
    // the replacement clears the latch (settleRetiringBucketMesh, per sync), then release it.
    // A rebuild after a retired buffer owner has nothing drawable to keep; a pool without the
    // admission latch (tests, previews) shows the new batch immediately, so nothing to bridge.
    const keepDrawing = !rebuild && !keepExistingBridge
      && typeof pool.onMeshCreated === 'function'
      && poolBatchDrawReady(previous)
      && previous.visible === true
      && (previous.count | 0) > 0
      && previous.parent === pool.scene
      && !(previousOwner && previousOwner.invalid);
    if (keepDrawing) {
      const instanceRecords = bucket.submittedRecords.slice();
      for (let i = 0; i < instanceRecords.length; i++) instanceRecords[i].bridgeSlot = i;
      bucket.retiring = {
        mesh: previous, owner: previousOwner, frames: 0,
        instanceRecords, submittedRecords: new Set(instanceRecords),
      };
    } else {
      disposeOwnedInstanceMesh(previous, previousOwner, pool.scene);
    }
  }
  if (previous && capacity > previousCapacity && pool.stats) {
    pool.stats.powerOfTwoRebuilds = (pool.stats.powerOfTwoRebuilds | 0) + 1;
  }
  bucket.mesh = mesh;
  bucket.capacity = capacity;
  bucket.submittedRecords.length = 0;
  pool.dirty = true;
  if (pool.scene) {
    pool.scene.add(mesh);
    const notes = pool.scene.userData && pool.scene.userData.shadowMeshNotes;
    if (notes && typeof notes.added === 'function') notes.added(mesh);
  }
  // The instanced program variant this mesh needs has never been linked when the mesh is new:
  // without the admission latch its first visible draw links it inside the presented pass.
  if (typeof pool.onMeshCreated === 'function') {
    try { pool.onMeshCreated(mesh); } catch { /* admission must never break the sync pass */ }
    if (mesh.userData?.pipelinesPending === true) mesh.userData.sfPoolAdmissionLatched = true;
  }
  bucket.dynamicBufferOwner = registerDynamicBufferOwner(pool.scene, {
    id: isVariantBucket ? `common-rock-instances-v${bucket.variant}` : `keyed-asteroid-instances:${bucket.key}`,
    mesh,
    attributes: [
      { name: 'instanceMatrix', attribute: mesh.instanceMatrix },
      { name: 'instanceColor', attribute: mesh.instanceColor },
    ],
  });
}

function disposeOwnedInstanceMesh(mesh, dynamicBufferOwner, scene) {
  if (!mesh) return;
  // A replaced batch draws nothing from the moment it is replaced, whoever still holds a reference.
  mesh.count = 0;
  mesh.visible = false;
  // The pool creates instanceMatrix; source geometry/material belong to the borrowed leaf and
  // must never be disposed here. Release the dynamic callback owner before the attribute event.
  if (dynamicBufferOwner) releaseDynamicBufferOwner(dynamicBufferOwner);
  else if (mesh.instanceMatrix && typeof mesh.instanceMatrix.dispose === 'function') {
    mesh.instanceMatrix.dispose();
  }
  if (mesh.parent === scene) {
    scene.remove(mesh);
    const notes = scene.userData && scene.userData.shadowMeshNotes;
    if (notes && typeof notes.removed === 'function') notes.removed(mesh);
  }
  if (mesh.instanceMatrix && typeof mesh.instanceMatrix.dispose === 'function' && dynamicBufferOwner) {
    mesh.instanceMatrix.dispose();
  }
  // InstancedMesh.dispose() only dispatches the dispose event — borrowed source
  // geometry/material stay source-owned — but three's onInstancedMeshDispose reads
  // mesh.instanceMatrix unconditionally (WebGLAttributes.remove dereferences the
  // attribute before checking its cache entry). Dispose while attached, then clear.
  if (typeof mesh.dispose === 'function') mesh.dispose();
  mesh.instanceMatrix = null;
  mesh.geometry = null;
  mesh.material = null;
  if (mesh.userData) mesh.userData = {};
}

function nextPowerOfTwo(value) {
  let result = 1;
  while (result < value) result *= 2;
  return result;
}

function prepareFrustum(camera, projection, frustum) {
  if (!camera || !camera.projectionMatrix || !camera.matrixWorldInverse) return false;
  // cameraStateChanged already refreshed Three's view and inverse together.
  if (!camera.isCamera) camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
  projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  frustum.setFromProjectionMatrix(projection);
  return true;
}

// Chase follow damping moves the camera every frame by <<1 WU. Exact matrix equality
// marked cameraDirty continuously, forcing every registered rock through frustum +
// matrixWorld evaluate under prepareFrame → syncAsteroidInstancePool. Quantize
// translation to 0.25 WU and basis/projection to 1e-3 (same contract as authored
// instance cull #53) so quiet micro-moves reuse the static submission path; real
// pans/zooms still dirty. Soft-GPU fps not claimed.
const ASTEROID_CAMERA_CULL_POS_QUANT_WU = 0.25;
const ASTEROID_CAMERA_CULL_BASIS_EPS = 1e-3;
// Bench-only: force exact matrix compare (pre-quantize residual).
let _asteroidCameraCullExactCompare = false;
export function setAsteroidInstanceCameraCullExactCompare(enabled) {
  _asteroidCameraCullExactCompare = enabled === true;
  return _asteroidCameraCullExactCompare;
}
export function getAsteroidInstanceCameraCullExactCompare() {
  return _asteroidCameraCullExactCompare === true;
}

function quantizeAsteroidCullCameraValue(value, kind, matrixIndex = -1) {
  const n = Number(value) || 0;
  if (kind === 'pos') {
    return Math.round(n / ASTEROID_CAMERA_CULL_POS_QUANT_WU) * ASTEROID_CAMERA_CULL_POS_QUANT_WU;
  }
  if (kind === 'world' && (matrixIndex === 12 || matrixIndex === 13 || matrixIndex === 14)) {
    return Math.round(n / ASTEROID_CAMERA_CULL_POS_QUANT_WU) * ASTEROID_CAMERA_CULL_POS_QUANT_WU;
  }
  return Math.round(n / ASTEROID_CAMERA_CULL_BASIS_EPS) * ASTEROID_CAMERA_CULL_BASIS_EPS;
}

function createCameraState() {
  return { initialized: false, present: false, values: new Float64Array(45) };
}

function hasDirtyClassifiedRecord(records, pool) {
  if (records.length !== pool.byEntity.size) return true;
  for (let index = 0; index < records.length; index++) {
    const record = records[index];
    if (!record || record.renderDirty) return true;
    const root = record.mesh;
    const owned = pool.byEntity.get(record.id);
    if (!root || !root.parent || !owned || owned.record.ownerRoot !== root) return true;
  }
  return false;
}

function cameraStateChanged(camera, state) {
  const present = !!camera;
  let changed = !state.initialized || state.present !== present;
  state.initialized = true;
  state.present = present;
  if (!camera) return changed;
  if (typeof camera.updateWorldMatrix === 'function') camera.updateWorldMatrix(true, false);
  else if (typeof camera.updateMatrixWorld === 'function') camera.updateMatrixWorld(true);
  const position = camera.position;
  const quaternion = camera.quaternion;
  const scale = camera.scale;
  const world = camera.matrixWorld && camera.matrixWorld.elements;
  const projection = camera.projectionMatrix && camera.projectionMatrix.elements;
  const values = state.values;
  const exact = _asteroidCameraCullExactCompare;
  for (let index = 0; index < 13; index++) {
    let raw = 0;
    switch (index) {
      case 0: raw = position ? position.x : 0; break;
      case 1: raw = position ? position.y : 0; break;
      case 2: raw = position ? position.z : 0; break;
      case 3: raw = quaternion ? quaternion.x : 0; break;
      case 4: raw = quaternion ? quaternion.y : 0; break;
      case 5: raw = quaternion ? quaternion.z : 0; break;
      case 6: raw = quaternion ? quaternion.w : 1; break;
      case 7: raw = scale ? scale.x : 1; break;
      case 8: raw = scale ? scale.y : 1; break;
      case 9: raw = scale ? scale.z : 1; break;
      case 10: raw = camera.near; break;
      case 11: raw = camera.far; break;
      case 12: raw = camera.zoom; break;
      default: break;
    }
    const kind = index <= 2 ? 'pos' : 'basis';
    const value = exact ? (Number(raw) || 0) : quantizeAsteroidCullCameraValue(raw, kind);
    if (values[index] !== value) changed = true;
    values[index] = value;
  }
  for (let index = 0; index < 16; index++) {
    const raw = world ? Number(world[index]) || 0 : 0;
    const value = exact ? raw : quantizeAsteroidCullCameraValue(raw, 'world', index);
    if (values[index + 13] !== value) changed = true;
    values[index + 13] = value;
  }
  for (let index = 0; index < 16; index++) {
    const raw = projection ? Number(projection[index]) || 0 : 0;
    const value = exact ? raw : quantizeAsteroidCullCameraValue(raw, 'basis');
    if (values[index + 29] !== value) changed = true;
    values[index + 29] = value;
  }
  return changed;
}

/**
 * Portable microbench harness for asteroid-instance camera cull quantize.
 * Soft-GPU fps not claimed. exactCameraDirty=true restores pre-quantize residual.
 */
export function runAsteroidInstanceCameraDirtyMicrobench(options = {}) {
  const rockCount = Math.max(2, Math.floor(Number(options.rockCount) || 80));
  const frames = Math.max(10, Math.floor(Number(options.frames) || 2000));
  const jitterWu = Number.isFinite(Number(options.jitterWu)) ? Number(options.jitterWu) : 0.05;
  const exact = options.exactCameraDirty === true;
  const scene = new THREE.Scene();
  const pool = createAsteroidInstancePool(scene);
  const geometries = new Array(ASTEROID_INSTANCE_VARIANT_COUNT);
  for (let v = 0; v < ASTEROID_INSTANCE_VARIANT_COUNT; v++) {
    geometries[v] = new THREE.IcosahedronGeometry(1, 1);
  }
  const material = new THREE.MeshStandardMaterial({ color: 0x4a4540 });
  const roots = [];
  for (let id = 1; id <= rockCount; id++) {
    const variant = id % ASTEROID_INSTANCE_VARIANT_COUNT;
    const root = new THREE.Group();
    root.position.set((id % 20) * 40, 0, Math.floor(id / 20) * 40);
    const leaf = new THREE.Mesh(geometries[variant], material);
    leaf.scale.setScalar(8);
    leaf.userData.asteroidInstanceTypeId = ASTEROID_INSTANCE_TYPE_ID;
    leaf.userData.asteroidInstanceVariant = variant;
    root.userData.asteroidInstanceBody = leaf;
    root.add(leaf);
    scene.add(root);
    roots.push(root);
    registerAsteroidBaseLeaf(pool, { id, type: 'asteroid' }, root);
  }
  const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 8000);
  camera.position.set(0, 120, 180);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld(true);
  camera.updateProjectionMatrix();
  const shadowCamera = new THREE.OrthographicCamera(-400, 400, 400, -400, 0.1, 4000);
  shadowCamera.position.set(80, 200, 80);
  shadowCamera.lookAt(0, 0, 0);
  shadowCamera.updateMatrixWorld(true);
  shadowCamera.updateProjectionMatrix();

  const priorExact = _asteroidCameraCullExactCompare;
  _asteroidCameraCullExactCompare = exact;
  try {
    pool.cameraState.view.initialized = false;
    pool.cameraState.view.values.fill(0);
    pool.cameraState.shadow.initialized = false;
    pool.cameraState.shadow.values.fill(0);
    pool.dirty = true;
    syncAsteroidInstancePool(pool, { camera, shadowCamera, recordsDirty: false });
    pool.dirty = false;

    let dirtyFrames = 0;
    let matrixEvals = 0;
    let matrixReuses = 0;
    const t0 = performance.now();
    for (let f = 0; f < frames; f++) {
      camera.position.x += jitterWu * Math.sin(f * 0.17);
      camera.position.z += jitterWu * 0.5 * Math.cos(f * 0.13);
      camera.updateMatrixWorld(true);
      // Capture pre-sync dirty via a probe: reset initialized false would cheat. Instead
      // compare cameraState after sync — if reuse path, matrixEvaluations stay 0.
      const stats = syncAsteroidInstancePool(pool, { camera, shadowCamera, recordsDirty: false });
      // stats.matrixEvaluations is absolute counter reset each sync — read directly.
      if ((stats.matrixEvaluations | 0) > 0) dirtyFrames++;
      matrixEvals += stats.matrixEvaluations | 0;
      matrixReuses += stats.matrixReuses | 0;
    }
    const ms = performance.now() - t0;
    return {
      rockCount,
      frames,
      jitterWu,
      exact,
      ms,
      dirtyFrames,
      dirtyRate: dirtyFrames / frames,
      matrixEvals,
      matrixReuses,
    };
  } finally {
    _asteroidCameraCullExactCompare = priorExact;
    disposeAsteroidInstancePool(pool);
    for (const g of geometries) g.dispose();
    material.dispose();
  }
}
