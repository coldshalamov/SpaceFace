// Made-up light rows in the render table's own shape, for the UI bench and the Node checks.
import { RENDER_LIGHT_STRIDE } from '../src/core/renderTable.js';

/** layout.blood: state = class + 8 * phase + 64 * pattern. */
export const lightState = (kind = 1, phase = 0, pattern = 0) => kind + 8 * phase + 64 * pattern;

/** A display-fence slot from plain rows, positions given in world wu; `origin` is the table's. */
export function lightSlot(rows, origin = { x: 0, z: 0 }) {
  const light = new Float32Array(rows.length * RENDER_LIGHT_STRIDE);
  rows.forEach((row, i) => {
    const at = i * RENDER_LIGHT_STRIDE;
    light[at] = row.slot ?? i;
    light[at + 1] = row.gen ?? 0;
    light[at + 2] = row.x - origin.x;
    light[at + 3] = row.z - origin.z;
    light[at + 7] = row.state ?? lightState();
    light[at + 10] = row.warn ?? 0;
    light[at + 11] = (row.tx ?? row.x) - origin.x;
    light[at + 12] = (row.tz ?? row.z) - origin.z;
    light[at + 17] = row.reach ?? 0;
  });
  return { light, lightCount: rows.length, lightOriginX: origin.x, lightOriginZ: origin.z };
}

/**
 * A seeded crowd round `pilot`: a heavy press from one quarter, a thinner ring everywhere, and a few
 * attacks nearly landed.
 */
export function crowdFixtureSlot(count, pilot = { x: 0, z: 0 }, seed = 7, sniperWu = 1900) {
  let s = seed >>> 0 || 1;
  const random = () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
  const rows = [];
  for (let i = 0; i < count; i++) {
    const press = i % 3 !== 0;
    const angle = press ? 0.5 + (random() - 0.5) * 1.3 : random() * Math.PI * 2;
    const d = press ? 260 + random() * 900 : 160 + random() * 2000;
    const row = { x: pilot.x + Math.cos(angle) * d, z: pilot.z + Math.sin(angle) * d };
    // Three snipers on their last third, standing well out, aimed at the hull.
    if (i < 3) {
      const from = 2.2 + i * 1.7;
      Object.assign(row, { x: pilot.x + Math.cos(from) * sniperWu, z: pilot.z + Math.sin(from) * sniperWu,
        state: lightState(1, 1, 5), warn: 0.85, tx: pilot.x, tz: pilot.z });
    }
    rows.push(row);
  }
  return lightSlot(rows, pilot);
}
