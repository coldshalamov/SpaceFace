// node --max-old-space-size=1024 tools/art/bake-floor-marks.mjs
// Keep the floor mark shader's four independent channels lossless.
import { writeFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { createFloorMarkAtlasData, FLOOR_MARK_BAKE_PATH } from '../../src/render/floorMarks.js';

const { data, width, height } = createFloorMarkAtlasData();
const packed = gzipSync(data, { level: 9 });
await writeFile(new URL('../../' + FLOOR_MARK_BAKE_PATH, import.meta.url), packed);
console.log(`${FLOOR_MARK_BAKE_PATH}  ${width}×${height}  ${packed.length} bytes`);
