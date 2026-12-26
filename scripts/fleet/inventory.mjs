#!/usr/bin/env node
// Everything the game contains, read from the game itself, joined with what has been decided and planned for it.
// Nobody keeps this list by hand: new content appears here on the next run, uncovered until someone covers it.
//
//   node scripts/fleet/inventory.mjs            summary and the kinds with gaps
//   node scripts/fleet/inventory.mjs --json     also write .devshots/director/coverage/inventory.json
//
// A "kind" is one family of things (weapons, enemies, screens, controls, settings, system pages, sim modules).
// design/bible/coverage.json, when present, says which decisions cover each kind:
//   { "<kind>": { "decisions": ["ID", ...], "note": "" } }
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const rel = (p) => relative(ROOT, p).replace(/\\/g, '/');
const load = (p) => import(pathToFileURL(join(ROOT, p)).href);
const walk = (dir) => readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${dir}/${e.name}`) : [`${dir}/${e.name}`]));

// --- content: every exported list or table of things with ids, merged where two lists name the same things
async function contentKinds() {
  const lists = [];
  for (const file of walk('src/data').filter((f) => /\.m?js$/.test(f) && !/generated/.test(f))) {
    const module = await load(file);
    for (const [name, value] of Object.entries(module)) {
      if (!value || typeof value !== 'object') continue;
      const entries = (Array.isArray(value) ? value : Object.values(value)).filter((v) => v && typeof v === 'object' && typeof v.id === 'string');
      if (entries.length < 2) continue;
      lists.push({ file: file.replace('src/data/', ''), name, items: new Map(entries.map((v) => [v.id, String(v.name || v.title || v.label || '')])) });
    }
  }
  // Biggest first, so a list that only repeats part of another folds into it.
  lists.sort((a, b) => b.items.size - a.items.size || a.name.length - b.name.length);
  const kinds = [];
  for (const list of lists) {
    const home = kinds.find((k) => { let shared = 0; for (const id of list.items.keys()) if (k.items.has(id)) shared++; return shared >= list.items.size * 0.6; });
    if (home) { for (const [id, label] of list.items) if (!home.items.has(id)) home.items.set(id, label); continue; }
    kinds.push({ kind: `${list.file.replace(/\.m?js$/, '')}:${list.name}`, items: list.items });
  }
  return kinds;
}

async function otherKinds() {
  const out = [];
  const make = (kind, pairs) => out.push({ kind, items: new Map(pairs) });
  const { listShotIds } = await load('scripts/lib/uiBenchCatalog.mjs');
  make('screens', listShotIds().map((id) => [id, '']));
  const { DEFAULT_BINDINGS } = await load('src/data/inputBindingLabels.js');
  make('controls', Object.keys(DEFAULT_BINDINGS).map((id) => [id, '']));
  const { defaultSettings } = await load('src/core/defaultSettings.js');
  const settings = defaultSettings();
  make('settings', Object.entries(settings).flatMap(([group, v]) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.keys(v).map((k) => [`${group}.${k}`, '']) : [[group, '']])));
  make('system-pages', readdirSync(join(ROOT, 'docs/systems')).filter((f) => f.endsWith('.md')).map((f) => [f.slice(0, -3), '']));
  const schedule = readFileSync(join(ROOT, 'src/sim/schedule.js'), 'utf8');
  make('sim-modules', [...schedule.matchAll(/system\(\s*\d+,\s*'([^']+)'/g)].map((m) => [m[1], '']));
  return out;
}

// --- what has been planned or decided: the words used by open jobs, finished jobs and the bible
function jobText() {
  const file = 'plans/first-hour/fh2-jobs.json';
  const rows = JSON.parse(readFileSync(join(ROOT, file), 'utf8')).briefs;
  // Finished rows keep no prose on the board. Their words are in the commit each one names.
  for (const sha of new Set(rows.map((b) => b.fullRowAt).filter(Boolean))) {
    const then = JSON.parse(execFileSync('git', ['show', `${sha}:${file}`], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 << 20 }));
    const full = new Map(then.briefs.map((b) => [b.id, b]));
    rows.forEach((row, i) => { if (row.fullRowAt === sha && full.has(row.id)) rows[i] = full.get(row.id); });
  }
  return rows.map((b) => [b.id, b.title, b.player, b.design, b.check, ...(b.files || []), ...(b.tests || [])].join(' ')).join('\n').toLowerCase();
}
function bibleText() {
  const dir = join(ROOT, 'design/bible');
  if (!existsSync(dir)) return '';
  return walk('design/bible').filter((f) => f.endsWith('.md')).map((f) => readFileSync(join(ROOT, f), 'utf8')).join('\n').toLowerCase();
}

const mentioned = (text, words, id, label) => {
  const key = id.toLowerCase().split('.').pop();
  if (words.has(id.toLowerCase()) || (key.length > 3 && words.has(key))) return true;
  return label.length > 5 && text.includes(label.toLowerCase());
};

export async function buildInventory() {
  const kinds = [...await contentKinds(), ...await otherKinds()];
  const jobs = jobText(); const bible = bibleText();
  const split = (t) => new Set(t.match(/[a-z0-9_.\-]+/g) || []);
  const jobWords = split(jobs); const bibleWords = split(bible);
  const coveragePath = join(ROOT, 'design/bible/coverage.json');
  const coverage = existsSync(coveragePath) ? JSON.parse(readFileSync(coveragePath, 'utf8')) : {};
  return kinds.map(({ kind, items }) => {
    const rows = [...items].map(([id, label]) => ({ id, label, job: mentioned(jobs, jobWords, id, label), decided: mentioned(bible, bibleWords, id, label) }));
    return { kind, total: rows.length, inJobs: rows.filter((r) => r.job).length, inBible: rows.filter((r) => r.decided).length, decisions: coverage[kind]?.decisions || [], items: rows };
  }).sort((a, b) => b.total - a.total);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const kinds = await buildInventory();
  const items = kinds.reduce((a, k) => a + k.total, 0);
  const noDecision = kinds.filter((k) => !k.decisions.length);
  console.log(`${kinds.length} kinds of thing, ${items} things. Kinds with no decision assigned: ${noDecision.length}. Kinds no job mentions at all: ${kinds.filter((k) => !k.inJobs).length}.`);
  console.log('things  in-jobs  in-bible  kind');
  for (const k of kinds.slice(0, Number(process.env.INVENTORY_ROWS || 40))) console.log(String(k.total).padStart(6), String(k.inJobs).padStart(8), String(k.inBible).padStart(9), ' ', k.kind);
  if (process.argv.includes('--json')) {
    mkdirSync(join(ROOT, '.devshots/director/coverage'), { recursive: true });
    const out = join(ROOT, '.devshots/director/coverage/inventory.json');
    writeFileSync(out, JSON.stringify(kinds));
    console.log(`written ${rel(out)}`);
  }
}
