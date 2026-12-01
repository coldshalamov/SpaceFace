#!/usr/bin/env node
// CX-080 — the frame review: 24 fixed moments, one written rubric, pass or fail with evidence.
//
// This tool does not judge pictures. It makes the judgement auditable:
//
//   node scripts/converge/review.mjs --frames=<dir> --out=<dir> --sheet
//       writes review-sheet.md (the questions, the frames present, one line per criterion) and
//       review-sheet.json (the same, ready for a vision model to fill in).
//
//   node scripts/converge/review.mjs --frames=<dir> --out=<dir> --judgments=<file>
//       validates the filled sheet against the rubric and writes review.json + review.md:
//         - every criterion that applies to a captured moment must be pass or fail;
//         - every verdict carries a sentence of evidence and the frame that proves it;
//         - a pass or fail without a frame is an error, not a verdict;
//         - a failed criterion raises its blocker automatically, and any raised blocker fails the
//           moment however many criteria passed.
//
// A moment with no frames is MISSING, and a missing moment is never a pass.

import { existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { basename, extname, join, relative, resolve } from 'node:path';
import { ROOT, readJson, writeJson } from './util.mjs';
const MOMENTS_PATH = join(ROOT, 'scripts', 'converge', 'moments.json');
const RUBRIC_PATH = join(ROOT, 'scripts', 'converge', 'rubric.json');
const FRAME_EXT = new Set(['.png', '.jpg', '.jpeg', '.webp']);

function parseArgs(argv) {
  const out = { frames: null, out: null, judgments: null, sheet: false, allowIncomplete: false };
  for (const arg of argv) {
    if (!arg.startsWith('--')) continue;
    const [key, value = 'true'] = arg.slice(2).split('=');
    if (key === 'frames') out.frames = value;
    else if (key === 'out') out.out = value;
    else if (key === 'judgments') out.judgments = value;
    else if (key === 'sheet') out.sheet = true;
    else if (key === 'allow-incomplete') out.allowIncomplete = true;
  }
  return out;
}

export function loadReviewData() {
  const moments = readJson(MOMENTS_PATH, null);
  const rubric = readJson(RUBRIC_PATH, null);
  if (!moments || !Array.isArray(moments.moments)) throw new Error('scripts/converge/moments.json is missing or malformed');
  if (!rubric || !Array.isArray(rubric.criteria)) throw new Error('scripts/converge/rubric.json is missing or malformed');
  return { moments, rubric };
}

export function frameFilesFor(momentId, framesDir, allFrames = null) {
  const files = allFrames || listFrames(framesDir);
  const lower = String(momentId).toLowerCase();
  return files.filter((f) => {
    const stem = basename(f, extname(f)).toLowerCase();
    // Frames are named `<momentId>.<view>.png`; only dot/underscore suffixes belong to the moment.
    // A dash suffix is another moment (`run-over-tree` is not a frame of `run-over`).
    return stem === lower || stem.startsWith(`${lower}.`) || stem.startsWith(`${lower}_`);
  }).sort();
}

export function listFrames(framesDir) {
  if (!framesDir || !existsSync(framesDir)) return [];
  const out = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      const stat = statSync(path);
      if (stat.isDirectory()) walk(path);
      else if (FRAME_EXT.has(extname(name).toLowerCase())) out.push(path);
    }
  };
  walk(framesDir);
  return out.sort();
}

export function criteriaFor(moment, rubric) {
  // A moment is judged on the craft criteria it names in moments.json, plus every criterion that
  // carries a blocker (a blocker is never skipped because a moment forgot to list it) and the
  // owner's no-rings ruling, which applies to every frame the loop photographs.
  const must = new Set(rubric.criteria.filter((c) => c.blocker || c.id === 'L4_no_rings').map((c) => c.id));
  const listed = new Set(moment.criteria || []);
  return rubric.criteria.filter((c) => (
    (c.appliesTo === 'all' || c.appliesTo === moment.kind) && (must.has(c.id) || listed.has(c.id))
  ));
}

function frameRef(path, framesDir) {
  return relative(framesDir, path).replaceAll('\\', '/');
}

// ---- sheet -------------------------------------------------------------------------------------

export function buildSheet({ moments, rubric }, framesDir, now = new Date()) {
  const files = listFrames(framesDir);
  const rows = [];
  for (const moment of moments.moments) {
    const frames = frameFilesFor(moment.id, framesDir, files);
    rows.push({
      id: moment.id,
      label: moment.label,
      kind: moment.kind,
      beat: moment.beat,
      capture: moment.capture,
      frames: frames.map((f) => frameRef(f, framesDir)),
      missing: frames.length === 0,
      criteria: criteriaFor(moment, rubric).map((c) => ({
        id: c.id,
        question: c.question,
        evidence: c.evidence,
        blocker: c.blocker || null,
        verdict: '',
        sentence: '',
        frame: '',
        receipt: '',
      })),
    });
  }
  const captured = rows.filter((r) => !r.missing).length;
  const sheet = {
    schema: 'spaceface.convergeReviewSheet.v1',
    at: now.toISOString(),
    framesDir: framesDir ? framesDir.replaceAll('\\', '/') : null,
    summary: { moments: rows.length, captured, missing: rows.length - captured },
    moments: rows,
    how: 'Fill verdict ("pass" or "fail"), sentence (one sentence of evidence) and frame (the file name '
      + 'inside framesDir) for every criterion. A pass or fail without a frame is rejected. Where the '
      + 'evidence kind is "frame-or-receipt", a receipt line may replace the frame. A failed criterion '
      + 'raises its blocker automatically.',
  };
  const md = [];
  md.push(`# Frame review sheet — ${sheet.at.slice(0, 16).replace('T', ' ')}`);
  md.push('');
  md.push(`Frames: \`${sheet.framesDir || '(none)'}\``);
  md.push('');
  md.push(`**${captured} of ${rows.length} moments captured.** A moment with no frame is MISSING, never a pass.`);
  md.push('');
  for (const row of rows) {
    md.push(`## ${row.id} — ${row.label}${row.missing ? '  ·  MISSING' : ''}`);
    md.push('');
    md.push(`${row.beat}`);
    md.push('');
    md.push(`Capture: \`${row.capture.tool}\` ${row.capture.shot || row.capture.at || ''} (${row.capture.state})`);
    if (row.frames.length) md.push(`Frames: ${row.frames.map((f) => `\`${f}\``).join(', ')}`);
    else md.push('Frames: none — capture this moment before judging it.');
    md.push('');
    for (const c of row.criteria) {
      md.push(`- [ ] **${c.id}** (${c.evidence}${c.blocker ? `, blocker ${c.blocker}` : ''}) — ${c.question}`);
    }
    md.push('');
  }
  return { sheet, md: md.join('\n') };
}

// ---- judgements ---------------------------------------------------------------------------------

function wordCount(text) {
  return String(text || '').trim().split(/\s+/).filter(Boolean).length;
}

export function validateJudgments({ moments, rubric }, judgments, framesDir) {
  const errors = [];
  const files = new Set(listFrames(framesDir).map((f) => frameRef(f, framesDir)));
  const byId = new Map((judgments?.moments || []).map((m) => [m.id, m]));
  const knownMoments = new Set(moments.moments.map((m) => m.id));
  const knownCriteria = new Set(rubric.criteria.map((c) => c.id));
  const knownBlockers = new Map(rubric.blockers.map((b) => [b.id, b]));

  for (const row of judgments?.moments || []) {
    if (!knownMoments.has(row.id)) errors.push(`unknown moment "${row.id}"`);
    for (const c of row.criteria || []) if (!knownCriteria.has(c.id)) errors.push(`${row.id}: unknown criterion "${c.id}"`);
  }

  const out = [];
  for (const moment of moments.moments) {
    const frames = frameFilesFor(moment.id, framesDir);
    const captured = frames.length > 0;
    const judgment = byId.get(moment.id);
    const criteriaRows = [];
    let failed = 0;
    let unjudged = 0;
    for (const criterion of criteriaFor(moment, rubric)) {
      const given = (judgment?.criteria || []).find((c) => c.id === criterion.id);
      const row = {
        id: criterion.id,
        question: criterion.question,
        evidenceKind: criterion.evidence,
        blocker: criterion.blocker || null,
        verdict: null,
        sentence: null,
        frame: null,
        receipt: null,
      };
      if (!captured) { criteriaRows.push(row); continue; }
      if (!given) {
        unjudged += 1;
        row.verdict = 'unjudged';
        errors.push(`${moment.id}: ${criterion.id} was not judged`);
        criteriaRows.push(row);
        continue;
      }
      row.sentence = String(given.sentence || given.evidence || '').trim();
      row.verdict = given.verdict === 'pass' || given.verdict === 'fail' ? given.verdict : 'invalid';
      if (row.verdict === 'invalid') errors.push(`${moment.id}: ${criterion.id} verdict must be "pass" or "fail"`);
      if (wordCount(row.sentence) < 6) errors.push(`${moment.id}: ${criterion.id} needs one sentence of evidence (at least six words)`);
      const frame = String(given.frame || '').trim().replaceAll('\\', '/');
      row.frame = frame || null;
      row.receipt = String(given.receipt || '').trim() || null;
      const needsFrame = criterion.evidence === 'frame' || criterion.evidence === 'strip';
      if (needsFrame && !frame) errors.push(`${moment.id}: ${criterion.id} needs the frame that proves it`);
      if (needsFrame && frame && !files.has(frame)) errors.push(`${moment.id}: ${criterion.id} names a frame that is not in the review set: ${frame}`);
      if (criterion.evidence === 'frame-or-receipt' && !frame && !row.receipt) {
        errors.push(`${moment.id}: ${criterion.id} needs a frame or a receipt line`);
      }
      if (row.verdict === 'fail') failed += 1;
      criteriaRows.push(row);
    }
    const blockers = [];
    for (const criterion of criteriaRows) {
      if (!criterion.blocker) continue;
      const def = knownBlockers.get(criterion.blocker);
      const raised = criterion.verdict === 'fail';
      const frameRequired = def && def.evidence === 'frame';
      blockers.push({
        id: criterion.blocker,
        raised,
        criterion: criterion.id,
        evidence: criterion.receipt || criterion.frame || null,
        frameRequired: Boolean(frameRequired),
        means: def?.means || null,
      });
      if (raised && frameRequired && !criterion.frame) {
        errors.push(`${moment.id}: blocker ${criterion.blocker} is raised and needs a frame`);
      }
    }
    out.push({
      id: moment.id,
      label: moment.label,
      kind: moment.kind,
      captured,
      frames: frames.map((f) => frameRef(f, framesDir)),
      criteria: criteriaRows,
      blockers,
      failed,
      unjudged,
      pass: captured && failed === 0 && unjudged === 0,
    });
  }

  const raisedBlockers = out.flatMap((m) => m.blockers.filter((b) => b.raised));
  const summary = {
    moments: out.length,
    captured: out.filter((m) => m.captured).length,
    missing: out.filter((m) => !m.captured).length,
    judged: out.filter((m) => m.captured && m.unjudged === 0).length,
    passed: out.filter((m) => m.pass).length,
    failedMoments: out.filter((m) => m.captured && m.failed > 0).length,
    unjudgedCriteria: out.reduce((n, m) => n + m.unjudged, 0),
    blockers: raisedBlockers.length,
    errors: errors.length,
  };
  return { moments: out, blockers: raisedBlockers, errors, summary };
}

function ticketsFor(result) {
  const tickets = [];
  for (const moment of result.moments) {
    for (const criterion of moment.criteria) {
      if (criterion.verdict === 'fail') {
        tickets.push({
          moment: moment.id,
          criterion: criterion.id,
          blocker: criterion.blocker,
          text: `${moment.label}: ${criterion.id} fails — ${criterion.sentence}`,
          frame: criterion.frame,
          receipt: criterion.receipt,
        });
      }
    }
  }
  return tickets;
}

// ---- CLI ---------------------------------------------------------------------------------------

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const framesDir = args.frames ? resolve(args.frames) : null;
  const outDir = args.out ? resolve(args.out) : framesDir;
  if (!outDir) {
    console.error('usage: node scripts/converge/review.mjs --frames=<dir> --out=<dir> [--sheet] [--judgments=<file>]');
    process.exit(2);
  }
  const data = loadReviewData();
  mkdirSync(outDir, { recursive: true });

  if (args.sheet || !args.judgments) {
    const { sheet, md } = buildSheet(data, framesDir);
    writeFileSync(join(outDir, 'review-sheet.json'), `${JSON.stringify(sheet, null, 2)}\n`);
    writeFileSync(join(outDir, 'review-sheet.md'), `${md}\n`);
    console.log(`review sheet: ${sheet.summary.captured}/${sheet.summary.moments} moments captured`);
    console.log(`wrote ${join(outDir, 'review-sheet.md').replaceAll('\\', '/')}`);
    if (!args.judgments) process.exit(0);
  }

  const judgments = readJson(resolve(args.judgments), null);
  if (!judgments) {
    console.error(`cannot read judgments ${args.judgments}`);
    process.exit(2);
  }
  const result = validateJudgments(data, judgments, framesDir);
  const tickets = ticketsFor(result);
  const doc = {
    schema: 'spaceface.convergeReview.v1',
    at: new Date().toISOString(),
    framesDir: framesDir ? framesDir.replaceAll('\\', '/') : null,
    ...result,
    tickets,
  };
  writeJson(join(outDir, 'review.json'), doc);

  const md = [];
  md.push(`# Frame review — ${doc.at.slice(0, 16).replace('T', ' ')}`);
  md.push('');
  md.push(`**${result.summary.passed} of ${result.summary.moments} moments pass.** `
    + `${result.summary.captured} captured, ${result.summary.missing} missing, `
    + `${result.summary.blockers} blocker(s), ${result.summary.errors} sheet error(s).`);
  md.push('');
  md.push('| Moment | Captured | Criteria pass | Blockers |');
  md.push('|---|---:|---:|---|');
  for (const moment of result.moments) {
    const passed = moment.criteria.filter((c) => c.verdict === 'pass').length;
    const judged = moment.criteria.filter((c) => c.verdict === 'pass' || c.verdict === 'fail').length;
    md.push(`| ${moment.label} | ${moment.captured ? 'yes' : 'MISSING'} | ${passed}/${judged || moment.criteria.length} | `
      + `${moment.blockers.filter((b) => b.raised).map((b) => b.id).join(', ') || '—'} |`);
  }
  md.push('');
  md.push('## Tickets');
  md.push('');
  if (!tickets.length) md.push('- none');
  else for (const t of tickets) md.push(`- [ ] **${t.criterion}** ${t.text}${t.frame ? ` (frame \`${t.frame}\`)` : ''}${t.receipt ? ` (${t.receipt})` : ''}`);
  if (result.errors.length) {
    md.push('');
    md.push('## Sheet errors');
    md.push('');
    for (const error of result.errors) md.push(`- ${error}`);
  }
  writeFileSync(join(outDir, 'review.md'), `${md.join('\n')}\n`);

  // The ticket list is the hand-off: one open line per failed criterion, with its frame, so the
  // next cycle can pick it up without reading the whole review.
  const ticketLines = ['# Frame-review tickets', ''];
  if (!tickets.length) ticketLines.push('No open tickets this pass.');
  else for (const t of tickets) {
    ticketLines.push(`- [ ] **${t.criterion}** (${t.moment}) — ${t.text}`
      + `${t.frame ? `\n  - frame: \`${t.frame}\`` : ''}${t.receipt ? `\n  - receipt: ${t.receipt}` : ''}`
      + `${t.blocker ? `\n  - blocker: **${t.blocker}**` : ''}`);
  }
  writeFileSync(join(outDir, 'tickets.md'), `${ticketLines.join('\n')}\n`);

  console.log(`review: ${result.summary.passed}/${result.summary.moments} moments pass · `
    + `${result.summary.captured} captured · ${result.summary.blockers} blockers · ${result.summary.errors} sheet errors`);
  console.log(`wrote ${join(outDir, 'review.md').replaceAll('\\', '/')}`);
  const incomplete = result.summary.missing > 0 || result.summary.unjudgedCriteria > 0;
  const failed = result.summary.blockers > 0 || result.summary.errors > 0 || result.summary.failedMoments > 0;
  process.exit(failed || (incomplete && !args.allowIncomplete) ? 1 : 0);
}

const invoked = process.argv[1] && /review\.mjs$/.test(process.argv[1].replaceAll('\\', '/'));
if (invoked) await main();
