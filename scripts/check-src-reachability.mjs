#!/usr/bin/env node
// Contract check for the page, runtime workers, worklet, CSS inputs and offline consumers.
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sourceGraph } from './lib/sourceGraph.mjs';

export function auditSourceReachability(graph, baseline = graph.baseline) {
  const { sources, orphans, offline, pageEdges, domEdges, computed, unknown, bareImports, leaks } = graph;
  const issues = [...graph.errors];
  function compare(label, actual, declared) {
    const allowed = new Set(declared);
    for (const item of actual) {
      if (!allowed.delete(item)) issues.push(label + ': ' + item);
    }
    for (const item of allowed) issues.push('Stale ' + label + ': ' + item);
  }

  const known = baseline.knownOrphans ?? {};
  compare('orphan', orphans, Object.keys(known));
  for (const [file, reason] of Object.entries(known)) {
    if (typeof reason !== 'string' || !reason.trim()) issues.push('Missing orphan reason: ' + file);
  }
  // A test-only consumer must never silently replace a player feature.
  compare('offline-only module', offline.keys(), Object.keys(baseline.offlineOnly ?? {}));
  for (const [file, kind] of Object.entries(baseline.offlineOnly ?? {})) {
    if (offline.has(file) && offline.get(file) !== kind) issues.push('Changed offline consumer: ' + file + ' -> ' + offline.get(file));
  }
  compare('sim worker page edge', pageEdges, baseline.pageEdges ?? []);
  compare('sim worker DOM edge', domEdges, baseline.domEdges ?? []);
  for (const key of Object.keys(baseline.computedImports ?? {})) {
    if (!computed.has(key)) issues.push('Stale computed import: ' + key);
  }
  for (const key of unknown) issues.push('Undeclared computed import: ' + key);
  for (const edge of bareImports) issues.push('Bare sim worker import: ' + edge);
  for (const file of leaks) issues.push('Player reaches a test or tool: ' + file);

  return { ok: !issues.length, issues, totalFiles: sources.length, offlineCount: offline.size,
    reachableCount: sources.length - orphans.length, orphanCount: orphans.length };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const commit = process.argv.find(arg => arg.startsWith('--commit='))?.slice('--commit='.length);
    const report = auditSourceReachability(sourceGraph({ commit }));
    console.log('src files: ' + report.totalFiles + '  offline only: ' + report.offlineCount
      + '  in no closure: ' + report.orphanCount);
    for (const issue of report.issues) console.error('  - ' + issue);
    if (report.ok) console.log('PASS check:src-reachability');
    else process.exitCode = 1;
  } catch (error) {
    console.error('[src-reachability] ' + error.message);
    process.exitCode = 1;
  }
}
