// 2026-12-06: the presented-pose-age recorder's pause watcher is telemetry; it must never keep a process alive.
import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const recorderUrl = pathToFileURL(fileURLToPath(new URL('../src/render/poseAgeRecorder.js', import.meta.url))).href;

test('a dev-build process that records one presented frame still exits on its own', () => {
  const script = `import(${JSON.stringify(recorderUrl)}).then((m) => {
    m.recordPresentedPoseAge({ mode: 'flight', timeScale: 1, simTime: 1, entities: new Map() }, new Map(), null);
    console.log('recorded');
  });`;
  const child = spawnSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8', timeout: 10_000 });
  assert.equal(child.error, undefined, `the process did not exit within 10 s: the pause watcher held it open (${child.error && child.error.code})`);
  assert.equal(child.status, 0, child.stderr);
  assert.match(child.stdout, /recorded/);
});
