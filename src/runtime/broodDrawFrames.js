// The combat picture owns presence and publication. Copy only visible rows,
// keeping the original slots for cabinet IDs, acid pool rotation and chain links.
import {
  SWARM_BROOD_MAX as BODIES, BROOD_LOB_MAX as LOBS, BROOD_POOL_MAX as POOLS,
  TENDRIL_SEG_MAX as SEGMENTS, TENDRIL_SEG_RADIUS,
} from '../data/swarmBrood.js';

// swarmBrood.publish can promise one arc per body, then append the eight
// independent sweeps in its BEAM_MAX pool, even after their owners die.
const BEAMS = BODIES + 8;
const HEADER = 16; // nine scalar fields and seven active counts
const within = (n, max) => Number.isInteger(n) && n >= 0 && n <= max;

export function writeBroodFrame(view, dest, start) {
  const cap = view.cap ?? BODIES;
  const links = view.links?.length ?? 0, auras = view.auras?.length ?? 0, beams = view.beams?.length ?? 0;
  if (!within(start, dest.length - HEADER) || !within(cap, BODIES)
      || !within(links, BODIES) || !within(auras, BODIES) || !within(beams, BEAMS)) return -1;
  let h = start;
  dest[h++] = cap;
  dest[h++] = view.wave ?? 0;
  dest[h++] = view.victimRadius ?? 0;
  dest[h++] = view.victimY ?? 0;
  dest[h++] = view.cascade ?? 0;
  dest[h++] = view.tendril ? 1 : 0;
  dest[h++] = view.segLeadHead ?? -1;
  dest[h++] = view.segLeadFree ?? -2;
  dest[h++] = view.segRadius ?? TENDRIL_SEG_RADIUS;

  // Backfill actual counts so sparse slots require just one scan.
  let p = start + HEADER, count = 0;
  if (view.aliveCount) for (let i = 0; i < cap; i++) {
    if (!view.alive[i]) continue;
    dest[p++] = i;
    dest[p++] = view.px[i]; dest[p++] = view.pz[i]; dest[p++] = view.heading[i];
    dest[p++] = view.family[i]; dest[p++] = view.phase[i]; dest[p++] = view.timer[i];
    dest[p++] = view.seedPhase[i]; dest[p++] = view.teleX[i]; dest[p++] = view.teleZ[i];
    dest[p++] = view.affix?.[i] ?? 0;
    count++;
  }
  dest[h++] = count;
  count = 0;
  if (view.lobCount) for (let i = 0; i < LOBS; i++) {
    if (!view.lobAlive[i]) continue;
    dest[p++] = i;
    dest[p++] = view.lobX[i]; dest[p++] = view.lobZ[i]; dest[p++] = view.lobTX[i]; dest[p++] = view.lobTZ[i];
    dest[p++] = view.lobT[i]; dest[p++] = view.lobTotal[i]; dest[p++] = view.lobTurned[i];
    count++;
  }
  dest[h++] = count;
  count = 0;
  if (view.poolCount) for (let i = 0; i < POOLS; i++) {
    const ttl = view.poolTtl[i], age = view.poolAge[i];
    if (!(ttl > 0 && age < ttl)) continue;
    dest[p++] = i;
    dest[p++] = view.poolX[i]; dest[p++] = view.poolZ[i]; dest[p++] = age; dest[p++] = ttl;
    count++;
  }
  dest[h++] = count;
  count = 0;
  if (view.segAliveCount) for (let i = 0; i < SEGMENTS; i++) {
    if (!view.segAlive[i]) continue;
    dest[p++] = i;
    dest[p++] = view.segX[i]; dest[p++] = view.segZ[i]; dest[p++] = view.segHeading[i]; dest[p++] = view.segLead[i];
    count++;
  }
  dest[h++] = count;
  dest[h++] = links;
  dest[h++] = auras;
  dest[h++] = beams;
  for (let i = 0; i < links; i++) {
    const row = view.links[i];
    dest[p++] = row.x1; dest[p++] = row.z1; dest[p++] = row.x2; dest[p++] = row.z2;
  }
  for (let i = 0; i < auras; i++) {
    const row = view.auras[i];
    dest[p++] = row.x; dest[p++] = row.z; dest[p++] = row.r;
  }
  for (let i = 0; i < beams; i++) {
    const row = view.beams[i];
    dest[p++] = row.x; dest[p++] = row.z; dest[p++] = row.a0; dest[p++] = row.a1;
    dest[p++] = row.t; dest[p++] = row.total; dest[p++] = row.range; dest[p++] = row.width; dest[p++] = row.state;
  }
  return p <= dest.length ? p : -1;
}

export function createBroodFrameView() {
  // Keep spare records outside the exposed arrays so shortening a sequence
  // does not lose its storage. None of these arrays alias the shared buffer.
  const links = Array.from({ length: BODIES }, () => ({ x1: 0, z1: 0, x2: 0, z2: 0 }));
  const auras = Array.from({ length: BODIES }, () => ({ x: 0, z: 0, r: 0 }));
  const beams = Array.from({ length: BEAMS }, () => ({ x: 0, z: 0, a0: 0, a1: 0, t: 0, total: 0, range: 0, width: 0, state: 0 }));
  const v = {
    schema: 'spaceface.swarmBrood.v4', cap: BODIES, wave: 0, victimRadius: 0, victimY: 0, cascade: 0,
    tendril: false, segLeadHead: -1, segLeadFree: -2, segRadius: TENDRIL_SEG_RADIUS,
    aliveCount: 0, alive: new Uint8Array(BODIES), family: new Uint8Array(BODIES),
    phase: new Uint8Array(BODIES), affix: new Uint8Array(BODIES),
    px: new Float64Array(BODIES), pz: new Float64Array(BODIES), heading: new Float64Array(BODIES),
    timer: new Float64Array(BODIES), seedPhase: new Float64Array(BODIES),
    teleX: new Float64Array(BODIES), teleZ: new Float64Array(BODIES),
    lobCount: 0, lobAlive: new Uint8Array(LOBS), lobTurned: new Uint8Array(LOBS),
    lobX: new Float64Array(LOBS), lobZ: new Float64Array(LOBS), lobTX: new Float64Array(LOBS),
    lobTZ: new Float64Array(LOBS), lobT: new Float64Array(LOBS), lobTotal: new Float64Array(LOBS),
    poolCount: 0, poolX: new Float64Array(POOLS), poolZ: new Float64Array(POOLS),
    poolAge: new Float64Array(POOLS), poolTtl: new Float64Array(POOLS),
    segAliveCount: 0, segAlive: new Uint8Array(SEGMENTS), segLead: new Int32Array(SEGMENTS),
    segX: new Float64Array(SEGMENTS), segZ: new Float64Array(SEGMENTS), segHeading: new Float64Array(SEGMENTS),
    links: [], auras: [], beams: [],
  };
  let view = null;

  function clearSparseRows() {
    if (v.aliveCount) for (let i = 0; i < v.cap; i++) {
      if (!v.alive[i]) continue;
      v.alive[i] = v.family[i] = v.phase[i] = v.affix[i] = 0;
      v.px[i] = v.pz[i] = v.heading[i] = v.timer[i] = v.seedPhase[i] = v.teleX[i] = v.teleZ[i] = 0;
    }
    if (v.lobCount) for (let i = 0; i < LOBS; i++) {
      if (!v.lobAlive[i]) continue;
      v.lobAlive[i] = v.lobTurned[i] = 0;
      v.lobX[i] = v.lobZ[i] = v.lobTX[i] = v.lobTZ[i] = v.lobT[i] = v.lobTotal[i] = 0;
    }
    if (v.poolCount) for (let i = 0; i < POOLS; i++) {
      if (v.poolTtl[i]) v.poolX[i] = v.poolZ[i] = v.poolAge[i] = v.poolTtl[i] = 0;
    }
    if (v.segAliveCount) for (let i = 0; i < SEGMENTS; i++) {
      if (v.segAlive[i]) v.segAlive[i] = v.segLead[i] = v.segX[i] = v.segZ[i] = v.segHeading[i] = 0;
    }
  }

  function read(src, start) {
    view = null;
    if (!within(start, src.length - HEADER)) return -1;
    let p = start;
    const cap = src[p++], wave = src[p++], radius = src[p++], y = src[p++], cascade = src[p++];
    const tendril = src[p++], head = src[p++], free = src[p++], segRadius = src[p++];
    const n = src[p++], l = src[p++], a = src[p++], s = src[p++], linksN = src[p++], aurasN = src[p++], beamsN = src[p++];
    if (!within(cap, BODIES) || !within(n, cap) || !within(l, LOBS) || !within(a, POOLS) || !within(s, SEGMENTS)
        || !within(linksN, BODIES) || !within(aurasN, BODIES) || !within(beamsN, BEAMS)
        || !within(tendril, 1) || !within(cascade, 255) || !Number.isInteger(head) || !Number.isInteger(free)
        || !Number.isFinite(wave + radius + y + segRadius)) return -1;
    const end = p + n * 11 + l * 8 + a * 5 + s * 5 + linksN * 4 + aurasN * 3 + beamsN * 9;
    if (end > src.length) return -1;
    for (let i = p; i < end; i++) if (!Number.isFinite(src[i])) return -1;

    clearSparseRows();
    v.cap = cap; v.wave = wave; v.victimRadius = radius; v.victimY = y; v.cascade = cascade;
    v.tendril = tendril === 1; v.segLeadHead = head; v.segLeadFree = free; v.segRadius = segRadius;
    v.aliveCount = n; v.lobCount = l; v.poolCount = a; v.segAliveCount = s;
    for (let j = 0; j < n; j++) {
      const i = src[p++];
      if (!within(i, cap - 1) || v.alive[i] || !within(src[p + 3], 255)
          || !within(src[p + 4], 255) || !within(src[p + 9], 255)) return -1;
      v.alive[i] = 1;
      v.px[i] = src[p++]; v.pz[i] = src[p++]; v.heading[i] = src[p++];
      v.family[i] = src[p++]; v.phase[i] = src[p++]; v.timer[i] = src[p++];
      v.seedPhase[i] = src[p++]; v.teleX[i] = src[p++]; v.teleZ[i] = src[p++]; v.affix[i] = src[p++];
    }
    for (let j = 0; j < l; j++) {
      const i = src[p++];
      if (!within(i, LOBS - 1) || v.lobAlive[i] || !within(src[p + 6], 1)) return -1;
      v.lobAlive[i] = 1;
      v.lobX[i] = src[p++]; v.lobZ[i] = src[p++]; v.lobTX[i] = src[p++]; v.lobTZ[i] = src[p++];
      v.lobT[i] = src[p++]; v.lobTotal[i] = src[p++]; v.lobTurned[i] = src[p++];
    }
    for (let j = 0; j < a; j++) {
      const i = src[p++];
      if (!within(i, POOLS - 1) || v.poolTtl[i] || !(src[p + 3] > 0 && src[p + 2] < src[p + 3])) return -1;
      v.poolX[i] = src[p++]; v.poolZ[i] = src[p++]; v.poolAge[i] = src[p++]; v.poolTtl[i] = src[p++];
    }
    for (let j = 0; j < s; j++) {
      const i = src[p++];
      const lead = src[p + 3];
      if (!within(i, SEGMENTS - 1) || v.segAlive[i]
          || (lead !== head && lead !== free && !within(lead, SEGMENTS - 1))) return -1;
      v.segAlive[i] = 1;
      v.segX[i] = src[p++]; v.segZ[i] = src[p++]; v.segHeading[i] = src[p++]; v.segLead[i] = src[p++];
    }
    for (let i = 0; i < linksN; i++) {
      const r = links[i];
      r.x1 = src[p++]; r.z1 = src[p++]; r.x2 = src[p++]; r.z2 = src[p++];
      v.links[i] = r;
    }
    for (let i = 0; i < aurasN; i++) {
      const r = auras[i];
      r.x = src[p++]; r.z = src[p++]; r.r = src[p++];
      v.auras[i] = r;
    }
    for (let i = 0; i < beamsN; i++) {
      const r = beams[i];
      if (!within(src[p + 8], 1)) return -1;
      r.x = src[p++]; r.z = src[p++]; r.a0 = src[p++]; r.a1 = src[p++];
      r.t = src[p++]; r.total = src[p++]; r.range = src[p++]; r.width = src[p++]; r.state = src[p++];
      v.beams[i] = r;
    }
    v.links.length = linksN; v.auras.length = aurasN; v.beams.length = beamsN;
    view = v;
    return p;
  }

  return { read, get view() { return view; } };
}
