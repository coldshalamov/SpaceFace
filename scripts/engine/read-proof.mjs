#!/usr/bin/env node
// Wave-proof reader: prints the one `proof` record every player session writes with its
// hitch ring (src/core/hitchRecorder.js, on visibilitychange/beforeunload/pagehide).
//   node scripts/engine/read-proof.mjs <hitch-ring.json>   (a saved session log)
//   node scripts/engine/read-proof.mjs <proof.json>        (an extracted proof record)
//   node scripts/engine/read-proof.mjs                     (newest ring log in the player save dir)
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { listHitchReports } from '../read-hitch-report.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const WAVE_PROOF_SCHEMA = 'spaceface.waveProof.v1';

const DRAW_MISS_KEYS = ['popIn', 'overflow', 'lateBuild', 'lateCompile'];

function num(value, digits = 0) {
  return Number.isFinite(value) ? value.toFixed(digits) : '—';
}

function drawMissesOf(proof) {
  const misses = proof && proof.drawMisses;
  if (!misses || typeof misses !== 'object') return null;
  const out = {};
  for (const key of DRAW_MISS_KEYS) {
    const value = Number(misses[key]);
    out[key] = Number.isFinite(value) ? Math.max(0, Math.trunc(value)) : 0;
  }
  return out;
}

/**
 * The proof record of a session log (or the record itself). Falls back to deriving one
 * from a ring report's own counters/spans so a log written before the proof field still
 * reads; such a fallback has no draw misses and says so by their absence.
 */
export function extractWaveProof(input) {
  if (!input || typeof input !== 'object') throw new Error('not a SpaceFace session log (expected an object)');
  if (input.proof && typeof input.proof === 'object') return input.proof;
  if (input.schema === WAVE_PROOF_SCHEMA) return input;
  if (input.schema === 'spaceface.hitchRing.v1') {
    return {
      schema: WAVE_PROOF_SCHEMA,
      sessionId: input.sessionId ?? null,
      startedAtIso: input.startedAtIso ?? null,
      writtenAtIso: input.writtenAtIso ?? null,
      reason: input.reason ?? null,
      sessionSeconds: input.sessionSeconds,
      frames: input.frames,
      meanFps: input.meanFps,
      framesOver25ms: input.framesOver25ms,
      worstMs: input.worstMs,
      classCounts: input.classCounts && typeof input.classCounts === 'object' ? input.classCounts : {},
      drawMisses: drawMissesOf(input) ? drawMissesOf(input) : null,
      bootSpans: Array.isArray(input.boot?.spans) ? input.boot.spans : [],
    };
  }
  throw new Error('not a SpaceFace session log (no proof record and not a hitch-ring report)');
}

export function formatWaveProof(input, { file = null } = {}) {
  const proof = extractWaveProof(input);
  const classes = proof.classCounts && typeof proof.classCounts === 'object' ? proof.classCounts : {};
  const classText = Object.entries(classes)
    .map(([name, count]) => `${name}=${num(Number(count))}`)
    .join(' ');
  const misses = drawMissesOf(proof);
  const spans = Array.isArray(proof.bootSpans) ? proof.bootSpans : [];
  const lines = [];
  lines.push(`Wave proof${file ? `: ${file}` : ''}`);
  lines.push(
    `session ${proof.sessionId || 'unknown'}  started ${proof.startedAtIso || 'unknown'}`
    + `  written ${proof.writtenAtIso || 'unknown'}  reason ${proof.reason || 'unknown'}`,
  );
  lines.push(
    `frames ${num(proof.frames)}  over25ms ${num(proof.framesOver25ms)}  worst ${num(proof.worstMs, 1)}ms`
    + `  meanFps ${num(proof.meanFps, 1)}  sessionSeconds ${num(proof.sessionSeconds, 1)}`,
  );
  lines.push(`hitch classes: ${classText || '(none)'}`);
  lines.push(misses
    ? `drawMisses: ${DRAW_MISS_KEYS.map((key) => `${key}=${misses[key]}`).join(' ')}`
    : 'drawMisses: not recorded (renderer counters absent this session)');
  lines.push('boot stages:');
  if (!spans.length) lines.push('  (none recorded)');
  else {
    for (const span of spans) {
      const ms = Number.isFinite(span?.ms) ? `${span.ms}ms` : 'still open';
      lines.push(`  ${span?.name || 'unknown'} (${span?.kind || 'compute'}): ${ms}`);
    }
  }
  return lines.join('\n');
}

/** Newest hitch-ring log in the player save dir that carries a readable proof. */
export function findLatestProofFile(dir) {
  const rows = listHitchReports(dir)
    .filter((row) => /^hitch-ring-.*\.json$/i.test(row.name))
    .sort((a, b) => b.mtimeMs - a.mtimeMs);
  for (const row of rows) {
    try {
      const report = JSON.parse(readFileSync(row.path, 'utf8'));
      extractWaveProof(report);
      return row.path;
    } catch (_) { /* a torn or foreign log never hides an older readable one */ }
  }
  return null;
}

function usage() {
  return 'Usage: node scripts/engine/read-proof.mjs [hitch-ring.json | proof.json]';
}

const invoked = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invoked) {
  try {
    const arg = process.argv[2] ? path.resolve(ROOT, process.argv[2]) : null;
    const target = arg || findLatestProofFile();
    if (!target) {
      console.error(`${usage()}\n\nno hitch-ring session log with a proof record found in the player save dir`);
      process.exitCode = 1;
    } else if (!existsSync(target)) {
      console.error(`${usage()}\n\nfile not found: ${target}`);
      process.exitCode = 1;
    } else {
      const report = JSON.parse(readFileSync(target, 'utf8'));
      console.log(formatWaveProof(report, { file: target }));
    }
  } catch (error) {
    console.error(`${usage()}\n\n${error && error.message || error}`);
    process.exitCode = 1;
  }
}
