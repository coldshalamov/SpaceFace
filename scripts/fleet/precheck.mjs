#!/usr/bin/env node
// GATE-3D precheck: builders catch what the landing gate refuses, before they report done.
//
//   node scripts/fleet/precheck.mjs --commit=<sha>
//
// Runs two landing-gate checks against that commit's Git blobs — never the shared working
// tree, which holds other agents' uncommitted edits:
//   1. the architecture ratchet (`check-arch.mjs --export-commit=<sha>`), and
//   2. the generated-products check (`generated.mjs --check --commit=<sha>`; products whose
//      generator cannot read a commit yet are listed as skipped there, not failed).
// Each failure prints with its fix command and the exit code is non-zero. Target: well
// under a minute.
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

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

function runStep(root, label, script, args, fix) {
  const result = spawnSync(process.execPath, [join(root, script), ...args], {
    cwd: root, windowsHide: true, encoding: 'utf8', maxBuffer: 32 << 20, timeout: 240_000,
  });
  const output = `${result.stdout || ''}${result.stderr || ''}`.trim();
  if (result.error) return { label, ok: false, output: `failed to run ${script}: ${result.error.message}`, fix };
  if (result.status !== 0) return { label, ok: false, output, fix };
  return { label, ok: true, output };
}

export function runPrecheck({ root = ROOT, commit: ref }) {
  const commit = resolveCommit(root, ref);
  const steps = [
    runStep(root, 'architecture', 'scripts/engine/check-arch.mjs',
      [`--export-commit=${commit}`],
      'fix the ratchet growth, then lower baselines with: node scripts/engine/check-arch.mjs --tighten'),
    runStep(root, 'generated products', 'scripts/generated.mjs',
      ['--check', `--commit=${commit}`],
      'regenerate in a clean tree for this commit (npm run generate), then commit the regenerated products'),
  ];
  const lines = [`[precheck] commit ${commit}`];
  for (const step of steps) {
    if (step.output) lines.push(step.output);
    if (step.ok) {
      lines.push(`[precheck] ${step.label} OK`);
    } else {
      lines.push(`[precheck] ${step.label} FAIL\n  Fix: ${step.fix}`);
    }
  }
  const failures = steps.filter(step => !step.ok);
  lines.push(failures.length
    ? `[precheck] FAIL ${failures.length} check(s) failed for ${commit}; fix them on your files and commit again`
    : `[precheck] PASS ${commit}`);
  return { ok: !failures.length, commit, steps, failures, lines };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const commitArgs = process.argv.slice(2).filter(arg => arg.startsWith('--commit='));
  const rest = process.argv.slice(2).filter(arg => !arg.startsWith('--commit='));
  if (commitArgs.length !== 1 || !commitArgs[0].slice('--commit='.length) || rest.length) {
    console.error('Usage: node scripts/fleet/precheck.mjs --commit=<sha>');
    process.exitCode = 2;
  } else {
    try {
      const result = runPrecheck({ commit: commitArgs[0].slice('--commit='.length) });
      console.log(result.lines.join('\n'));
      process.exitCode = result.ok ? 0 : 1;
    } catch (error) {
      console.error(`[precheck] FAIL ${error.message}`);
      process.exitCode = 1;
    }
  }
}
