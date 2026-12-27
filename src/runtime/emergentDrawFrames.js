// Non-entity rounds, visible discharges and planted hardware. Written inside
// the actor seqlock, never the proc graph, dormant slots, bus or audio queue.
import { EMERGENT_POOL as CAP, EMERGENT_HOST_FIELDS } from '../data/emergentPrimitives.js';

const SHOTS = ['sticky', 'primer', 'grav', 'mass', 'polarity', 'hijack', 'gong', 'quantum', 'shrapnel', 'arc_caster'];
const LINES = ['arc', 'ring', 'gel', 'prism'];
const HOSTS = Object.keys(EMERGENT_HOST_FIELDS);
const PAIRS = CAP.links + CAP.springs;

export function writeEmergentFrame(world, dest, start) {
  if (!world) return start;
  let at = start + 1, count = 0;
  for (const key in world.owners) {
    const row = world.owners[key];
    if (!row.grav && !row.quantum) continue;
    dest[at++] = +key;
    dest[at++] = row.grav || 0;
    dest[at++] = row.quantum || 0;
    if (++count === PAIRS) break;
  }
  if (!count && !world.hot) return start;
  dest[start] = count;
  const shotsAt = at++;
  if (world.projectileLive) {
    for (let i = 0, n = Math.min(CAP.projectiles, world.projectiles.length); i < n; i++) {
      const s = world.projectiles[i];
      if (!s.alive) continue;
      const kind = SHOTS.indexOf(s.kind);
      if (kind === -1) continue;
      dest[at++] = i;
      dest[at++] = kind;
      dest[at++] = s.x; dest[at++] = s.y || 0; dest[at++] = s.z;
      dest[at++] = s.vx; dest[at++] = s.vy || 0; dest[at++] = s.vz;
    }
  }
  dest[shotsAt] = (at - shotsAt - 1) / 8;
  const linesAt = at++;
  for (let i = 0, n = Math.min(CAP.presentation, world.presentationCount); i < n; i++) {
    const s = world.presentation[i], kind = LINES.indexOf(s.kind);
    if (kind === -1) continue;
    // A prism flash expires like an arc. A placed facet expires like a field.
    dest[at++] = kind + (s.ttl == null ? LINES.length : 0);
    dest[at++] = s.x; dest[at++] = s.y || 0; dest[at++] = s.z;
    dest[at++] = s.x2; dest[at++] = s.y2 || 0; dest[at++] = s.z2;
    dest[at++] = s.scale; dest[at++] = s.yaw || 0; dest[at++] = s.ttl ?? s.life;
  }
  dest[linesAt] = (at - linesAt - 1) / 10;
  for (let k = 0; k < HOSTS.length; k++) {
    const name = HOSTS[k], fields = EMERGENT_HOST_FIELDS[name], rows = world[name];
    const n = Math.min(CAP[name], rows?.length || 0);
    dest[at++] = n;
    for (let i = 0; i < n; i++) {
      for (let f = 0; f < fields.length; f++) dest[at++] = rows[i][fields[f]] ?? 0;
    }
  }
  return at;
}

export function createEmergentFrameView() {
  // The publication row identity is local to a frame. Preserve the sparse
  // projectile id as well, so compacting an earlier vacancy cannot swap tracks.
  const picture = { hot: true, owners: {}, projectiles: [], presentation: [], presentationCount: 0 };
  const shotRows = [], lines = [], owners = [], ownerIds = [], tables = {};
  for (const name of HOSTS) { tables[name] = []; picture[name] = []; }
  function read(src, at) {
    const pairs = src[at++];
    if (!(pairs >= 0 && pairs <= PAIRS)) return -1;
    for (let i = 0; i < ownerIds.length; i++) delete picture.owners[ownerIds[i]];
    ownerIds.length = pairs;
    for (let i = 0; i < pairs; i++) {
      const row = owners[i] ??= {};
      const id = ownerIds[i] = src[at++];
      row.grav = src[at++];
      row.quantum = src[at++];
      picture.owners[id] = row;
    }
    const shots = src[at++];
    if (!(shots >= 0 && shots <= CAP.projectiles)) return -1;
    picture.projectiles.length = shots;
    for (let i = 0; i < shots; i++) {
      const row = shotRows[i] ??= { alive: true };
      row.slot = src[at++]; row.kind = SHOTS[src[at++]];
      row.x = src[at++]; row.y = src[at++]; row.z = src[at++];
      row.vx = src[at++]; row.vy = src[at++]; row.vz = src[at++];
      picture.projectiles[i] = row;
    }
    const length = src[at++];
    if (!(length >= 0 && length <= CAP.presentation)) return -1;
    picture.presentationCount = picture.presentation.length = length;
    for (let i = 0; i < length; i++) {
      const s = lines[i] ??= {}, code = src[at++];
      s.kind = LINES[code % LINES.length];
      s.x = src[at++]; s.y = src[at++]; s.z = src[at++];
      s.x2 = src[at++]; s.y2 = src[at++]; s.z2 = src[at++];
      s.scale = src[at++]; s.yaw = src[at++];
      s.ttl = code < LINES.length ? src[at] : undefined;
      s.life = code < LINES.length ? undefined : src[at];
      at++;
      picture.presentation[i] = s;
    }
    for (let k = 0; k < HOSTS.length; k++) {
      const name = HOSTS[k], fields = EMERGENT_HOST_FIELDS[name], pool = tables[name];
      const n = src[at++];
      if (!(n >= 0 && n <= CAP[name])) return -1;
      const list = picture[name];
      list.length = n;
      for (let i = 0; i < n; i++) {
        const row = list[i] = pool[i] ??= {};
        for (let f = 0; f < fields.length; f++) row[fields[f]] = src[at++];
        if (name === 'stickies') row.armed = !!row.armed;
      }
    }
    return at <= src.length ? at : -1;
  }
  return { picture, read };
}
