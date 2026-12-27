import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../scripts/engine/render-port/costs.mjs', import.meta.url));
const run = (...paths) => spawnSync(process.execPath, [cli, ...paths], { encoding: 'utf8' });
const row = p95 => ({ count: 10, p95 });

function fixture(t, modes) {
  const dir = mkdtempSync(join(tmpdir(), 'flight-costs-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, 'report.json'), JSON.stringify({ flightCadenceEvidence: modes }));
  return dir;
}

test('directory and file captures keep worker waits and stale pictures out of CPU rankings', t => {
  const a = fixture(t, { SWARM: {
    status: 'captured', measuredMs: 8000, submits: 240, pace: .95, leadingWaitMs: 80,
    frameGroups: [{ group: 'renderPrepareMs', ...row(4) }, { group: 'renderDrawMs', ...row(7) },
      { group: 'renderPostMs', ...row(5) }, { group: 'uiMs', ...row(0) }],
    callbackWork: row(12), pictureAgeAtSubmitMs: row(90), intervalMs: { ...row(28), p99: 33, max: 56 },
    workerReplyGroups: { stallMs: row(80), stepsMs: row(3), packMs: row(1), steps: row(6) },
    attributionTruncated: { replies: true, frames: false },
  } });
  const b = fixture(t, { ADVENTURE: { status: 'captured', frameGroups: [{ group: 'renderPrepareMs', ...row(9) }] } });
  const { status, stdout, stderr } = run(a, join(b, 'report.json'));
  assert.equal(status, 0, stderr);
  assert.match(stdout, /SWARM .*30 submits\/s .*0.95x.*PARTIAL replies/);
  assert.match(stdout, /prepare 4 .*draw 7 .*apply — .*UI 0 .*post inside draw 5.*callback 12 .*largest draw/);
  assert.match(stdout, /steps 3 .*pack 1 .*6 steps\/reply.*largest steps/);
  assert.match(stdout, /28\/33\/56 .*edge waits 80\/— .*stall p95 80 .*picture age p95 90/);
  assert.match(stdout, /ADVENTURE[\s\S]*largest prepare[\s\S]*adv-helios-traffic-t800/);
});

test('empty or interrupted captures cannot report successful timings', t => {
  const result = run(fixture(t, {}), fixture(t, { SWARM: { status: 'incomplete', interruption: 'page-hidden' } }));
  assert.equal(result.status, 1);
  assert.match(result.stderr, /no flightCadenceEvidence/);
  assert.match(result.stdout, /SWARM incomplete page-hidden/);
  assert.doesNotMatch(result.stdout, /submits\/s/);
});
