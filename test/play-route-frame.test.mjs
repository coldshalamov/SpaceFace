import assert from 'node:assert/strict';
import test from 'node:test';
import { PNG } from 'pngjs';
import { inspectPlayRouteFrames } from '../scripts/lib/playRouteFrame.mjs';

function frame(paint = () => 12) {
  const png = new PNG({ width: 128, height: 96 });
  for (let y = 0; y < png.height; y++) {
    for (let x = 0; x < png.width; x++) {
      const i = (y * png.width + x) * 4;
      png.data.fill(paint(x, y), i, i + 3);
      png.data[i + 3] = 255;
    }
  }
  return PNG.sync.write(png);
}

test('a moving spark on a blank canvas fails the world picture check', () => {
  const spark = x => frame((px, y) => px >= x && px < x + 8 && y >= 34 && y < 42 ? 240 : 12);
  assert.equal(inspectPlayRouteFrames(spark(20), spark(68)).nonblank, false);
});

test('a frozen scene has a world picture but no flight motion', () => {
  const still = frame(x => x % 16 < 8 ? 60 : 105);
  const result = inspectPlayRouteFrames(still, still);
  assert.equal(result.nonblank, true);
  assert.equal(result.moving, false);
});

test('moving scenery passes both picture checks', () => {
  const first = frame(x => x % 16 < 8 ? 60 : 105);
  const second = frame(x => (x + 4) % 16 < 8 ? 60 : 105);
  const result = inspectPlayRouteFrames(first, second);
  assert.equal(result.nonblank, true);
  assert.equal(result.moving, true);
});
