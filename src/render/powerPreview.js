// Row 493 (CRAFT-POWERS): the held-key power preview. Draws the plan from src/data/powerPreview.js
// in the power's own tint: the shapes the release makes (a field ring, the cone wedge, the scoop
// sheet, a throw or drift line, blast rings) and, for every body it moves, a ring plus the
// predicted path ending in an arrowhead. A heavy the field barely moves reads muted; a power that
// cannot fire yet (recharging, empty) draws dim. Presentation only: it never touches sim state.
// Every stroke — rings included — is a flat ribbon of constant width in world units: a WebGL line
// is always one pixel (the busy field effects swallow it), and a scaled ring mesh would fatten with
// the body. One bounded buffer serves all projections, with no per-frame geometry allocation.
import { createVerbMarks } from './verbMarks.js';

const TINT_HEX = Object.freeze({
  amber: 0xf0a33a, red: 0xe04836, blue: 0x4a9de0, orange: 0xe07830, white: 0xf4f1e8,
});
const SHRUG_HEX = 0x8a919c;
const BODY_POOL = 24;      // matches the plan's cap (nearest bodies first)
const RING_POOL = 8;       // field, blast, lock, trap and protected-body rings
const OUTLINE_POOL = 6;    // wedge, sheet and route outlines
const OUTLINE_POINTS = 96;
const PATH_POINTS = 20;    // a field path is 16 points; a blast arrow 2–4
const PATH_HALF_WU = 0.45; // ~0.9 WU stroke
const OUTLINE_HALF_WU = 0.35;
const BODY_RING_HALF_WU = 0.55;
const MARKED_RING_HALF_WU = 0.9;
const AREA_RING_HALF_WU = 0.5;
const BODY_RING_SEGMENTS = 40;
const AREA_RING_SEGMENTS = 96;
const ARROW_LEN_WU = 6;
const ARROW_HALF_WU = 3.2;
const Y = 0.6;
const BLOCKED_DIM = 0.35;
// The path of the throw in hand. It is up through every fast swing, so it stays quieter than the trail
// behind the ball, and it begins where the ball ends.
const DASH_WU = 4;
const DASH_STEP_WU = 8;
const DASH_OPACITY = 0.35;
export const THROW_STUB_WU = 12; // two dashes are left of it when something is right in front of the ball
const ROLE_OPACITY = Object.freeze({
  field: 0.55, blast: 0.7, armed: 0.38, lock: 0.6, trap: 0.5, fold: 0.3, route: 0.5, cable: 0.8,
});

// Four tapered corner ticks, with the original segment angles and gaps. Cache
// direction vectors once. The gaps no longer burn degenerate triangles.
function ticks(segments, fraction) {
  const quarter = segments / 4;
  const stepCount = Math.max(2, Math.floor(quarter * fraction)) + 1;
  const directions = new Float64Array(8 * (stepCount + 1));
  for (let corner = 0, i = 0; corner < 4; corner++) {
    for (let j = 0; j <= stepCount; j++) {
      const angle = ((corner * quarter + j) / segments) * Math.PI * 2 + Math.PI / 4;
      directions[i++] = Math.cos(angle);
      directions[i++] = Math.sin(angle);
    }
  }
  return { stepCount, directions };
}
const BODY = ticks(BODY_RING_SEGMENTS, 0.30);
const AREA = ticks(AREA_RING_SEGMENTS, 0.30);
const DASHED = ticks(AREA_RING_SEGMENTS, 0.22);
const MAX_QUADS = (BODY_POOL + 1) * 4 * BODY.stepCount + BODY_POOL * PATH_POINTS
  + RING_POOL * 4 * AREA.stepCount + OUTLINE_POOL * (OUTLINE_POINTS - 1);
const EMPTY = Object.freeze([]);

export function createPowerPreview({ THREE, scene }) {
  const group = new THREE.Group();
  group.name = 'sf-power-preview-root';
  group.visible = false;
  scene.add(group);

  const p0 = { x: 0, z: 0 };
  let toLocal = null;
  const loc = (x, z) => {
    if (toLocal) toLocal(x, z, p0);
    else { p0.x = x; p0.z = z; }
    return p0;
  };
  const marks = createVerbMarks(THREE, group, loc, MAX_QUADS, { y: Y, depthTest: true, toneMapped: true });
  const rgb = new THREE.Color();
  let ax, az, bx, bz, lastY;
  function edge(join, x0, z0, x1, z1, opacity, y) {
    if (join) marks.quad(bx, bz, x1, z1, x0, z0, ax, az, rgb.r, rgb.g, rgb.b, opacity, opacity, opacity, opacity, lastY, y);
    ax = x0; az = z0; bx = x1; bz = z1; lastY = y;
  }

  function placeRing({ stepCount, directions }, x, z, r, half, hex, opacity, height = 0) {
    rgb.setHex(hex);
    const inner = Math.max(0, r - half), outer = r + half;
    for (let corner = 0, i = 0; corner < 4; corner++) {
      for (let j = 0; j <= stepCount; j++) {
        const c = directions[i++], s = directions[i++];
        const tip = j === 0 || j === stepCount;
        const near = tip ? r : inner, far = tip ? r : outer;
        edge(j > 0, x + c * near, z + s * near, x + c * far, z + s * far, opacity, Y + height);
      }
    }
  }

  function writeRibbon(pts, count, dx, dz, half, closed, opacity, height = 0, heights = null) {
    if (count < 2) return;
    const n = count + (closed ? 1 : 0);
    for (let i = 0; i < n; i++) {
      const a = (Math.max(0, i - 1) % count) * 2, b = (Math.min(n - 1, i + 1) % count) * 2;
      let tx = pts[b] - pts[a], tz = pts[b + 1] - pts[a + 1];
      if (heights && Math.abs(tx) + Math.abs(tz) < 1e-6) { tx = 0; tz = 1; }
      const width = half / (Math.hypot(tx, tz) || 1);
      const at = (i % count) * 2;
      const x = pts[at] + dx, z = pts[at + 1] + dz;
      edge(i > 0, x - tz * width, z + tx * width, x + tz * width, z - tx * width, opacity, Y + (heights?.[i] ?? height));
    }
  }

  const shape = new Float64Array(OUTLINE_POINTS * 2);
  function areaOutline(a, hex, opacity) {
    rgb.setHex(hex);
    if (a.kind === 'wedge') {
      const segs = 30;
      const base = Math.atan2(a.dirZ, a.dirX);
      shape[0] = a.x; shape[1] = a.z;
      let count = 1;
      for (let i = 0; i <= segs; i++) {
        const ang = base - a.half + (2 * a.half * i) / segs;
        shape[count * 2] = a.x + Math.cos(ang) * a.r; shape[count * 2 + 1] = a.z + Math.sin(ang) * a.r; count++;
      }
      return writeRibbon(shape, count, 0, 0, OUTLINE_HALF_WU, true, opacity);
    }
    if (a.kind === 'sheet') {
      const lx = -a.dirZ * a.halfWidth, lz = a.dirX * a.halfWidth;
      const fx = a.dirX * a.length, fz = a.dirZ * a.length;
      shape[0] = a.x + lx; shape[1] = a.z + lz;
      shape[2] = a.x + fx + lx; shape[3] = a.z + fz + lz;
      shape[4] = a.x + fx - lx; shape[5] = a.z + fz - lz;
      shape[6] = a.x - lx; shape[7] = a.z - lz;
      return writeRibbon(shape, 4, 0, 0, OUTLINE_HALF_WU, true, opacity);
    }
    const pts = a.points || EMPTY; // route: an open polyline
    if (a.role === 'cable') {
      const dx = pts[pts.length - 2] - pts[0], dz = pts[pts.length - 1] - pts[1];
      const span = Math.hypot(dx, dz);
      const y = a.heights?.[0] || 0, dy = (a.heights?.at(-1) || 0) - y;
      if (span > ARROW_LEN_WU * 3) for (let i = 1; i <= 2; i++) {
        const t = i / 3;
        marks.arrow(pts[0] + dx * t, pts[1] + dz * t, dx / span, dz / span,
          ARROW_LEN_WU, ARROW_HALF_WU, rgb.r, rgb.g, rgb.b, opacity, Y + y + dy * t);
      }
    }
    return writeRibbon(pts, Math.min(pts.length / 2, OUTLINE_POINTS), 0, 0, OUTLINE_HALF_WU, false, opacity, 0, a.heights);
  }

  // The dashes keep their distance from the ball, so they ride along with it. `seat` puts the path at
  // the ball as drawn this frame, turned as far as the throw has turned since the plan.
  function dashes(plan, pts, seat, hex) {
    rgb.setHex(hex);
    const opacity = DASH_OPACITY * (seat ? seat.level * seat.fade : 1);
    if (!(opacity > 0.002)) return;
    const x = pts[0], z = pts[1], cos = seat ? seat.cos : 1, sin = seat ? seat.sin : 0;
    const ox = seat ? seat.x : x, oz = seat ? seat.z : z;
    const until = Math.max(THROW_STUB_WU, (seat ? seat.reach : plan.length) - plan.radius);
    let along = -plan.radius, left = OUTLINE_POINTS - 1, ux = plan.dirX, uz = plan.dirZ;
    for (let i = 2; i <= pts.length && along < until && left > 0; i += 2) {
      const ax = pts[i - 2] - x, az = pts[i - 1] - z;
      // Drawn longer than it is, for the moment it takes to draw in or as a stub, it goes straight on.
      let length = until - along, dx = ux * length, dz = uz * length;
      if (i < pts.length) {
        dx = pts[i] - x - ax; dz = pts[i + 1] - z - az; length = Math.hypot(dx, dz);
        if (!(length > 0)) continue;
        ux = dx / length; uz = dz / length;
      }
      const end = Math.min(along + length, until);
      for (let k = Math.max(0, Math.floor(along / DASH_STEP_WU)); k * DASH_STEP_WU < end && left > 0; k++) {
        const from = (Math.max(k * DASH_STEP_WU, along) - along) / length;
        const to = (Math.min(k * DASH_STEP_WU + DASH_WU, end) - along) / length;
        if (!(to > from)) continue;
        const x0 = ax + dx * from, z0 = az + dz * from, x1 = ax + dx * to, z1 = az + dz * to;
        marks.seg(ox + x0 * cos - z0 * sin, oz + x0 * sin + z0 * cos,
          ox + x1 * cos - z1 * sin, oz + x1 * sin + z1 * cos, PATH_HALF_WU, rgb.r, rgb.g, rgb.b, opacity);
        left--;
      }
      along += length;
    }
  }

  function bodyPath(m, dx, dz, hex, opacity, height) {
    rgb.setHex(hex);
    const path = m.path || shape;
    if (!m.path) { shape[0] = m.x; shape[1] = m.z; shape[2] = m.toX; shape[3] = m.toZ; }
    const count = m.path ? Math.min(path.length / 2, PATH_POINTS) : 2;
    const ex = path[count * 2 - 2] + dx, ez = path[count * 2 - 1] + dz;
    const sx = path[0] + dx, sz = path[1] + dz;
    if (count < 2 || Math.hypot(ex - sx, ez - sz) < 1) return;
    // The last segment's direction points the arrowhead.
    let bx = path[count * 2 - 4] + dx, bz = path[count * 2 - 3] + dz;
    let ux = ex - bx, uz = ez - bz;
    let ul = Math.hypot(ux, uz);
    if (ul < 1e-6) { ux = ex - sx; uz = ez - sz; ul = Math.hypot(ux, uz) || 1; }
    ux /= ul; uz /= ul;
    writeRibbon(path, count, dx, dz, PATH_HALF_WU, false, opacity, height);
    marks.arrow(ex + ux * ARROW_LEN_WU * 0.35, ez + uz * ARROW_LEN_WU * 0.35, ux, uz,
      ARROW_LEN_WU, ARROW_HALF_WU, rgb.r, rgb.g, rgb.b, Math.min(1, opacity + 0.15), Y + height);
  }

  return {
    group,
    /**
     * @param {ReturnType<import('../data/powerPreview.js').powerPreviewPlan>} plan
     * @param {(x:number, z:number, out:{x:number,z:number}) => {x:number,z:number}} [localize]
     * @param {object} [state] read-only: rings follow each body's live position between plans
     * @param {{x:number,z:number,cos:number,sin:number,level:number,fade:number,reach:number}} [seat] where a
     *   dotted plan's ball is drawn this frame, how far its throw has turned since the plan, how strongly and
     *   how far from the ball's middle to show it
     */
    update(plan, localize = null, state = null, seat = null) {
      toLocal = localize;
      marks.reset();
      if (!plan) {
        group.visible = false;
        marks.flush();
        return false;
      }
      group.visible = true;
      const hex = TINT_HEX[plan.tint] ?? 0xffffff;
      const dim = plan.blocked ? BLOCKED_DIM : 1;

      const entities = state && state.entities && typeof state.entities.get === 'function' ? state.entities : null;
      const moves = plan.moves || EMPTY;
      for (let i = 0; i < moves.length && i < BODY_POOL; i++) {
        const m = moves[i];
        if (!m) continue;
        const live = entities ? entities.get(m.id) : null;
        const dx = live && live.pos ? live.pos.x - m.x : 0;
        const dz = live && live.pos ? live.pos.z - m.z : 0;
        const height = plan.power === 'bomb' ? live?.pos?.y ?? m.y ?? 0 : 0;
        const color = m.shrug ? SHRUG_HEX : hex;
        const ringOpacity = (m.shrug ? 0.45 : m.marked ? 1 : 0.85) * dim;
        const r = Math.max(4, (m.radius || 8) * (m.marked ? 1.35 : 1.2) + 1.5);
        // A Rig arrow predicts travel. Only the live held set earns a grip.
        if (plan.power !== 'rig') placeRing(BODY, m.x + dx, m.z + dz, r, m.marked ? MARKED_RING_HALF_WU : BODY_RING_HALF_WU, color, ringOpacity, height);
        bodyPath(m, dx, dz, color, (m.shrug ? 0.4 : 0.75) * dim, height);
      }
      if (plan.host) {
        const h = plan.host;
        const live = entities ? entities.get(h.id) : null;
        const hx = live && live.pos ? live.pos.x : h.x, hz = live && live.pos ? live.pos.z : h.z;
        placeRing(BODY, hx, hz, Math.max(4, h.radius * 1.3 + 1.5), MARKED_RING_HALF_WU, hex, 0.9 * dim, live?.pos?.y ?? h.y);
      }

      let ri = 0, oi = 0;
      for (const a of plan.areas || EMPTY) {
        if (plan.power === 'pin' && plan.blocked && a.role === 'lock') continue;
        const opacity = (ROLE_OPACITY[a.role] ?? 0.5) * dim;
        if (a.kind !== 'ring') {
          if (oi++ < OUTLINE_POOL) {
            if (plan.dotted) dashes(plan, a.points, seat, hex);
            else areaOutline(a, hex, opacity);
          }
        } else if (a.role === 'casket-risk') {
          if (ri + 1 >= RING_POOL) continue;
          placeRing(AREA, a.x, a.z, a.r, MARKED_RING_HALF_WU, TINT_HEX.red, 0.92 * dim);
          placeRing(AREA, a.x, a.z, a.r + 3, AREA_RING_HALF_WU, TINT_HEX.red, 0.8 * dim);
          ri += 2;
        } else if (ri++ < RING_POOL) {
          if (a.role === 'mite-motion') placeRing(DASHED, a.x, a.z, a.r, AREA_RING_HALF_WU, TINT_HEX.white, 0.7 * dim);
          else placeRing(AREA, a.x, a.z, Math.max(1, a.r), AREA_RING_HALF_WU, hex, opacity, a.y);
        }
      }
      marks.flush();
      return true;
    },
    dispose() {
      scene.remove(group);
      marks.dispose();
    },
  };
}
