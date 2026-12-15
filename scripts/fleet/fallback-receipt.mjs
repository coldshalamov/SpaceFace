// Runner-written fallback receipt (CX-fleet-runner-never-lose-a-run): a fleet run that times out,
// is killed, or dies without its agent writing RECEIPT.md still leaves a record of its work.
// The runner (scripts/fleet/run.mjs) calls writeFallbackReceipt() at the single place every run
// ends. A real agent receipt is never overwritten: any existing RECEIPT.md whose Result line reads
// DONE / PARTIAL / FAILED / TIMED OUT / CRASHED / BLOCKED is left byte-identical. (BLOCKED is a real
// final receipt even though the packet's list omits it; overwriting it would destroy the agent's
// stated blocker.) The fallback names the commits made since the run started, the new working-tree
// changes (same new-dirt logic CHANGED.txt uses), and the tail of the agent's own output.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const PRESERVED = /Result:\**\s*(TIMED\s+OUT|DONE|PARTIAL|FAILED|BLOCKED|CRASHED)\b/i;

/** The preserved Result word of a receipt text, or null when it has none. */
export function receiptResult(text) {
  const m = PRESERVED.exec(String(text || '').slice(0, 2000));
  return m ? m[1].replace(/\s+/g, ' ').toUpperCase() : null;
}

/** The commit hash on a receipt's Commit: line (the protocol's second line), or null for
 *  "none", a missing line, or a receipt with no Result. A hash mentioned in the body never
 *  counts: only the Commit: line says the run landed work. */
export function receiptCommitHash(text) {
  const head = String(text || '').slice(0, 2000);
  if (receiptResult(text) === null) return null;
  const m = /^Commit:\s*(.+)$/im.exec(head);
  if (!m) return null;
  const value = m[1].replace(/\*\*/g, '').replace(/`/g, '').trim();
  if (!value || /^none\b/i.test(value)) return null;
  const hash = /(?<![0-9a-f])[0-9a-f]{7,40}(?![0-9a-f])/i.exec(value);
  return hash ? hash[0] : null;
}

/** A receipt that records landed work ends the job: the runner must neither fail the packet
 *  over to another backend nor resume it, because a second attempt would redo the committed
 *  work. Applies to a PARTIAL receipt as much as a DONE one: failover is only for attempts
 *  that made no commit. */
export function receiptBlocksFailover(text) {
  return receiptResult(text) !== null && receiptCommitHash(text) !== null;
}

export function stripAnsi(text) {
  return String(text || '')
    .replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, '')
    .replace(/\u001b\][^\u0007]*(\u0007|\u001b\\)/g, '')
    .replace(/\u001b[@-Z\\-_]/g, '')
    .replace(/\r/g, '');
}

function git(repo, args) {
  // trimEnd only: `git status --porcelain` lines start with a space for unstaged changes, and
  // trimming the whole output would eat the first line's prefix and corrupt its path.
  try { return execFileSync('git', args, { cwd: repo, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 }).trimEnd(); }
  catch { return ''; }
}

function resultLabel(reason) {
  if (typeof reason === 'string' && reason.trim()) return { label: reason.trim(), note: '' };
  const r = reason && typeof reason === 'object' ? reason : {};
  const note = r.note || '';
  if (r.label) return { label: String(r.label), note };
  if (r.code === 124 || r.kind === 'timeout' || r.timedOut) return { label: 'TIMED OUT', note };
  if (r.code != null && Number(r.code) !== 0) return { label: `CRASHED code ${r.code}`, note };
  return { label: 'FAILED', note };
}

/**
 * Write RECEIPT.md into runDir unless a real one is already there.
 * reason: { code } | { label, note } | string. startedAt: Date or ISO string of the run start.
 * headBefore/beforeStatus are the runner's start-of-run git snapshot (precise new-dirt logic);
 * without them the writer falls back to `git log --since=<startedAt>` and the full status.
 * logText: the runner's in-memory tail of agent output, merged with run.log on disk.
 * Returns { written, result, ... } — written=false when an agent receipt was preserved.
 */
export function writeFallbackReceipt({ runDir, packetId, reason = '', startedAt = null, headBefore = '', beforeStatus = '', repo = process.cwd(), logText = '', tailLines = 60 } = {}) {
  if (!runDir) return { written: false, why: 'no runDir' };
  const receiptPath = join(runDir, 'RECEIPT.md');
  if (existsSync(receiptPath)) {
    let existing = '';
    try { existing = readFileSync(receiptPath, 'utf8'); } catch { /* unreadable counts as no real receipt */ }
    const kept = receiptResult(existing);
    if (kept) return { written: false, why: 'receipt-present', result: kept };
  }
  const { label, note } = resultLabel(reason);

  const headNow = git(repo, ['rev-parse', 'HEAD']);
  let commits = '';
  if (headBefore && headNow && headBefore !== headNow) commits = git(repo, ['log', '--format=%h %s', `${headBefore}..${headNow}`]);
  if (!commits && startedAt) {
    const since = startedAt instanceof Date ? startedAt.toISOString() : String(startedAt);
    commits = git(repo, ['log', '--format=%h %s', `--since=${since}`]);
  }

  const beforeSet = new Set(String(beforeStatus || '').split('\n').filter(Boolean));
  const after = git(repo, ['status', '--porcelain']);
  const newLines = after ? after.split('\n').filter((l) => l && !beforeSet.has(l)) : [];
  const paths = newLines.map((l) => {
    let p = l.slice(3).trim();
    if (p.includes(' -> ')) p = p.split(' -> ').pop().trim();
    if (p.startsWith('"') && p.endsWith('"')) p = p.slice(1, -1);
    return p;
  }).filter(Boolean);
  const stat = paths.length ? git(repo, ['diff', '--stat', 'HEAD', '--', ...paths]) : '';

  let fileText = '';
  try { fileText = readFileSync(join(runDir, 'run.log'), 'utf8'); } catch { /* no log on disk */ }
  let logAll = fileText;
  const lt = String(logText || '');
  if (lt && !fileText.includes(lt.slice(-200))) logAll = fileText ? `${fileText}\n${lt}` : lt;
  const tailArr = stripAnsi(logAll).split('\n');
  while (tailArr.length && tailArr[tailArr.length - 1] === '') tailArr.pop();
  const tail = tailArr.slice(-Math.max(1, tailLines)).join('\n').replace(/```/g, '``\u200b`');

  const lines = [
    `# Receipt ${packetId} (runner-written)`,
    `Result: ${label}`,
    `Commit: ${commits || 'none recorded since the run started (shared tree: commits by anyone since the start stamp would appear here)'}`,
  ];
  if (startedAt) lines.push(`Started: ${startedAt instanceof Date ? startedAt.toISOString() : startedAt}`);
  if (note) lines.push(`Note: ${note}`);
  lines.push(
    '',
    '## What the run changed',
    newLines.length ? newLines.map((l) => `- ${l}`).join('\n') : 'No new working-tree changes recorded.',
  );
  if (stat) lines.push('', '```', stat, '```');
  lines.push(
    '',
    '## Last agent output',
    '```text',
    tail || '(no agent output captured)',
    '```',
    '',
    '## Runner note',
    'The agent did not write a receipt; the edits above are still in the working tree and are NOT reverted; a lead should finish or commit them.',
    '',
  );

  mkdirSync(runDir, { recursive: true });
  writeFileSync(receiptPath, lines.join('\n'));
  return { written: true, result: label, commits: commits ? commits.split('\n').filter(Boolean).length : 0, changed: paths };
}
