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
//     per-frame allocation). Buffers are never reallocated during play; a full key drops the member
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
  installInstanceAppearance,
} from './instanceAppearance.js';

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
      key.slotPart = new Uint8Array(cap);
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
   * Returns false when the archetype is unknown or a key is full (member dropped, counted).
   */
  setMember(entityId, archetype, world, appearance = null, hull = null) {
    if (!this.frozen) this.freeze();
    const arch = typeof archetype === 'string' ? this.archetypes.get(archetype) : archetype;
    if (!arch) { this.stats.unknownArchetype++; return false; }
    let h = this._byId.get(entityId);
    let fresh = false;
    if (h !== undefined && this._memberArch[h] !== arch.index) { this.removeMember(entityId); h = undefined; }
    if (h === undefined) {
      h = this._acquire(entityId, arch);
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

  _acquire(entityId, arch) {
    const parts = arch.parts;
    // Check every key before taking anything so a refusal leaves no half member.
    for (let p = 0; p < parts.length; p++) {
      const key = parts[p].key;
      let wanted = 1;
      for (let q = 0; q < p; q++) if (parts[q].key === key) wanted++;
      if (key.count + wanted > key.capacity) { this.stats.overflow++; return -1; }
    }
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
