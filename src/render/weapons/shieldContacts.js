import { clamp01Number } from '../../core/math.js';

export const SHIELD_HIT_SLOTS = 4;
export const SHIELD_HIT_LIFE = 0.28;

// One retirement threshold for the whole module. It used to be split: the ageing loop kept a
// record alive down to 0.001 while the presentation gate stopped reading it at 0.01, so every
// contact left a live-but-invisible record behind for the renderer to keep uploading.
export const SHIELD_CONTACT_EPSILON = 0.01;

// A quarter tank loses continuity. A third spent in one blow heats the welds.
export const SHIELD_LOW_CHARGE = 0.25;
export const SHIELD_LOW_GAIN = 0.58;
export const SHIELD_OVERLOAD = 0.33;
export const SHIELD_RADIANCE_CAP = 1;
const GOLDEN = 0.6180339887498949;
const hits = new Map();
const vector = () => ({ x: 0, y: 0, z: 0 });

function makeSlot() {
  return { origin: vector(), tangent: vector(), incident: vector(), live: false, serial: 0 };
}

// Both consumers compare against world normals. Shell coordinates are relative
// to the centre in displayed axes, without a second rotation by hull heading.
function unit(out, x, y, z) {
  const len = Math.hypot(x, y, z);
  if (!(len > 1e-7 && Number.isFinite(len))) return false;
  out.x = x / len;
  out.y = y / len;
  out.z = z / len;
  return true;
}

export function shieldTangent(n, v, out = vector()) {
  const x = v?.x ?? 0, y = v?.y ?? 0, z = v?.z ?? 0;
  const dot = x*n.x + y*n.y + z*n.z;
  if (!unit(out, x-dot*n.x, y-dot*n.y, z-dot*n.z)) {
    if (Math.abs(n.y) < 0.92) unit(out, -n.z, 0, n.x);
    else unit(out, 0, n.z, -n.y);
  }
  return out;
}

function frontSpread(u, stagger) {
  const remaining = 1 - u;
  const brake = 0.46 + 0.18 * stagger;
  return 1 - remaining * remaining * (brake + (1 - brake) * remaining);
}

function contactRadiance(u, s) {
  if (u >= 1) return 0;
  // One impulse, one travelling shoulder of return current. A breach
  // cannot ring after the circuit has opened.
  const offset = (u - .31 - s.stagger * .09) * 6.1;
  const rebound = Math.max(0, 1 - offset * offset);
  const beat = s.broken ? 1 : .76 + .24 * (Math.max(0, 1 - 6 * u) + rebound * rebound);
  return Math.min(SHIELD_RADIANCE_CAP, s.peak * (s.low ? SHIELD_LOW_GAIN : 1)
    * Math.pow(1 - u, s.broken ? 4 : 1.35) * beat);
}

// W stays radiance. Length bands have one unit of guard space:
// 1 + spread + 2*(low + 2*overload + 4*broken + 8*sparse).
// A tear spends its propagation channel on remaining aperture instead.
function writeSlot(r, i) {
  const s = r.meta[i], o = i*4, dirs = r.dirs;
  const u = Math.min(1, s.age / SHIELD_HIT_LIFE);
  let w = contactRadiance(u, s);
  // A missing bubble must not leave an immortal contact in the age map.
  if (s.broken && s.recovering && s.age - s.sampleAge <= SHIELD_HIT_LIFE) {
    w = Math.max(w, 0.34 * s.gap);
  }
  if (!(w > SHIELD_CONTACT_EPSILON)) {
    dirs.fill(0, o, o+4);
    s.live = false;
    return;
  }
  const reach = 1 + (s.low ? 2 : 0) + (s.overload ? 4 : 0) + (s.sparse ? 16 : 0)
    + (s.broken ? 8 + s.gap : frontSpread(Math.min(1, u + s.carriedSpread), s.stagger));
  dirs[o] = s.origin.x * reach;
  dirs[o+1] = s.origin.y * reach;
  dirs[o+2] = s.origin.z * reach;
  dirs[o+3] = w;
}

function rewrite(r) {
  for (let i = 0; i < SHIELD_HIT_SLOTS; i++) {
    if (r.meta[i].live) writeSlot(r, i);
  }
  r.seated = false;
  r.revision++;
}

export function clearShieldContactsForGeneration(id, generation) {
  const r = hits.get(id);
  if (!r || generation == null) return;
  if (r.occupantGeneration == null) {
    r.dirs.fill(0);
    for (const seat of r.meta) seat.live = false;
    r.latest = null;
    r.cursor = 0;
    r.seated = false;
    r.revision++;
    r.occupantGeneration = generation;
  } else if (r.occupantGeneration !== generation) clearShieldContacts(id);
}

export function shieldStrikeRecord(id, generation) {
  clearShieldContactsForGeneration(id, generation);
  return hits.get(id) || null;
}

// Snapshot for tools/tests only. The renderer reads the fixed slots directly.
export function readShieldContactMeta(id, generation) {
  return shieldStrikeRecord(id, generation)?.meta.filter(s => s.live).map(s => ({
    ...s, origin: { ...s.origin }, tangent: { ...s.tangent }, incident: { ...s.incident },
  })) ?? [];
}

const normal = vector();
export function submitShieldHit(p) {
  const id = p.entityId;
  if (id == null) return;
  let r = shieldStrikeRecord(id, p.occupantGeneration);
  const dir = p.origin ?? p.dir ?? p;
  if (!unit(normal, dir.x ?? dir[0] ?? p.dirX, dir.y ?? dir[1] ?? p.dirY ?? 0,
    dir.z ?? dir[2] ?? p.dirZ ?? 0)) return;
  if (!r) {
    r = { dirs: new Float32Array(SHIELD_HIT_SLOTS * 4), meta: Array.from({length: SHIELD_HIT_SLOTS}, makeSlot),
      cursor: 0, serial: 0, revision: 0, occupantGeneration: p.occupantGeneration };
    hits.set(id, r);
  }
  let index = -1, best = 0.966;
  for (let i = 0; i < SHIELD_HIT_SLOTS; i++) {
    const s = r.meta[i];
    if (!s.live || (s.age > 0.05 && !p.refresh && !s.broken)) continue;
    const dot = normal.x*s.origin.x + normal.y*s.origin.y + normal.z*s.origin.z;
    if (dot > best) { index = i; best = dot; }
  }
  const merge = index >= 0;
  if (!merge) index = r.cursor++ % SHIELD_HIT_SLOTS;
  const s = r.meta[index], n = s.origin;
  // The same damage snapshot can reach both the presenter and combat:damage.
  // Distinct strikes each have their own before snapshot, even on the same tick.
  const repeated = merge && !p.refresh && !s.recovering && !s.legacy
    && p.receiptKey != null && s.receiptKey === p.receiptKey;
  s.receiptKey = p.receiptKey;
  const absorbed = repeated ? 0 : Math.max(0, p.absorbed ?? 0);
  const strength = Math.max(0.35, clamp01Number(p.strength ?? 1));
  const weight = absorbed || strength;
  const old = merge && !p.refresh && !s.recovering ? s.weight : 0;
  unit(n, n.x*old + normal.x*weight, n.y*old + normal.y*weight, n.z*old + normal.z*weight);
  if (!old || weight >= s.dominant) {
    const v = p.incident ?? p.approach ?? p.tangent;
    s.incident.x = v?.x ?? v?.[0] ?? 0;
    s.incident.y = v?.y ?? v?.[1] ?? 0;
    s.incident.z = v?.z ?? v?.[2] ?? 0;
    s.dominant = weight;
  }
  shieldTangent(n, s.incident, s.tangent);
  s.weight = old + weight;
  s.absorbed = (old ? s.absorbed : 0) + absorbed;
  s.passed = (old ? s.passed : 0) + (repeated ? 0 : Math.max(0, p.passed ?? 0));
  s.legacy = p.legacy === true && (!old || s.legacy);
  s.fraction = clamp01Number(p.fraction ?? p.shieldFraction ?? (p.shieldMax > 0 && p.shieldCharge != null
    ? p.shieldCharge / p.shieldMax : old ? s.fraction : 1));
  s.low = s.fraction < SHIELD_LOW_CHARGE;
  s.overload = !!(old && s.overload || p.shieldMax > 0 && s.absorbed >= SHIELD_OVERLOAD*p.shieldMax);
  s.broken = !!(merge && s.broken || p.brokeShield || (p.shieldCharge > 0 && absorbed >= p.shieldCharge));
  s.gap = s.broken ? 1 : 0;
  s.recovering = !!(merge && s.recovering && !p.brokeShield);
  s.sparse = p.quality === 'low' || p.bands === 1;
  s.peak = old ? Math.min(1, s.peak + strength) : strength;
  if (!merge) s.stagger = (r.cursor * GOLDEN) % 1;
  // Reheat a held seat without restarting its outward travelling front.
  s.carriedSpread = merge && p.refresh ? Math.min(1, s.carriedSpread + s.age/SHIELD_HIT_LIFE) : 0;
  s.age = 0;
  s.sampleAge = 0;
  s.live = true;
  s.serial = ++r.serial;
  r.latest = s;
  rewrite(r);
}

// Explicit refresh replaces the strength heuristic. Tether latch/break still use five arguments.
const legacy = { legacy: true };
export function addShieldContact(entityId, dirX, dirY, dirZ, strength = 1, richOpts) {
  if (richOpts) {
    return submitShieldHit({ ...richOpts, entityId, dirX, dirY, dirZ, strength, refresh: richOpts.refresh });
  }
  legacy.entityId = entityId;
  legacy.dirX = dirX;
  legacy.dirY = dirY;
  legacy.dirZ = dirZ;
  legacy.strength = strength;
  legacy.refresh = strength < 1 && dirY === 0.12;
  submitShieldHit(legacy);
}

export function ageShieldContacts(dt) {
  if (!(dt > 0)) return;
  for (const [id, r] of hits) {
    let any = false;
    for (let i = 0; i < SHIELD_HIT_SLOTS; i++) {
      const s = r.meta[i];
      if (!s.live) continue;
      s.age += dt;
      writeSlot(r, i);
      if (s.live) any = true;
    }
    r.seated = false;
    r.revision++;
    if (!any) hits.delete(id);
  }
}

export function readShieldContacts(id, out, generation) {
  const r = shieldStrikeRecord(id, generation);
  // Submitting or ageing a contact invalidates the seated display copy immediately.
  const dirs = r?.seated && r.echoDirs ? r.echoDirs : r?.dirs;
  if (out) {
    if (dirs) out.set(dirs);
    else out.fill(0);
  }
  return dirs ?? null;
}

export function hasShieldContact(id, generation) {
  return !!shieldStrikeRecord(id, generation);
}

export function clearShieldContacts(id) {
  if (id == null) { epoch++; hits.clear(); }
  else hits.delete(id);
}

export function shieldContactsActiveCount() {
  return hits.size;
}

// A drained tear sleeps on the bubble, outside the active ageing map, until
// charge returns. No timer or retained global list of sleeping entities.
let epoch = 0;
export function sampleShieldLoad(entity, data, previous) {
  const id = entity.id, charge = entity.shield, max = entity.shieldMax;
  let r = shieldStrikeRecord(id, entity.occupantGeneration);
  const delta = charge - previous;
  if (!r && delta > 0 && data._tearEpoch === epoch && data._tear) {
    r = data._tear;
    hits.set(id, r);
  }
  if (!r) {
    if (!data._tear) data._sampleRecord = null;
    return false;
  }
  const fresh = data._sampleRecord !== r || data._sampleSerial !== r.serial;
  const last = data._sampleRecord === r ? data._sampleSerial : 0;
  data._sampleRecord = r;
  data._sampleSerial = r.serial;
  const collapse = charge <= 0 && previous > 0;
  if (!fresh && !collapse && !(delta > 0 && data._tear)) return false;
  const quality = entity.settings?.video?.particleQuality ?? data.particleQuality ?? entity.quality;
  // B1: ordinary bolt hits submit twice in one frame (presenter handleHit plus the
  // VFX damage branch), so the merged seat's serial can jump by two. Attribute the
  // scalar charge delta once, to the freshest new seat (highest serial), instead of
  // requiring exactly one serial since the last sample. Low-charge reconstruction
  // above stays unconditional per seat; a scalar delta still cannot split several
  // simultaneous distinct seats, so only the freshest carries it.
  let deltaSeat = 0;
  if (fresh) {
    for (let i = 0; i < SHIELD_HIT_SLOTS; i++) {
      const s = r.meta[i];
      if (s.live && s.legacy && s.serial > last) deltaSeat = Math.max(deltaSeat, s.serial);
    }
  }
  let remaining = false;
  for (let i = 0; i < SHIELD_HIT_SLOTS; i++) {
    const s = r.meta[i];
    const newHit = fresh && s.live && s.serial > last;
    if (newHit && quality === 'low') s.sparse = true;
    if (newHit && s.legacy && max > 0) {
      s.fraction = clamp01Number(charge / max);
      s.low = s.fraction < SHIELD_LOW_CHARGE;
      if (s.serial === deltaSeat) s.absorbed = Math.max(0, -delta);
      s.overload = s.absorbed >= max*SHIELD_OVERLOAD;
    }
    if (collapse && s === r.latest && s.live) {
      s.broken = true;
      s.recovering = false;
      s.age = 0;
      s.gap = 1;
    }
    if (!s.broken || !s.gap) continue;
    if (delta > 0 && (!newHit || previous <= 0)) {
      s.recovering = true;
      s.sampleAge = s.age;
      const capacity = max || data._breakCapacity || charge;
      s.gap = charge >= capacity ? 0 : Math.max(0, s.gap - delta/capacity);
      s.live = s.gap > 0;
      if (!s.live) r.dirs.fill(0, i*4, i*4+4);
    }
    remaining ||= s.gap > 0;
  }
  if (collapse) data._breakCapacity = max || previous;
  data._tear = remaining ? r : null;
  data._tearEpoch = epoch;
  rewrite(r);
  if (!r.meta.some(s => s.live)) hits.delete(id);
  return fresh;
}
