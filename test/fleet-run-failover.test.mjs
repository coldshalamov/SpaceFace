import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { receiptBlocksFailover, receiptCommitHash, writeFallbackReceipt } from '../scripts/fleet/fallback-receipt.mjs';
import { clearFailoverForLandedReceipt, createEmberRateLimitScanner, decideEmberFailover, EMBER_END_FAILOVER_HITS, EMBER_FAILOVER_HITS, shouldResumeOnLimit } from '../scripts/fleet/run-policy.mjs';

const HASH = 'abcdef1234567890';

function pushSplit(scanner, text, { stderr = false, size = 23 } = {}) {
  for (let i = 0; i < text.length; i += size) scanner.push(text.slice(i, i + size), { stderr });
  return scanner.end();
}

test('PARTIAL receipt with a landed commit ends the job: no failover, no resume, receipt preserved', (t) => {
  const partialWithHash = `# Receipt CX-test\nResult: PARTIAL\nCommit: ${HASH}\n## Notes\nstopped at half\n`;
  assert.equal(receiptCommitHash(partialWithHash), HASH);
  assert.equal(receiptBlocksFailover(partialWithHash), true);

  // Even three rate-limit hits and an untried route must not hand the packet to a second backend.
  const failover = decideEmberFailover({ hits: EMBER_FAILOVER_HITS, nextRoute: 'ember11b', receiptText: partialWithHash });
  assert.equal(failover.action, 'stop');
  assert.equal(failover.route, undefined);
  assert.equal(decideEmberFailover({ hits: 99, threshold: EMBER_END_FAILOVER_HITS, nextRoute: 'ember11b', receiptText: partialWithHash }).action, 'stop');

  // Retry/resume guard refuses another attempt when the next one starts from a fresh prompt.
  assert.equal(shouldResumeOnLimit({ exitCode: 1, limited: true, receiptText: partialWithHash, sameSession: false }), false);
  assert.equal(shouldResumeOnLimit({ exitCode: 75, limited: true, receiptText: partialWithHash, receiptDone: false, sameSession: false }), false);

  // finish() central guard strips extra.failover, so EXIT.json has no failover and no child spawns.
  const extra = { failover: 'ember11b', attempts: 1 };
  assert.equal(clearFailoverForLandedReceipt(extra, partialWithHash), 'ember11b');
  assert.equal('failover' in extra, false);
  assert.equal(extra.attempts, 1);

  // writeFallbackReceipt preserves the partial receipt byte-identical: written:false, result PARTIAL.
  const dir = mkdtempSync(join(tmpdir(), 'fleet-run-failover-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const receiptPath = join(dir, 'RECEIPT.md');
  writeFileSync(receiptPath, partialWithHash);
  const fb = writeFallbackReceipt({
    runDir: dir,
    packetId: 'CX-test',
    reason: { code: 75, note: 'Rate-limited on ember11; the packet was handed to ember11b.' },
    startedAt: new Date(),
  });
  assert.equal(fb.written, false);
  assert.equal(fb.result, 'PARTIAL');
  assert.equal(fb.why, 'receipt-present');
});

test('PARTIAL with Commit: none or no protocol Result does not block failover', () => {
  const partialNone = '# Receipt CX-test\nResult: PARTIAL\nCommit: none\nfound so far: x\n';
  assert.equal(receiptCommitHash(partialNone), null);
  assert.equal(receiptBlocksFailover(partialNone), false);
  assert.equal(decideEmberFailover({ hits: 3, nextRoute: 'ember11b', receiptText: partialNone }).action, 'failover');
  assert.equal(shouldResumeOnLimit({ exitCode: 1, limited: true, receiptText: partialNone }), true);
  const extra = { failover: 'ember11b' };
  assert.equal(clearFailoverForLandedReceipt(extra, partialNone), '');
  assert.equal(extra.failover, 'ember11b');

  const runnerNone = '# Receipt CX-test (runner-written)\nResult: TIMED OUT\nCommit: none recorded since the run started (shared tree)\n';
  assert.equal(receiptCommitHash(runnerNone), null);
  assert.equal(receiptBlocksFailover(runnerNone), false);

  const noProtocol = '# Receipt CX-test\nnotes only\n';
  assert.equal(receiptCommitHash(noProtocol), null);
  assert.equal(receiptBlocksFailover(noProtocol), false);
  assert.equal(decideEmberFailover({ hits: 3, nextRoute: 'ember11b', receiptText: noProtocol }).action, 'failover');
  assert.equal(shouldResumeOnLimit({ exitCode: 1, limited: true, receiptText: noProtocol }), true);

  // A commit line without a protocol Result, and a hash in the body, never count.
  assert.equal(receiptCommitHash('Commit: abc1234\n'), null);
  const inProgress = '# Receipt CX-test\nResult: in progress\nCommit: abc1234\n';
  assert.equal(receiptBlocksFailover(inProgress), false);
  assert.equal(decideEmberFailover({ hits: 3, nextRoute: 'ember11b', receiptText: inProgress }).action, 'failover');
  const bodyHash = `# Receipt CX-test\nResult: PARTIAL\nCommit: none\nlanded ${HASH} earlier\n`;
  assert.equal(receiptCommitHash(bodyHash), null);
  assert.equal(receiptBlocksFailover(bodyHash), false);
});

test('every protocol Result with a 7-40 hex Commit hash blocks failover; DONE stops', () => {
  for (const result of ['DONE', 'PARTIAL', 'FAILED', 'BLOCKED', 'CRASHED', 'TIMED OUT']) {
    const text = `# Receipt CX-test\nResult: ${result}\nCommit: ${HASH}\n`;
    assert.equal(receiptBlocksFailover(text), true, result);
    assert.equal(decideEmberFailover({ hits: 3, nextRoute: 'ember11b', receiptText: text }).action, 'stop', result);
    assert.equal(shouldResumeOnLimit({ exitCode: 1, limited: true, receiptText: text, sameSession: false }), false, result);
  }
  assert.equal(receiptCommitHash('# Receipt\nResult: DONE\nCommit: abc123\n'), null, '6 hex chars is not a commit hash');
  assert.equal(receiptCommitHash('# Receipt\nResult: DONE\nCommit: abc1234\n'), 'abc1234');

  const doneNoCommit = '# Receipt CX-test\nResult: DONE\nCommit: none\n';
  assert.equal(decideEmberFailover({ hits: 3, nextRoute: 'ember11b', receiptText: doneNoCommit }).action, 'stop');
  assert.equal(shouldResumeOnLimit({ exitCode: 1, limited: true, receiptText: doneNoCommit }), false);
  assert.equal(decideEmberFailover({ hits: 3, nextRoute: 'ember11b', receiptDone: true }).action, 'stop');
});

test('same-session resume after a limit resumes a landed PARTIAL receipt; DONE still stops', () => {
  const partialWithHash = `# Receipt CX-test\nResult: PARTIAL\nCommit: ${HASH}\n## Notes\nstopped at half\n`;
  assert.equal(shouldResumeOnLimit({ exitCode: 1, limited: true, receiptText: partialWithHash, sameSession: true }), true);
  assert.equal(shouldResumeOnLimit({ exitCode: 75, limited: true, receiptText: partialWithHash, receiptDone: false, sameSession: true }), true);
  const doneWithHash = `# Receipt CX-test\nResult: DONE\nCommit: ${HASH}\n`;
  assert.equal(shouldResumeOnLimit({ exitCode: 1, limited: true, receiptText: doneWithHash, sameSession: true }), false);
  assert.equal(shouldResumeOnLimit({ exitCode: 1, limited: true, receiptText: partialWithHash, receiptDone: true, sameSession: true }), false);
  assert.equal(shouldResumeOnLimit({ exitCode: 0, limited: true, receiptText: partialWithHash, sameSession: true }), false);
  assert.equal(shouldResumeOnLimit({ exitCode: 1, limited: false, receiptText: partialWithHash, sameSession: true }), false);
});

test('Ember scanner ignores a diff of run.mjs, grep-numbered output and indented tool text (0 hits)', () => {
  const diffText = [
    'diff --git a/scripts/fleet/run.mjs b/scripts/fleet/run.mjs',
    'index c452040..eee7b46 100644',
    '--- a/scripts/fleet/run.mjs',
    '+++ b/scripts/fleet/run.mjs',
    '@@ -478,8 +478,12 @@ function launch(resume) {',
    "-      limitHits += (t.match(/rate_limit_error|Rate limit exceeded|quota exhausted|API error 429/gi) || []).length;",
    "+      const phrases = ['rate_limit_error', 'Rate limit exceeded', 'quota exhausted', 'API error 429'];",
    '+      // Count only CLI lines: rate_limit_error / Rate limit exceeded / quota exhausted / API error 429',
    '     if (limitHits >= 3 && !receiptFinished()) {',
    '   Error: rate_limit_error: Rate limit exceeded. Please try again later.',
    '  ! retrying (attempt 2): rate_limit_error: Rate limit exceeded. Please try again later.',
    '479: limitHits += rate_limit_error Rate limit exceeded quota exhausted API error 429',
    '480:Error: rate_limit_error: Rate limit exceeded. Please try again later.',
    '481:! retrying (attempt 2): API error 429',
    '    Error: rate_limit_error: Rate limit exceeded. Please try again later.',
    '    ! retrying (attempt 2): API error 429',
    'Structured: {"type":"error","message":"rate_limit_error"}',
  ].join('\r\n') + '\r\n';
  for (const stderr of [false, true]) {
    const scanner = createEmberRateLimitScanner();
    const hits = pushSplit(scanner, diffText, { stderr, size: 31 });
    assert.equal(hits, 0, `stderr=${stderr}`);
    assert.equal(scanner.hits, 0);
    assert.equal(decideEmberFailover({ hits: scanner.hits, nextRoute: 'ember11b', receiptText: '' }).action, 'none');
  }
});

test('3 real opencode retry lines split across chunks hit 3 and fail over when no receipt blocks', () => {
  const lines = [
    '! retrying (attempt 2): rate_limit_error: Rate limit exceeded. Please try again later.',
    '! retrying (attempt 3): rate_limit_error: Rate limit exceeded. Please try again later.',
    '! retrying (attempt 4): rate_limit_error: Rate limit exceeded. Please try again later.',
  ].join('\r\n') + '\r\n';
  const scanner = createEmberRateLimitScanner();
  assert.equal(pushSplit(scanner, lines, { size: 17 }), 3);
  assert.equal(scanner.hits, 3);

  assert.equal(decideEmberFailover({ hits: scanner.hits, nextRoute: 'ember11b', receiptText: '' }).action, 'failover');
  const partialNone = '# Receipt CX-test\nResult: PARTIAL\nCommit: none\n';
  const d = decideEmberFailover({ hits: scanner.hits, nextRoute: 'ember11b', receiptText: partialNone });
  assert.equal(d.action, 'failover');
  assert.equal(d.route, 'ember11b');

  const two = createEmberRateLimitScanner();
  two.push(lines.split('\r\n').slice(0, 2).join('\r\n') + '\r\n');
  assert.equal(two.hits, 2);
  assert.equal(decideEmberFailover({ hits: two.hits, nextRoute: 'ember11b', receiptText: '' }).action, 'none');
});

test('CLI error lines count once; tool errors do not', () => {
  for (const line of [
    'Error: rate_limit_error: Rate limit exceeded. Please try again later.',
    'Error: Rate limit exceeded. Please try again later.',
    'Error: API error 429 too many requests',
    'Error: quota exhausted for this window',
    'Error: model failed: API error 429 too many requests',
  ]) {
    const s = createEmberRateLimitScanner();
    s.push(line + '\n');
    assert.equal(s.hits, 1, line);
  }
  for (const line of [
    'Error: Command failed: curl https://example.test (API error 429)',
    'Error: File not found: rate_limit_error.log',
    'Error: model failed: Command failed: API error 429',
  ]) {
    const s = createEmberRateLimitScanner();
    s.push(line + '\n');
    assert.equal(s.hits, 0, line);
  }
});

test('muse CLI failure lines and structured error events count; non-error JSON does not', () => {
  const muse = createEmberRateLimitScanner();
  muse.push('agent loop failed: model failed: API error 429 too many requests (rate_limit_error)\n');
  assert.equal(muse.hits, 1);
  const museShort = createEmberRateLimitScanner();
  museShort.push('model failed: quota exhausted\n');
  assert.equal(museShort.hits, 1);
  const overloaded = createEmberRateLimitScanner();
  overloaded.push('! retrying (attempt 2): server_error: The inference service is overloaded. Please try again later.\n');
  assert.equal(overloaded.hits, 1);
  const overloadedTool = createEmberRateLimitScanner();
  overloadedTool.push('  Error: overloaded\n');
  assert.equal(overloadedTool.hits, 0);

  const jsonError = createEmberRateLimitScanner();
  jsonError.push('{"type":"error","message":"rate_limit_error: Rate limit exceeded"}\n');
  assert.equal(jsonError.hits, 1);
  const jsonErrorField = createEmberRateLimitScanner();
  jsonErrorField.push('{"error":{"message":"API error 429 too many requests"}}\n');
  assert.equal(jsonErrorField.hits, 1);
  const jsonText = createEmberRateLimitScanner();
  jsonText.push('{"type":"text","content":"rate_limit_error Rate limit exceeded quota exhausted API error 429"}\n');
  assert.equal(jsonText.hits, 0);
  const jsonTool = createEmberRateLimitScanner();
  jsonTool.push('{"type":"tool_result","content":"Error: Command failed: API error 429"}\n');
  assert.equal(jsonTool.hits, 0);
});

test('end-of-run close branch fails over only on a trailing CLI error line (threshold >=1)', () => {
  const scanner = createEmberRateLimitScanner();
  scanner.push('Error: rate_limit_error: Rate limit exceeded. Please try again later.\n');
  assert.equal(scanner.hits, 1);
  assert.equal(scanner.trailingHits, 1);
  assert.equal(scanner.end(), 1);

  const endDecision = decideEmberFailover({ hits: scanner.trailingHits, threshold: EMBER_END_FAILOVER_HITS, nextRoute: 'ember11b', receiptText: '' });
  assert.equal(endDecision.action, 'failover');
  assert.equal(endDecision.route, 'ember11b');

  // The same single hit is below the mid-run threshold of 3.
  assert.equal(EMBER_END_FAILOVER_HITS, 1);
  assert.equal(decideEmberFailover({ hits: scanner.hits, threshold: EMBER_FAILOVER_HITS, nextRoute: 'ember11b', receiptText: '' }).action, 'none');
});

test('an early recovered overload line does not fail over at close; whole-attempt hits still drive mid-run failover', () => {
  const recovered = createEmberRateLimitScanner();
  recovered.push('! retrying (attempt 2): server_error: The inference service is overloaded. Please try again later.\n');
  recovered.push('I fixed the parser and committed part one.\n');
  recovered.push('\n');
  assert.equal(recovered.hits, 1);
  assert.equal(recovered.trailingHits, 0);
  assert.equal(decideEmberFailover({ hits: recovered.trailingHits, threshold: EMBER_END_FAILOVER_HITS, nextRoute: 'ember11b', receiptText: '' }).action, 'none');

  // An empty line after a limit line does not reset the trailing counter.
  const blank = createEmberRateLimitScanner();
  blank.push('Error: rate_limit_error: Rate limit exceeded. Please try again later.\n\n');
  assert.equal(blank.hits, 1);
  assert.equal(blank.trailingHits, 1);

  // Three limit lines spread across the attempt fail over mid-run even after recovery.
  const midRun = createEmberRateLimitScanner();
  midRun.push('! retrying (attempt 2): overloaded\nrecovered output\n');
  midRun.push('! retrying (attempt 3): overloaded\nrecovered output\n');
  midRun.push('! retrying (attempt 4): overloaded\nstill working\n');
  assert.equal(midRun.hits, 3);
  assert.equal(midRun.trailingHits, 0);
  assert.equal(decideEmberFailover({ hits: midRun.trailingHits, threshold: EMBER_END_FAILOVER_HITS, nextRoute: 'ember11b', receiptText: '' }).action, 'none');
  assert.equal(decideEmberFailover({ hits: midRun.hits, threshold: EMBER_FAILOVER_HITS, nextRoute: 'ember11b', receiptText: '' }).action, 'failover');
});

test('ANSI colour codes around ! retrying still count, including CRLF split across chunks', () => {
  const scanner = createEmberRateLimitScanner();
  scanner.push('\u001b[31m! retrying (attempt 2): rate_limit_error: Rate limit exceeded. Please try again later.\u001b[0m\r');
  scanner.push('\n');
  assert.equal(scanner.hits, 1);

  const stderrLower = createEmberRateLimitScanner();
  stderrLower.push('error: rate_limit_error: Rate limit exceeded\n', { stderr: true });
  assert.equal(stderrLower.hits, 1);
  const stdoutLower = createEmberRateLimitScanner();
  stdoutLower.push('error: rate_limit_error: Rate limit exceeded\n', { stderr: false });
  assert.equal(stdoutLower.hits, 0);

  // stdout and stderr partial buffers do not corrupt each other
  const mixed = createEmberRateLimitScanner();
  mixed.push('! retrying (attempt 2): rate_', { stderr: false });
  mixed.push('Error: rate_limit_error: Rate limit exceeded\n', { stderr: true });
  mixed.push('limit_error: Rate limit exceeded\n', { stderr: false });
  assert.equal(mixed.hits, 2);
});
