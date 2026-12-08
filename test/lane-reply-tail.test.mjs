import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { bootSimHost } from '../scripts/test-kit/simHost.mjs';

const TIMING = new Set(['arrivalNs', 'workMs', 'drainMs', 'stepsMs', 'tailMs', 'packMs', 'boundaryMs', 'sendNs',
  'domainDiffMs', 'systemProfile']);

function digest(replies) {
  const hash = createHash('sha256');
  for (const reply of replies) {
    hash.update(JSON.stringify(reply, (key, value) => (TIMING.has(key) ? undefined : value)));
  }
  return hash.digest('hex');
}

async function run(profile) {
  const h = await bootSimHost({
    seed: 4242, boot: { kind: 'adventure' }, systemProfile: profile,
    initExtra: { combatDrawTransport: 'transfer' }, hostOptions: { onFlightCommit() {} },
  });
  await h.enterFlight({ steps: 1 });
  const replies = [];
  for (let i = 0; i < 100; i++) {
    h.onDirective = (directive) => { directive.replyDetail = i % 6 === 0; };
    replies.push(await h.send(6));
  }
  const { getSimStepProfiler } = await import('../src/core/simStepProfiler.js');
  return { digest: digest(replies), rows: getSimStepProfiler().snapshot().systems.map((row) => row.id) };
}

// One host per process (capital boss owner is a singleton), so each arm runs as a child.
const child = process.env.LANE_REPLY_TAIL_CHILD;
if (child) {
  const result = await run(child === 'on');
  console.log('RESULT ' + JSON.stringify(result));
  process.exit(0);
}

function arm(mode) {
  const out = execFileSync(process.execPath, [fileURLToPath(import.meta.url)], {
    env: { ...process.env, LANE_REPLY_TAIL_CHILD: mode }, encoding: 'utf8', maxBuffer: 1 << 26 });
  const line = out.split(String.fromCharCode(10)).find((row) => row.startsWith('RESULT '));
  return JSON.parse(line.trim().slice(7));
}

test('the bench defaults to the player build reply shape and keeps one A/B switch', () => {
  const text = readFileSync(new URL('../scripts/bench-sim-fight.mjs', import.meta.url), 'utf8');
  assert.match(text, /const ORDINARY_REPLIES = argv\['full-replies'\] !== true;/);
  assert.match(text, /combatDrawTransport: 'transfer'/);
  assert.doesNotMatch(text, /argv\['ordinary-replies'\]/);
});

test('reply row instrumentation changes no reply content over 600 ticks, and names the tail rows', () => {
  const off = arm('off');
  const on = arm('on');
  assert.equal(on.digest, off.digest);
  for (const id of ['vitals', 'aux', 'domains', 'events', 'spawnInfo']) {
    assert.ok(on.rows.includes(`lane.reply.${id}`), `missing row lane.reply.${id}`);
  }
});
