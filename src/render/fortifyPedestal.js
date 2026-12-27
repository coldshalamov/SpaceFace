import * as THREE from 'three';

// A pair of cast forks bears on a common cross-pin. The slot goes all the way
// through the arm and opens again between the two steel teeth on the deck.
// Both castings and machined faces join the device's existing material batches.
export function addPedestal(add, legCount, {
  angleOffset = 0, legReach, collarTeeth, collarOuter, collarFamily = 1, seatRadius = .33,
}) {
  const parts = [0, 1].map(() => ({ position: [], uv: [], index: [] }));
  const iron = parts[0], steel = parts[1];
  const quad = [0, 0, 1, 0, 1, 1, 0, 1];
  const shoulder = [0, 0, .72, 0, 1, .28, 1, 1, 0, 1];
  function face(part, points) {
    const base = part.position.length / 3;
    part.uv.push(...(points.length === 4 ? quad : shoulder));
    for (let i = 0; i < points.length; i++) {
      part.position.push(...points[i]);
      if (i > 1) part.index.push(base, base + i - 1, base + i);
    }
  }

  // One shoulder profile instead of stacked closed disks. Leave a dark
  // undercut where the tooth tips overhang the bearing.
  function turn(part, count, profile, bottom, top) {
    const rings = profile.map(([radius, y]) => Array.from({ length: count }, (_, i) => {
      const a = i * 2 * Math.PI / count;
      const r = typeof radius === 'number' ? radius : radius(i);
      return [r * Math.cos(a), y, r * Math.sin(a)];
    }));
    for (let j = 1; j < rings.length; j++) {
      const low = rings[j - 1], high = rings[j];
      for (let i = 0; i < count; i++) {
        const k = (i + 1) % count;
        face(part, [low[i], high[i], high[k], low[k]]);
      }
    }
    // All contours are star-shaped. The pinched valleys between teeth
    // rule out a fan from a point on the rim.
    for (const ring of [rings[0], rings.at(-1)]) {
      if (ring === rings[0] ? !bottom : !top) continue;
      const start = part.position.length / 3;
      const y = ring[0][1];
      part.position.push(0, y, 0);
      part.uv.push(.5, .5);
      for (const p of ring) {
        part.position.push(...p);
        part.uv.push(.5 + p[0], .5 + p[2]);
      }
      for (let i = 0; i < count; i++) {
        const a = start + 1 + i, b = start + 1 + (i + 1) % count;
        if (ring === rings[0]) part.index.push(start, a, b);
        else part.index.push(start, b, a);
      }
    }
  }
  turn(iron, 12, [[.37, -.062], [.436, -.006], [.436, .096], [.352, .138], [.305, .17]], true, false);
  const tooth = i => collarOuter - (i % 4 < 2 ? 0 : .06);
  turn(parts[collarFamily], collarTeeth * 4, [[tooth, .161], [tooth, .229]], true, true);
  turn(iron, 12, [[seatRadius, .222], [seatRadius, .269], [.27, .309]], false, true);

  for (let leg = 0; leg < legCount; leg++) {
    const a = angleOffset + leg * 2 * Math.PI / legCount;
    const c = Math.cos(a), s = Math.sin(a);
    const pin = legReach - .038;
    for (const side of [-1, 1]) {
      // Stations along the arm: reach, bottom, crown, inside and outside
      // edges. Abrasion picks out the shoulder of each arm and the chisel edge.
      function casting(stations, bevel) {
        const rows = stations.map(([x, low, high, inner, outer]) => {
          const at = (y, z) => [c * x - s * z * side, y, s * x + c * z * side];
          const row = [at(high, inner), at(high, outer - bevel)];
          if (bevel) row.push(at(high - bevel, outer));
          row.push(at(low, outer), at(low, inner));
          return row;
        });
        const wall = (part, points) => face(part, side > 0 ? points : points.reverse());
        for (let j = 1; j < rows.length; j++) {
          const lo = rows[j - 1], hi = rows[j];
          for (let i = 0; i < lo.length; i++) {
            const k = (i + 1) % lo.length;
            const polished = bevel ? i === 1 || (i === 0 && j === 2) : j === rows.length - 1 && i === 0;
            wall(polished ? steel : iron, [lo[i], lo[k], hi[k], hi[i]]);
          }
        }
        wall(iron, rows[0].reverse());
        wall(iron, rows.at(-1));
      }
      casting([
        [.295, -.033, .09, .075, .203],
        [.463, -.064, .145, .11, .222],
        [.615, -.081, .107, .083, .18],
        [pin + .047, -.098, .008, .041, .123],
      ], .033);
      casting([
        [pin - .105, -.1745, -.097, .014, .104],
        [pin - .034, -.1745, -.064, .014, .168],
        [pin + .104, -.1745, -.064, .026, .168],
        [pin + .18, -.1745, -.132, .047, .117],
      ], 0);
    }
    const axle = { x: c * pin, y: -.042, z: s * pin, rx: Math.PI / 2, ry: -a };
    add(1, new THREE.CylinderGeometry(.063, .063, .36, 8), axle);
    add(0, new THREE.CylinderGeometry(.039, .039, .392, 6), axle);
  }
  parts.forEach(({ position, uv, index }, family) => {
    const g = new THREE.BufferGeometry().setIndex(index);
    g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.computeVertexNormals();
    add(family, g);
  });
}
