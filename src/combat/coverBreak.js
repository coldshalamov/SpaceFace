// How welded cover comes apart: which wall a Bomb can stick to, which way the steel leaves and how fast.
// Pure geometry and numbers. survivalArena owns the walls and spawns the pieces.

export const COVER_BREAK = Object.freeze({
  shot: 58,          // WU/s when gunfire finishes a wall
  ramShare: 0.55,    // share of a rammer's speed its pieces leave with
  ramMax: 150,
  blastBase: 62,     // a blast throws them at base + perDamage x what it did, up to max
  blastPerDamage: 1,
  blastMax: 175,
  spread: 0.4,       // how far a piece leans from the wall's face toward straight away from the blast
  rockBurst: 32,     // a rock cracks open rather than coming apart in place
  footShare: 0.25,   // a toppling column's bottom drum barely moves. The top one gets all of it
  lean: 0.3,         // rad the top drum already leans when it lets go
  liveSteel: 22,     // sheared pieces kept before the oldest out of sight are swept
});

const BLASTS = new Set(['impulse_charge', 'light_cookoff', 'detonator_dart', 'bomb', 'weapon_splash', 'mine',
  'hull_burst', 'swarm_tap_hot_core']);

/** The blast that landed this hit: where it went off and what it did. Null for a bolt or a ram. */
export function blastOfPacket(packet) {
  const pos = packet?.hit?.pos;
  if (!pos || !BLASTS.has(packet.source?.kind)) return null;
  let damage = 0;
  for (const key in packet.channels) damage += Number(packet.channels[key]) || 0;
  return { x: pos.x, z: pos.z, damage };
}

/** Fixed room steel with flat faces. Its bounding circle says nothing about where the wall is. */
export function wallBoxOf(host) {
  const d = host?.data;
  if (host?.type !== 'station' || d?.roomDynamic !== false) return null;
  return d.foundryHallBox || d.levelSolidBox || null;
}

/** Distance from a point to the wall's nearest face. Zero inside it. */
export function wallGap(host, box, x, z) {
  return Math.hypot(Math.max(0, Math.abs(x - host.pos.x) - box.hx), Math.max(0, Math.abs(z - host.pos.z) - box.hz));
}

/** Away from `from`, square off the wall face it is nearest to. */
export function faceNormal(pos, box, from, out = {}) {
  const dx = pos.x - from.x, dz = pos.z - from.z;
  const alongX = Math.abs(dx) - box.hx > Math.abs(dz) - box.hz;
  out.x = alongX ? Math.sign(dx) || 1 : 0;
  out.z = alongX ? 0 : Math.sign(dz) || 1;
  return out;
}

/** Pieces of a cracked rock leave from its middle. Equal pieces, so taking out the mean keeps its momentum. */
export function rockBurst(seats, center, speed = COVER_BREAK.rockBurst) {
  const out = seats.map((p) => {
    const x = p.x - center.x, z = p.z - center.z, r = Math.hypot(x, z) || 1;
    return { x: speed * x / r, z: speed * z / r };
  });
  const mx = out.reduce((s, v) => s + v.x, 0) / out.length, mz = out.reduce((s, v) => s + v.z, 0) / out.length;
  for (const v of out) { v.x -= mx; v.z -= mz; }
  return out;
}

/**
 * A column goes over the way it was hit. Its two drums start where they stood, one on the other, and
 * real weight does the rest: the top one falls through the flight plane onto whatever is behind.
 */
export function columnDrum(center, spec, side, floorY, way, speed) {
  const top = side > 0, h = spec.radius * 1.6, lean = top ? COVER_BREAK.lean / 2 : 0, v = speed * (top ? 1 : COVER_BREAK.footShare);
  return {
    pos: { x: center.x + (top ? way.x * 4 : 0), y: floorY + h * (top ? 1.5 : 0.5) + (top ? 1.5 : 0.02), z: center.z + (top ? way.z * 4 : 0) },
    vel: { x: way.x * v, z: way.z * v },
    quat: { x: way.z * Math.sin(lean), y: 0, z: -way.x * Math.sin(lean), w: Math.cos(lean) },
  };
}

export function coverBreakSpeed({ blast = null, ramSpeed = 0 } = {}) {
  if (blast) return Math.min(COVER_BREAK.blastMax, COVER_BREAK.blastBase + COVER_BREAK.blastPerDamage * blast.damage);
  if (ramSpeed > 0) return Math.min(COVER_BREAK.ramMax, ramSpeed * COVER_BREAK.ramShare);
  return COVER_BREAK.shot;
}

/** One piece's way out: off the face, leaning away from the blast through its own seat. */
export function pieceHeading(normal, seat, from, out = {}) {
  const rx = seat.x - from.x, rz = seat.z - from.z;
  const r = Math.hypot(rx, rz) || 1;
  const x = normal.x + COVER_BREAK.spread * rx / r, z = normal.z + COVER_BREAK.spread * rz / r;
  const n = Math.hypot(x, z) || 1;
  out.x = x / n;
  out.z = z / n;
  return out;
}
