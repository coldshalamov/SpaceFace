#!/usr/bin/env node
// Gate reachability audit.
//
// A check nobody runs is indistinguishable from a check that does not exist. This program shipped
// fourteen green atlas gates that no aggregate referenced, so the suite could report health it had
// never measured. This script makes that failure mode loud and keeps it from returning.
//
// The reachable set is computed from the SAME roots `scripts/check-ci-report.mjs` expands to build
// the CI matrix (`scripts.precheck` + `scripts.check`), so "reachable" here means exactly "executed
// and gated by `npm run check:ci`". If that matrix source changes, change ROOTS with it.
//
// The baseline governs the program gates in this packet, not every historical npm script:
//   - `mustGate` entries MUST stay reachable. Every direct check:atlas member must be pinned here.
//   - `manualGates` entries MUST stay declared and unreachable, with a non-empty reason explaining
//     why they cannot join the blocking matrix yet. If one becomes reachable, its exception is stale.
//
// The repository-wide orphan count remains useful inventory, but it is informational until every
// historical check has been adjudicated. This audit does not pretend 200+ unexplained names are
// reasoned debt.
//
// The same inventory treatment applies to the opt-in GATE-21 script-file census (--census) below: every file under
// scripts/ is checked against package.json, CI workflows, docs, skills, Python consumers, tests,
// src and the scripts themselves (see buildScriptCensus in scripts/lib/ciGateGraph.mjs). Files with
// no evidence anywhere are listed in the artifact as deletion candidates — never auto-deleted and
// never a failure here, because manual tools are launched by hand. Deleting one takes a separate
// zero-reference grep proof across those same consumer classes.

import { readFileSync, writeFileSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  CI_MATRIX_ROOT_SCRIPTS,
  buildScriptCensus,
  collectReachable,
  directNpmDependencies,
} from './lib/ciGateGraph.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
// The walker and the matrix-source list both live in scripts/lib/ciGateGraph.mjs now — one
// definition of "reachable from the CI roots", shared with check-ci-report.mjs and with the gates
// that assert a specific check is wired in. Do not re-copy either here.
const ROOTS = CI_MATRIX_ROOT_SCRIPTS;
const BASELINE_PATH = resolve(ROOT, 'test/gate-reachability.baseline.json');

// --- Script-file census (GATE-21): the filesystem walk feeding buildScriptCensus. ---
// Consumer classes are the brief's reachability surface — launchers (electron/, tools/), CI
// (.github/), docs, skills, Python consumers (*.py anywhere below), tests and src — plus the
// scripts themselves, whose imports and subprocess strings are how most files are reached.
const CENSUS_SKIP_DIRS = new Set([
  'node_modules', '.git', '.devshots', '.worktrees', 'scratch', 'dist', 'build', '__pycache__', '.venv', '.tox',
]);
const CENSUS_TEXT_EXTS = new Set([
  '.mjs', '.js', '.cjs', '.ts', '.mts', '.cts', '.jsx', '.tsx', '.json', '.yml', '.yaml', '.md',
  '.py', '.sh', '.ps1', '.cmd', '.bat', '.html', '.txt', '.toml', '.cfg', '.ini',
]);
const CENSUS_CONSUMER_ROOTS = [
  '.github', 'docs', 'skills', 'src', 'test', 'tests', 'scripts', 'tools', 'electron', 'agent-tools',
];
const CENSUS_MAX_BYTES = 2_000_000;
// The census's own three files never count as consumers: their regex literals and explanatory
// comments contain example paths and glob shapes that would otherwise manufacture evidence for
// every file they describe. They stay in the universe (package.json and tests reference them).
const CENSUS_SELF_PATHS = new Set([
  'scripts/lib/ciGateGraph.mjs',
  'scripts/check-gate-reachability.mjs',
  'test/gate-reachability-contract.test.mjs',
]);

function censusListFiles(absDir) {
  const out = [];
  const stack = [absDir];
  while (stack.length) {
    const dir = stack.pop();
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        if (CENSUS_SKIP_DIRS.has(entry.name)) continue;
        if (entry.name.startsWith('.') && entry.name !== '.github') continue;
        stack.push(join(dir, entry.name));
      } else if (entry.isFile()) {
        out.push(join(dir, entry.name));
      }
    }
  }
  return out;
}

function censusReadText(absPath) {
  try {
    if (statSync(absPath).size > CENSUS_MAX_BYTES) return null;
    return readFileSync(absPath, 'utf8');
  } catch {
    return null;
  }
}

function censusExt(absPath) {
  const at = absPath.lastIndexOf('.');
  return at >= 0 ? absPath.slice(at).toLowerCase() : '';
}

/**
 * Census every file under `scripts/` against package.json, the root-level text files, and every
 * text file under the consumer roots above. Exported so fixtures can run it against a temp tree.
 */
export function collectScriptCensus(root = ROOT) {
  const repoRel = (absPath) => relative(root, absPath).replaceAll('\\', '/');
  const universe = censusListFiles(resolve(root, 'scripts'))
    .map(repoRel)
    .filter((path) => !path.endsWith('.pyc'))
    .sort();
  const sources = [];
  const seen = new Set();
  const addConsumer = (absPath) => {
    const path = repoRel(absPath);
    if (seen.has(path) || CENSUS_SELF_PATHS.has(path)) return;
    seen.add(path);
    sources.push({ path, absPath });
  };
  addConsumer(resolve(root, 'package.json'));
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (entry.isFile() && CENSUS_TEXT_EXTS.has(censusExt(entry.name))) addConsumer(join(root, entry.name));
  }
  for (const name of CENSUS_CONSUMER_ROOTS) {
    const absRoot = resolve(root, name);
    try {
      if (!statSync(absRoot).isDirectory()) continue;
    } catch {
      continue;
    }
    for (const absPath of censusListFiles(absRoot)) {
      if (CENSUS_TEXT_EXTS.has(censusExt(absPath))) addConsumer(absPath);
    }
  }
  // Keep a single source resident at a time on memory-constrained hosts.
  function* consumers() {
    for (const { path, absPath } of sources) {
      const text = censusReadText(absPath);
      if (text !== null) yield { path, text };
    }
  }
  return buildScriptCensus(universe, consumers());
}

// Re-exported for existing importers (test/gate-reachability-contract.test.mjs).
export { buildScriptCensus, collectReachable, directNpmDependencies };

export function auditReachability(scripts, baseline) {
  const declared = Object.keys(scripts).filter((name) => name.startsWith('check:'));
  const declaredSet = new Set(declared);
  const reachable = collectReachable(scripts);
  const orphans = declared.filter((name) => !reachable.has(name));
  const orphanSet = new Set(orphans);
  const mustGate = baseline.mustGate || [];
  const mustGateSet = new Set(mustGate);
  const manualGates = baseline.manualGates && typeof baseline.manualGates === 'object'
    ? baseline.manualGates
    : {};
  const atlasMembers = directNpmDependencies(scripts['check:atlas'])
    .filter((name) => name.startsWith('check:'));
  const failures = [];

  for (const name of mustGate) {
    if (!declaredSet.has(name)) {
      failures.push(`mustGate "${name}" is not a declared npm script`);
    } else if (!reachable.has(name)) {
      failures.push(`mustGate "${name}" is UNREACHABLE from [${ROOTS.join(', ')}] — it gates nothing`);
    }
  }
  if (mustGateSet.size !== mustGate.length) {
    failures.push('mustGate contains duplicate entries');
  }
  for (const name of atlasMembers) {
    if (!mustGateSet.has(name)) {
      failures.push(`check:atlas member "${name}" is reachable but not pinned in mustGate`);
    }
  }
  for (const [name, reason] of Object.entries(manualGates)) {
    if (typeof reason !== 'string' || reason.trim().length < 20) {
      failures.push(`manualGates "${name}" needs a concrete reason of at least 20 characters`);
    }
    if (!declaredSet.has(name)) {
      failures.push(`manualGates lists "${name}", which is no longer a declared script — prune it`);
    } else if (!orphanSet.has(name)) {
      failures.push(`manualGates lists "${name}", but it is now reachable — remove the stale exception`);
    }
    if (mustGateSet.has(name)) {
      failures.push(`"${name}" cannot be both mustGate and manualGates`);
    }
  }

  return {
    schema: 'spaceface.gateReachability.v2',
    roots: ROOTS,
    declared: declared.length,
    reachable: reachable.size,
    orphans: orphans.length,
    mustGate: mustGate.length,
    manualGates: Object.keys(manualGates).length,
    atlasMembers: atlasMembers.length,
    orphanList: orphans,
    failures,
    ok: failures.length === 0,
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const scripts = JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf8')).scripts || {};
  const baseline = JSON.parse(readFileSync(BASELINE_PATH, 'utf8'));
  const report = auditReachability(scripts, baseline);
  // Inventory only (see header): candidates for grep-proofed retirement, never a failure here.
  if (process.argv.includes('--census')) {
    try {
      report.scriptCensus = collectScriptCensus(ROOT);
    } catch (error) {
      report.scriptCensus = { error: error instanceof Error ? error.message : String(error) };
    }
  }

  const artifact = resolve(ROOT, 'scratch/gate-reachability/report.json');
  mkdirSync(dirname(artifact), { recursive: true });
  writeFileSync(artifact, `${JSON.stringify(report, null, 2)}\n`);

  console.log(
    `gate reachability: ${report.declared} declared, ${report.reachable} reachable, `
    + `${report.orphans} repository-wide orphans (inventory only), `
    + `${report.mustGate} pinned must-gate, ${report.manualGates} reasoned manual`,
  );
  console.log(`inventory artifact: ${artifact}`);
  if (report.scriptCensus) console.log(
    report.scriptCensus?.error
      ? `script census: inventory unavailable (${report.scriptCensus.error})`
      : `script census: ${report.scriptCensus.total} files under scripts/, `
        + `${report.scriptCensus.referenced} referenced, ${report.scriptCensus.unreferencedCount} unreferenced `
        + '(inventory only — a zero-reference grep proof is required before deleting any of them)',
  );
  if (!report.ok) {
    console.error('\ngate reachability FAILED:');
    for (const failure of report.failures) console.error(`  - ${failure}`);
    console.error(
      '\nIf a governed check is intentionally manual, add it to manualGates in'
      + '\ntest/gate-reachability.baseline.json with a concrete reason. Do not baseline unrelated orphans.',
    );
    process.exit(1);
  }
  console.log('\nGate reachability OK — every pinned program gate is reachable and every manual exception is reasoned.');
}
