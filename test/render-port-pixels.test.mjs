import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';

const cli = fileURLToPath(new URL('../scripts/engine/render-port/pixels.mjs', import.meta.url));

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'sf-pixels-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  let id = 0;
  function frame(edit = () => {}, size = 160) {
    const image = new PNG({ width: size, height: size });
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) image.data.set([x, y, 100, 255], 4 * (y * size + x));
    }
    edit(image.data, (x, y) => 4 * (y * size + x));
    const path = join(dir, `${id++}.png`);
    writeFileSync(path, PNG.sync.write(image));
    return path;
  }
  return frame;
}

function check(status, pattern, ...args) {
  const result = spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8' });
  const line = (result.stdout + result.stderr).trim();
  assert.equal(result.status, status, line);
  assert.doesNotMatch(line, /[\r\n]/);
  assert.match(line, pattern);
}

test('allows 4/255 noise and two outliers per 16x16 tile, catches a third even in one channel', t => {
  const frame = fixture(t), before = frame();
  const noisy = n => frame((data, at) => {
    for (let i = 2; i < data.length; i += 4) data[i] += 4;
    for (let x = 0; x < n; x++) data[at(48 + x, 64) + 2]++;
  });
  check(0, /^PASS pixels/, before, noisy(2));
  check(1, /^FAIL pixels .*worst=1\.17%\/1%@48,64/, before, noisy(3));
});

test('distributed changes fail above 0.1% even if every tile passes', t => {
  const frame = fixture(t), before = frame(undefined, 100);
  const spread = n => frame((data, at) => {
    for (let i = 0; i < n; i++) data[at(2 + i % 6 * 17, 2 + Math.floor(i / 6) * 17)] += 10;
  }, 100);
  check(0, /changed=0\.1000%/, before, spread(10));
  check(1, /changed=0\.1100%/, before, spread(11));
});

test('ROI isolates the selected pixels, including alpha drift on the bottom-right edge', t => {
  const frame = fixture(t), before = frame();
  const after = frame((data, at) => {
    for (let y = 157; y < 160; y++) data[at(159, y) + 3] -= 8;
  });
  check(0, /^PASS pixels roi=/, before, after, '--roi=0,0,159,160');
  check(1, /^FAIL pixels .*@143,143/, before, after, '--roi=127,127,33,33');
});

test('ignores hidden RGB and rejects blank captures or blank regions on either side', t => {
  const frame = fixture(t), before = frame();
  const hidden = blue => frame((data, at) => {
    for (let x = 0; x < 160; x++) data.set([x, 50, blue, 0], at(x, 0));
  });
  check(0, /^PASS pixels .*changed=0\.0000%/, hidden(0), hidden(255));
  check(2, /blank before/, frame(data => data.fill(255)), before);
  check(2, /blank after/, before, hidden(0), '--roi=0,0,160,1');
});

test('requires comparable dimensions, valid PNGs and one in-bounds positive integer ROI', t => {
  const frame = fixture(t), before = frame();
  check(2, /size mismatch/, before, frame(undefined, 100), '--roi=0,0,50,50');
  check(2, /^ERROR pixels /, before, cli);
  for (const roi of ['2,0,159,80', '0,0,1,0', '0,1.5,30,40']) {
    check(2, /^ERROR pixels /, before, before, '--roi=' + roi);
  }
});
