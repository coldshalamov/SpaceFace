#!/usr/bin/env node
// GATE-3E precheck: builders catch what the landing gate refuses, before they report done.
//
//   node scripts/fleet/precheck.mjs [--commit=<sha>]
//
// A thin wrapper over the landing gate's own first stages: it runs
// `gate.mjs --until=products` on the committed HEAD — the gate exports that commit to a
// clean tree (never the shared working tree) and runs Generated products, Architecture
// and Source reachability there, so every generated product is checked and none is
// skipped. Output stays short: PASS/FAIL per check, one line per product from the
// gate's products log, and the fix line. Exit code is non-zero on any failure.
//
// --commit is still accepted for the fleet prompt that GATE-3D added, but the gate only
// ever checks HEAD, so a --commit naming any other commit fails here instead of silently
// checking the wrong tree.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const GATE_TIMEOUT_MS = 600_000;

function git(root, ...args) {
  const result = spawnSync('git', args, { cwd: root, windowsHide: true, encoding: 'utf8', maxBuffer: 32 << 20 });
  if (result.error) throw result.error;
  return result.status === 0 ? result.stdout : null;
}

function resolveCommit(root, ref) {
  const sha = git(root, 'rev-parse', '--verify', '--end-of-options', `${ref}^{commit}`)?.trim();
  if (!sha) throw new Error(`cannot resolve commit ${ref}`);
  return sha;
}

function fixFor(failLine) {
  const detail = failLine?.[2] || '';
  if (/Architecture:/.test(detail)) {
    return 'fix the ratchet growth, then lower baselines with: node scripts/engine/check-arch.mjs --tighten';
  }
  if (/Source reachability:/.test(detail)) {
    return 'remove the unreachable module or restore its importer, then commit again';
  }
  return 'regenerate the stale products in a clean tree (npm run generate), then commit the regenerated products';
}

export function runPrecheck({ root = ROOT, commit: ref } = {}) {
  const head = resolveCommit(root, 'HEAD');
  const wanted = ref ? resolveCommit(root, ref) : head;
  if (wanted !== head) {
    return {
      ok: false, commit: head, requested: wanted,
      steps: [{ label: 'resolve', ok: false }, { label: 'products', ok: false }],
      failures: 2,
      lines: [
        `[precheck] commit ${head}`,
        `[precheck] FAIL requested ${wanted} is not HEAD ${head}; the gate checks HEAD only`,
        '  Fix: commit your work first, then run: node scripts/fleet/precheck.mjs --commit=$(git rev-parse HEAD)',
        `[precheck] FAIL ${head}`,
      ],
    };
  }
  const commit = head;
  const logPath = join(root, '.devshots', 'fleet', 'gate-products.log');
  const startedAt = Date.now();
  const result = spawnSync(process.execPath, [join(root, 'scripts/fleet/gate.mjs'), '--until=products'], {
    cwd: root, windowsHide: true, encoding: 'utf8', maxBuffer: 32 << 20, timeout: GATE_TIMEOUT_MS,
  });
  const gateOutput = `${result.stdout || ''}${result.stderr || ''}`;
  const lines = [`[precheck] commit ${commit}`];
  if (result.error) lines.push(`[precheck] gate could not run: ${result.error.message}`);
  const failLine = gateOutput.match(/^FAIL ([^:\s]+): (.*)$/m);
  if (failLine && failLine[1] !== 'resolve' && failLine[1] !== 'products') {
    lines.push(`FAIL ${failLine[1]}: ${failLine[2]}`);
  }
  const steps = [];
  for (const stage of ['resolve', 'products']) {
    const passed = new RegExp(`^PASS ${stage} `, 'm').test(gateOutput);
    const failed = failLine?.[1] === stage;
    const ok = passed && !failed;
    steps.push({ label: stage, ok });
    lines.push(ok ? `PASS ${stage}` : `FAIL ${stage}${failed ? '' : ' (not reached)'}`);
  }
  // The gate writes this shared log; only trust it when this run wrote it (mtime at or
  // after our start), never a leftover from an earlier run that failed before products.
  // Deleting it up front would race a concurrent gate whose wrapper still has to read it.
  if (existsSync(logPath) && statSync(logPath).mtimeMs >= startedAt) {
    for (const line of readFileSync(logPath, 'utf8').split(/\r?\n/)) {
      if (line.startsWith('[generated]')) lines.push(line);
    }
  }
  const failures = steps.filter(step => !step.ok).length;
  const ok = result.status === 0 && !result.error && failures === 0;
  if (!ok) lines.push(`  Fix: ${fixFor(failLine)}`);
  lines.push(ok ? `[precheck] PASS ${commit}` : `[precheck] FAIL ${commit}`);
  return { ok, commit, requested: wanted, steps, failures, lines, gateOutput };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const commitArgs = args.filter(arg => arg.startsWith('--commit='));
  const rest = args.filter(arg => !arg.startsWith('--commit='));
  if (commitArgs.length > 1 || (commitArgs.length && !commitArgs[0].slice('--commit='.length)) || rest.length) {
    console.error('Usage: node scripts/fleet/precheck.mjs [--commit=<sha>]');
    process.exitCode = 2;
  } else {
    try {
      const result = runPrecheck(commitArgs.length ? { commit: commitArgs[0].slice('--commit='.length) } : {});
      console.log(result.lines.join('\n'));
      process.exitCode = result.ok ? 0 : 1;
    } catch (error) {
      console.error(`[precheck] FAIL ${error.message}`);
      process.exitCode = 1;
    }
  }
}
