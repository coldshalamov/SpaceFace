#!/usr/bin/env node
// Keeps the world blocks in step with the plan bank. Reads blocks/*.md, proposed-jobs/*.mjs and
// plans/first-hour/fh2-jobs.json. Never edits the job list. How to read a block: HOW_TO.md.
//
//   node design/overhaul/world/check.mjs              what is out of step (exit 1 when a page is broken)
//   node design/overhaul/world/check.mjs --unclaimed  also list open jobs about a place that its block never names
//   node design/overhaul/world/check.mjs --all        every line of a list that is cut short
//   node design/overhaul/world/check.mjs --write      redraw maps/*.svg and the made tables in README.md and JOBS.md
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, '..', '..', '..');
const args = new Set(process.argv.slice(2));
const LOOKS = ["won't move", 'throw it', 'breaks', 'carries you'];
const KINDS = [...LOOKS, 'takes it', 'way through', 'building', 'people', 'scenery'];
const VERBS = ['use', 'change', 'sooner', 'later', 'hold', 'drop', 'replace', 'new'];
const AGAINST = [['sooner', 'later'], ...['drop', 'replace', 'hold'].flatMap(gone => ['use', 'change', 'sooner', 'later'].map(kept => [kept, gone])), ['drop', 'replace'], ['drop', 'hold'], ['replace', 'hold']];
const PARTS = {
  common: ["What it's made of", 'After F', 'What you see and hear', 'What stays changed', 'What it joins', 'First version', 'Plan jobs', 'Still open', 'Whose idea'],
  place: ['What you do', 'From above, and behind your ship', "Who's there"],
};
const STATES = ['proposed', 'agreed', 'building', 'in the game'];
const broken = [], notes = [], waits = [];
// Windows may check files out with CRLF line ends. Everything below expects LF.
const read = file => readFileSync(file, 'utf8').replace(/\r\n/g, '\n');

// ---------- reading ----------
const cells = line => line.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map(c => c.trim());
function table(text, firstHeader) {
  const lines = text.split('\n');
  const at = lines.findIndex(l => l.startsWith('|') && cells(l)[0] === firstHeader);
  if (at < 0) return [];
  const rows = [];
  for (let i = at + 2; i < lines.length && lines[i].startsWith('|'); i++) rows.push(cells(lines[i]));
  return rows;
}
function readBlock(file) {
  const text = read(join(HERE, 'blocks', file));
  const fm = text.match(/^---\n([\s\S]*?)\n---\n/);
  const b = { file, text, block: file.slice(0, -3), name: file, sections: {}, neighbours: [], pieces: [], jobs: [], lead: '' };
  if (!fm) { broken.push(`${file}: no table at the top`); return b; }
  b.state = '';
  for (const line of fm[1].split('\n')) { const i = line.indexOf(':'); if (i > 0) b[line.slice(0, i).trim()] = line.slice(i + 1).trim(); }
  b.neighbours = (b.neighbours || '').split(',').map(s => s.trim()).filter(Boolean);
  for (const part of text.slice(fm[0].length).split(/\n(?=## )/)) {
    const h = part.match(/^## (.+)/); if (h) b.sections[h[1].trim()] = part;
  }
  b.lead = (text.slice(fm[0].length).split(/\n\s*\n/).map(p => p.trim()).find(p => p && !p.startsWith('#') && !p.startsWith('!')) || '').replace(/\s*\n\s*/g, ' ');
  b.pieces = table(b.sections["What it's made of"] || '', 'Piece');
  b.jobs = table(b.sections['Plan jobs'] || '', 'Job').map(([id, what = '', why = '']) => ({ id: id.replace(/[`*]/g, ''), verb: what.split(/[\s,.:;]/)[0], what, why }));
  return b;
}
const num = String.raw`(-?\d+(?:\.\d+)?)`;
const pt = `${num},\\s*${num}`;
export function parseWhere(s) {
  let m;
  if (/^anywhere/.test(s)) return { shape: 'none' };
  if ((m = s.match(new RegExp(`^ring ${num} round ${pt}(?:, (\\d+) of them)?`)))) return { shape: 'ring', r: +m[1], x: +m[2], z: +m[3], n: +(m[4] || 1) };
  if ((m = s.match(new RegExp(`^spread ${num} round ${pt}(?:, (\\d+) of them)?`)))) return { shape: 'spread', r: +m[1], x: +m[2], z: +m[3], n: +(m[4] || 6) };
  if ((m = s.match(new RegExp(`^line ${pt} to ${pt}(?:, (\\d+) of them)?`)))) return { shape: 'line', a: [+m[1], +m[2]], b: [+m[3], +m[4]], n: +(m[5] || 2) };
  if (s.startsWith('path ')) { const p = s.slice(5).split('>').map(q => q.match(new RegExp(`^\\s*${pt}`))); if (p.every(Boolean)) return { shape: 'path', pts: p.map(q => [+q[1], +q[2]]) }; }
  if ((m = s.match(new RegExp(`^${pt}`)))) return { shape: 'at', x: +m[1], z: +m[2] };
  return null;
}
export function parseSize(s) {
  let m;
  if ((m = s.match(new RegExp(`^r ${num}`)))) return { r: +m[1] };
  if ((m = s.match(new RegExp(`^${num} x ${num}`)))) return { w: +m[1], h: +m[2] };
  return null;
}

// ---------- the plan bank ----------
const BANK = join(REPO, 'plans/first-hour/fh2-jobs.json');
const bankText = read(BANK), bank = JSON.parse(bankText).briefs;
const byId = new Map(bank.map(b => [b.id, b]));
const nextOf = r => r.supersededBy || r.absorbedInto;
const git = (...a) => { try { return execFileSync('git', a, { cwd: REPO, encoding: 'utf8', maxBuffer: 256 << 20, stdio: ['ignore', 'pipe', 'ignore'] }); } catch { return null; } };
const lastJobs = existsSync(join(HERE, 'JOBS.md')) ? table(read(join(HERE, 'JOBS.md')), 'Job') : [];
// A job has landed when a commit carries its tag, read the way the director's own tools read it. A copy with only part of
// the history can miss some, so there the last full answer, kept in JOBS.md, still counts.
let partHistory = false;
async function landedJobs() {
  const log = git('log', '--format=%s');
  partHistory = log === null || git('rev-parse', '--is-shallow-repository')?.trim() !== 'false';
  const out = new Set(partHistory ? lastJobs.filter(r => r[1] === 'landed').map(r => r[0]) : []);
  if (log === null) return out;
  const { landedTagsFromSubjects } = await import(pathToFileURL(join(REPO, 'scripts/lib/landingDeletes.mjs')).href);
  const plain = t => t.replace(/^(fh2|FND):/, '').replace(/^fh2-/, '');
  const tags = new Set([...landedTagsFromSubjects(log.split('\n'), bank)].map(plain));
  for (const r of bank) if ([r.id, ...(r.aliases || []), ...(r.tagAliases || [])].some(n => tags.has(plain(n)))) out.add(r.id);
  return out;
}
const landed = await landedJobs();
const isOpen = r => !nextOf(r) && !r.closed && !landed.has(r.id);
const fresh = [], freshGroups = [];
for (const f of readdirSync(join(HERE, 'proposed-jobs')).filter(f => f.endsWith('.mjs')).sort()) {
  try {
    const mod = await import(pathToFileURL(join(HERE, 'proposed-jobs', f)).href);
    fresh.push(...(mod.rows || []).map(r => ({ ...r, from: f }))); freshGroups.push(...(mod.groups || []));
  } catch (e) { broken.push(`proposed-jobs/${f}: can't be read (${String(e.message).split('\n')[0]})`); }
}
const freshById = new Map(fresh.map(r => [r.id, r]));

// ---------- the checks ----------
const blocks = readdirSync(join(HERE, 'blocks')).filter(f => f.endsWith('.md')).sort().map(readBlock);
const blockById = new Map(blocks.map(b => [b.block, b]));
const claims = new Map();
for (const b of blocks) {
  if (b.state === undefined) continue;
  const say = m => broken.push(`${b.file}: ${m}`);
  if (`${b.block}.md` !== b.file) say(`its block name is ${b.block}`);
  if (!STATES.includes(b.state)) say(`state "${b.state}" is not one of ${STATES.join(', ')}`);
  for (const p of [...PARTS.common, ...(b.kind === 'through' ? [] : PARTS.place)]) if (!b.sections[p]) say(`has no "${p}"`);
  if (!b.pieces.length) say('has no pieces table');
  for (const p of b.pieces) {
    const [name, where = '', y = '', size = '', kind = ''] = p;
    if (p.length !== 6) say(`"${name}" has ${p.length} cells, not 6`);
    if (!KINDS.includes(kind)) say(`"${name}": kind "${kind}" is not one of the listed kinds`);
    if (!parseWhere(where)) say(`"${name}": can't read where "${where}"`);
    if (!/^-?\d+( to -?\d+)?/.test(y)) say(`"${name}": can't read up or down "${y}"`);
    if (!parseSize(size)) say(`"${name}": can't read size "${size}"`);
  }
  for (const n of b.neighbours) {
    if (!blockById.has(n)) say(`names a neighbour "${n}" with no page`);
    else if (b.kind !== 'through' && blockById.get(n).kind !== 'through' && !blockById.get(n).neighbours.includes(b.block)) say(`names ${n} as a neighbour, and ${n} doesn't name it back`);
  }
  for (const m of b.text.matchAll(/\]\(((?!https?:|#)[^)]+)\)/g)) {
    const target = m[1].split('#')[0];
    if (target.startsWith('../maps/')) continue;
    if (!existsSync(join(HERE, 'blocks', target))) say(`links to ${target}, which isn't there`);
  }
  for (const [i, j] of b.jobs.entries()) {
    if (b.jobs.findIndex(o => o.id === j.id) < i) say(`names ${j.id} twice`);
    if (j.verb === 'sooner' && !/^sooner, about \d+/.test(j.what)) say(`${j.id}: say where, as in "sooner, about 28"`);
    if (!VERBS.includes(j.verb)) say(`${j.id}: "${j.what}" doesn't start with one of ${VERBS.join(', ')}`);
    if (j.verb === 'new') {
      if (byId.has(j.id)) notes.push(`${b.block}: ${j.id} is marked new and is in the plan bank now. Change it to use or change`);
      else if (!freshById.has(j.id)) say(`${j.id} is marked new and isn't in proposed-jobs/`);
    } else if (!byId.has(j.id)) {
      if (freshById.has(j.id)) say(`${j.id} isn't in the plan bank yet, so mark it new`);
      else say(`${j.id} isn't in the plan bank`);
    } else {
      const next = nextOf(byId.get(j.id));
      if (next && j.verb !== 'drop' && j.verb !== 'replace') notes.push(`${b.block}: ${j.id} has been replaced by ${next} in the plan bank`);
      if (byId.get(j.id).closed && j.verb !== 'drop' && j.verb !== 'replace') notes.push(`${b.block}: ${j.id} has been cut from the plan bank`);
      if (landed.has(j.id) && j.verb !== 'use') notes.push(`${b.block}: ${j.id} has landed, and the page still says "${j.what}"`);
    }
    if (!claims.has(j.id)) claims.set(j.id, []);
    claims.get(j.id).push({ block: b.block, verb: j.verb, about: j.what.match(/^sooner, about (\d+)/)?.[1], why: j.why });
  }
}
for (const [id, list] of claims) for (const [x, y] of AGAINST) {
  const a = list.filter(c => c.verb === x), c = list.filter(d => d.verb === y);
  if (a.length && c.length) broken.push(`${id}: ${a.map(d => d.block).join(', ')} says ${x}, ${c.map(d => d.block).join(', ')} says ${y}`);
}
for (const [id, list] of claims) {
  const said = [...new Set(list.map(c => c.about).filter(Boolean))];
  if (said.length > 1) broken.push(`${id}: blocks want it at different places in the queue (${list.filter(c => c.about).map(c => `${c.block} ${c.about}`).join(', ')})`);
}
for (const r of fresh) if (!claims.has(r.id) && !byId.has(r.id)) broken.push(`proposed-jobs/${r.from}: no block names ${r.id}`);
if (fresh.length) {
  // The same placing rules the director's tool uses, without writing anything.
  const FOLDERS = ['src', 'scripts', 'test', 'docs', 'electron', 'design', 'plans', 'styles', 'assets', 'tools', 'index.html', 'package.json'];
  const tracked = git('ls-files', ...FOLDERS)?.split('\n').filter(Boolean);
  if (!tracked) notes.push('git gave no list of files, so the files that new jobs name were not checked');
  else {
    const { planInsert } = await import(pathToFileURL(join(REPO, 'scripts/fleet/fnd-add.mjs')).href);
    try { for (const p of planInsert(bankText, { rows: fresh.map(({ from, ...r }) => r), groups: freshGroups, tracked }).problems) broken.push(`proposed-jobs: ${p}`); }
    catch (e) { broken.push(`proposed-jobs: ${e.message}`); }
  }
}

// ---------- what waits on what ----------
// Two notes. A job that waits on one a block wants gone, and a job wanted sooner than something it waits on. Either goes
// quiet once the Why cell of one of the two jobs names the other, because then somebody has thought about it.
const GONE = ['drop', 'replace', 'hold'];
const wants = id => claims.get(id) || [];
const gone = id => wants(id).filter(c => GONE.includes(c.verb));
const named = (a, b) => [[a, b], [b, a]].some(([x, y]) => wants(x).some(c => new RegExp(`(?<![\\w-])${y}(?![\\w-])`).test(c.why)));
const wantedAt = id => +(wants(id).find(c => c.about)?.about ?? byId.get(id)?.priority ?? freshById.get(id)?.priority ?? NaN);
const stuck = new Map();
for (const r of [...bank.filter(isOpen), ...fresh.filter(r => !byId.has(r.id))]) {
  if (gone(r.id).length) continue;
  const moved = freshById.has(r.id) || wants(r.id).some(c => c.about);
  for (const dep of r.dependsOn || []) {
    const d = byId.has(dep) && nextOf(byId.get(dep)) || dep;
    if (landed.has(d) || named(r.id, d)) continue;
    if (gone(d).length) stuck.set(d, [...(stuck.get(d) || []), r.id]);
    else if (moved && wantedAt(d) > wantedAt(r.id)) waits.push(`${r.id}, about ${wantedAt(r.id)}, waits on ${d}, at ${wantedAt(d)}. The queue would pull that one up as well`);
  }
}
for (const [d, ids] of [...stuck].sort((a, b) => a[0].localeCompare(b[0]))) {
  const who = gone(d).map(c => c.block), more = ids.length > 4 ? ` and ${ids.length - 4} more` : '';
  waits.push(`${ids.slice(0, 4).join(', ')}${more} ${ids.length > 1 ? 'wait' : 'waits'} on ${d}, which ${who.join(' and ')} ${who.length > 1 ? 'want' : 'wants'} to ${gone(d)[0].verb}`);
}
// New jobs that wait on each other in a ring can never start.
const ring = (id, path = []) => path.includes(id) ? [...path.slice(path.indexOf(id)), id] : (freshById.get(id)?.dependsOn || []).map(d => ring(d, [...path, id])).find(Boolean);
for (const r of fresh) { const loop = ring(r.id); if (loop) { broken.push(`proposed-jobs: ${loop.join(' waits on ')}`); break; } }

// ---------- drawing ----------
const COLOUR = { "won't move": '#5b6472', 'throw it': '#2f7fd6', breaks: '#d9822b', 'carries you': '#2a9d6f', 'takes it': '#9b6bd3', 'way through': '#111827', building: '#8a7a5c', people: '#c0392b', scenery: '#b8bec8' };
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const clean = s => s.replace(/\s*\(built\)/, '').replace(/[*`]/g, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');
let seed = 1; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
function spots(w) {
  if (w.shape === 'at') return [[w.x, w.z]];
  if (w.shape === 'ring') return Array.from({ length: w.n }, (_, i) => { const a = -Math.PI / 2 + i * 2 * Math.PI / w.n; return [w.x + w.r * Math.cos(a), w.z + w.r * Math.sin(a)]; });
  if (w.shape === 'spread') { seed = Math.abs(Math.round(w.x * 7 + w.z * 13 + w.r)) + 1; return Array.from({ length: w.n }, () => { const a = rnd() * 2 * Math.PI, r = w.r * Math.sqrt(rnd()); return [w.x + r * Math.cos(a), w.z + r * Math.sin(a)]; }); }
  if (w.shape === 'line') return Array.from({ length: w.n }, (_, i) => { const t = w.n < 2 ? 0 : i / (w.n - 1); return [w.a[0] + (w.b[0] - w.a[0]) * t, w.a[1] + (w.b[1] - w.a[1]) * t]; });
  return [];
}
function drawBlock(b) {
  const items = b.pieces.map(([name, where = '', y = '', size = '', kind], i) => ({ i: i + 1, name: clean(name), w: parseWhere(where), y, s: parseSize(size), kind })).filter(p => p.w && p.s && p.w.shape !== 'none' && /^-?\d/.test(p.y) && KINDS.includes(p.kind));
  if (!items.length) return null;
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  const grow = (x, z, r) => { x0 = Math.min(x0, x - r); x1 = Math.max(x1, x + r); z0 = Math.min(z0, z - r); z1 = Math.max(z1, z + r); };
  for (const p of items) { const r = p.s.r ?? Math.max(p.s.w, p.s.h) / 2; for (const [x, z] of p.w.shape === 'path' ? p.w.pts : spots(p.w)) grow(x, z, r); }
  const span = Math.max(x1 - x0, z1 - z0, 200) * 1.12, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  const yOf = p => { const m = String(p.y).match(/^(-?\d+)(?: to (-?\d+))?/); const a = +m[1], c = m[2] != null ? +m[2] : a; return [Math.max(a, c), Math.min(a, c)]; };
  const deep = items.filter(p => yOf(p)[1] < 0 || yOf(p)[0] > 0), cut = deep.length ? 340 : 0;
  const W = 900, legendRow = 26, H = 900 + cut + 40 + Math.ceil(items.length / 2) * legendRow + 20, k = W / span;
  const X = x => (x - cx) * k + W / 2, Z = z => (z - cz) * k + W / 2;
  const out = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" font-family="system-ui, sans-serif">`, `<rect width="${W}" height="${H}" fill="#f6f7f9"/>`, `<rect width="${W}" height="${W}" fill="#e9edf2"/>`];
  const big = p => p.s.r ?? Math.max(p.s.w, p.s.h) / 2;
  const used = [];
  for (const p of [...items].sort((a, b2) => (b2.kind === 'takes it') - (a.kind === 'takes it') || big(b2) - big(a))) {
    const c = COLOUR[p.kind] || '#777', soft = p.kind === 'takes it' || p.kind === 'scenery';
    const style = soft ? `fill="${c}" fill-opacity=".16" stroke="${c}" stroke-dasharray="6 5" stroke-width="2"` : `fill="${c}" fill-opacity="${String(p.y).startsWith('-') ? '.45' : '.9'}" stroke="#fff" stroke-width="1"`;
    if (p.w.shape === 'ring' && p.w.n > 2) out.push(`<circle cx="${X(p.w.x).toFixed(1)}" cy="${Z(p.w.z).toFixed(1)}" r="${(p.w.r * k).toFixed(1)}" fill="none" stroke="${c}" stroke-opacity=".3" stroke-width="1.5"/>`);
    let at;
    if (p.w.shape === 'path') {
      const width = Math.max(4, Math.min(p.s.w ?? 2 * p.s.r, p.s.h ?? 2 * p.s.r) * k);
      out.push(`<polyline points="${p.w.pts.map(([x, z]) => `${X(x).toFixed(1)},${Z(z).toFixed(1)}`).join(' ')}" fill="none" stroke="${c}" stroke-opacity=".45" stroke-width="${width.toFixed(1)}" stroke-linejoin="round" stroke-linecap="round"/>`);
      at = p.w.pts[Math.floor((p.w.pts.length - 1) / 2)];
    } else {
      const all = spots(p.w); at = all[0];
      for (const [x, z] of all) out.push(p.s.r != null ? `<circle cx="${X(x).toFixed(1)}" cy="${Z(z).toFixed(1)}" r="${Math.max(3, p.s.r * k).toFixed(1)}" ${style}/>`
        : `<rect x="${(X(x) - Math.max(3, p.s.w * k / 2)).toFixed(1)}" y="${(Z(z) - Math.max(3, p.s.h * k / 2)).toFixed(1)}" width="${Math.max(6, p.s.w * k).toFixed(1)}" height="${Math.max(6, p.s.h * k).toFixed(1)}" rx="2" ${style}/>`);
    }
    let lx = X(at[0]) + 11, ly = Z(at[1]) - 11;
    for (let t = 0; t < 40 && used.some(([a, d]) => Math.abs(a - lx) < 23 && Math.abs(d - ly) < 21); t++) { ly += 21; if (ly > W - 14) { ly = 14; lx += 24; } }
    lx = Math.min(W - 14, Math.max(14, lx)); ly = Math.min(W - 14, Math.max(14, ly)); used.push([lx, ly]);
    p.label = `<circle cx="${lx.toFixed(1)}" cy="${ly.toFixed(1)}" r="10" fill="#fff" stroke="${c}" stroke-width="2"/><text x="${lx.toFixed(1)}" y="${(ly + 4).toFixed(1)}" font-size="12" text-anchor="middle" fill="#111">${p.i}</text>`;
  }
  out.push(...items.map(p => p.label));
  const nice = [50, 100, 200, 500, 1000, 2000].find(n => n * k > 70) || 2000;
  out.push(`<line x1="24" y1="${W - 24}" x2="${(24 + nice * k).toFixed(1)}" y2="${W - 24}" stroke="#111" stroke-width="3"/><text x="24" y="${W - 32}" font-size="14" fill="#111">${nice} units · starter ship is 28</text>`);
  if (cut) {
    // Seen from the side: only the pieces above or below the level you arrive on, with their own scale.
    const half = p => (p.s.r ?? p.s.w / 2), xs = deep.flatMap(p => (p.w.shape === 'path' ? p.w.pts : spots(p.w)).flatMap(([x]) => [x - half(p), x + half(p)]));
    const lo = Math.min(...xs), hi = Math.max(...xs), top = Math.max(60, ...deep.map(p => yOf(p)[0])), floor = Math.min(-60, ...deep.map(p => yOf(p)[1]));
    const k2 = Math.min((W - 80) / Math.max(hi - lo, 1), (cut - 70) / (top - floor)), SX = x => (x - (lo + hi) / 2) * k2 + W / 2, SY = y => W + 44 + (top - y) * k2, tags = [];
    out.push(`<rect y="${W}" width="${W}" height="${cut}" fill="#dde3ea"/><text x="24" y="${W + 24}" font-size="14" fill="#111">From the side. The line is the level you arrive on.</text><line x1="0" x2="${W}" y1="${SY(0).toFixed(1)}" y2="${SY(0).toFixed(1)}" stroke="#111" stroke-width="2" stroke-dasharray="8 6"/>`);
    for (const p of [...deep].sort((a, b2) => (yOf(b2)[0] - yOf(b2)[1]) - (yOf(a)[0] - yOf(a)[1]))) {
      const [a, c] = yOf(p), tall = Math.max(5, (a - c) * k2), all = p.w.shape === 'path' ? [[(Math.min(...p.w.pts.map(q => q[0])) + Math.max(...p.w.pts.map(q => q[0]))) / 2, 0]] : spots(p.w);
      const wide = p.w.shape === 'path' ? (Math.max(...p.w.pts.map(q => q[0])) - Math.min(...p.w.pts.map(q => q[0]))) * k2 + 6 : Math.max(5, 2 * half(p) * k2), soft = p.kind === 'takes it' || p.kind === 'scenery' || a - c > 120;
      for (const [x] of all) out.push(`<rect x="${(SX(x) - wide / 2).toFixed(1)}" y="${SY(a).toFixed(1)}" width="${wide.toFixed(1)}" height="${tall.toFixed(1)}" fill="${COLOUR[p.kind]}" fill-opacity="${soft ? '.22' : '.85'}" stroke="${COLOUR[p.kind]}"/>`);
      let lx = Math.min(W - 14, Math.max(14, SX(all[0][0]))), ly = SY((a + c) / 2);
      for (let t = 0; t < 40 && tags.some(([u, v]) => Math.abs(u - lx) < 23 && Math.abs(v - ly) < 21); t++) { lx += 24; if (lx > W - 14) { lx = 14; ly += 21; } }
      tags.push([lx, ly, p]);
    }
    for (const [lx, ly, p] of tags) out.push(`<circle cx="${lx.toFixed(1)}" cy="${ly.toFixed(1)}" r="10" fill="#fff" stroke="${COLOUR[p.kind]}" stroke-width="2"/><text x="${lx.toFixed(1)}" y="${(ly + 4).toFixed(1)}" font-size="12" text-anchor="middle" fill="#111">${p.i}</text>`);
  }
  items.forEach((p, i) => {
    const x = i % 2 ? W / 2 + 10 : 20, y = W + cut + 32 + Math.floor(i / 2) * legendRow, low = String(p.y) !== '0' ? ` (${p.y})` : '';
    const label = `${p.name}${low}`;
    out.push(`<circle cx="${x + 8}" cy="${y}" r="8" fill="${COLOUR[p.kind]}"/><text x="${x + 8}" y="${y + 4}" font-size="10" text-anchor="middle" fill="#fff">${p.i}</text><text x="${x + 24}" y="${y + 5}" font-size="14" fill="#111">${esc(label.length > 52 ? label.slice(0, 51) + '…' : label)}</text>`);
  });
  out.push('</svg>');
  return out.join('\n') + '\n';
}
const FILL = { big: '#f4c97a', 'one idea': '#a9cdf0', small: '#cfe8c6', road: '#dfe3e8', room: '#e3b8c6' };
async function drawWorld() {
  const { SECTOR_GLOBAL_ORIGINS, SECTOR_ORIGIN_LATTICE_WU: L } = await import(pathToFileURL(join(REPO, 'src/data/sectorCoordinates.js')).href);
  const here = blocks.filter(b => SECTOR_GLOBAL_ORIGINS[b.sector] && b.chart !== 'no').map(b => ({ b, x: SECTOR_GLOBAL_ORIGINS[b.sector].x / L, y: SECTOR_GLOBAL_ORIGINS[b.sector].z / L }));
  const S = 64, P = 90, minX = Math.min(...here.map(h => h.x)), minY = Math.min(...here.map(h => h.y)), W = (Math.max(...here.map(h => h.x)) - minX) * S + 2 * P, H = (Math.max(...here.map(h => h.y)) - minY) * S + 2 * P;
  const X = h => (h.x - minX) * S + P, Y = h => (h.y - minY) * S + P, at = new Map(here.map(h => [h.b.block, h]));
  const out = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" font-family="system-ui, sans-serif">`, `<rect width="${W}" height="${H}" fill="#f6f7f9"/>`];
  const seen = new Set();
  for (const h of here) for (const n of h.b.neighbours) { const o = at.get(n), key = [h.b.block, n].sort().join(); if (!o || seen.has(key)) continue; seen.add(key); 
    // Bend a road that would run through a place it doesn't stop at.
    const [ax, ay, bx, by] = [X(h), Y(h), X(o), Y(o)], len = Math.hypot(bx - ax, by - ay);
    const inWay = here.some(q => { if (q === h || q === o) return false; const t = ((X(q) - ax) * (bx - ax) + (Y(q) - ay) * (by - ay)) / len ** 2; return t > 0.05 && t < 0.95 && Math.hypot(X(q) - ax - t * (bx - ax), Y(q) + 20 - ay - t * (by - ay)) < 48; });
    const mx = (ax + bx) / 2 - (by - ay) / len * (inWay ? 280 : 0), my = (ay + by) / 2 + (bx - ax) / len * (inWay ? 280 : 0);
    out.push(`<path d="M${ax} ${ay} Q${mx.toFixed(1)} ${my.toFixed(1)} ${bx} ${by}" fill="none" stroke="#9aa3af" stroke-width="3"/>`); }
  for (const h of here) {
    const kind = h.b.kind === 'place' ? h.b.size : h.b.kind, r = { big: 38, 'one idea': 30, small: 23, room: 26, road: 13 }[kind] || 20;
    out.push(`<circle cx="${X(h)}" cy="${Y(h)}" r="${r}" fill="${FILL[kind] || '#ddd'}" stroke="#374151" stroke-width="2"/>`);
    const words = h.b.name.replace(/^The /, '').replace(/^Lagrange.*/, 'Lagrange').split(' '), lines = []; for (const w of words) { if (lines.length && (lines.at(-1) + ' ' + w).length <= 12) lines[lines.length - 1] += ' ' + w; else lines.push(w); }
    const below = Y(h) + r + 21;
    for (const look of ['fill="none" stroke="#f6f7f9" stroke-width="5" stroke-linejoin="round"', 'fill="#111"']) lines.forEach((t, i) => out.push(`<text x="${X(h)}" y="${below + i * 21}" font-size="21" font-weight="600" text-anchor="middle" ${look}>${esc(t)}</text>`));
  }
  Object.entries({ big: 'Big', 'one idea': 'One strong idea', small: 'Small', room: 'Swarm room', road: 'Road with a sight' }).forEach(([k, t], i) => out.push(`<circle cx="24" cy="${H - 150 + i * 29}" r="10" fill="${FILL[k]}" stroke="#374151"/><text x="42" y="${H - 143 + i * 29}" font-size="20" fill="#111">${t}</text>`));
  out.push('</svg>');
  return out.join('\n') + '\n';
}
const bankLine = id => { const r = byId.get(id), f = freshById.get(id); if (r) { const next = nextOf(r); return next ? `now ${next}` : landed.has(id) ? 'landed' : r.priority != null ? String(r.priority) : 'no number'; } return f ? `new, about ${f.priority}` : '?'; };
function tables() {
  // Lists and not tables: this is the page the owner reads on a phone.
  const rooms = ['foundry', 'lagrange', 'cryo'];
  const first = b => +(b.hours?.match(/\d+/)?.[0] ?? 99);
  const group = [['Places, in the order you would reach them', b => b.kind === 'place'], ['The three Swarm rooms', b => b.kind === 'room'], ['Roads, each with one thing to see', b => b.kind === 'road'], ['What runs through all of them', b => b.kind === 'through']];
  const out = [];
  for (const [title, pick] of group) {
    out.push(`### ${title}`, '');
    const sorted = blocks.filter(pick).sort((a, c) => a.kind === 'through' ? a.name.localeCompare(c.name) : a.kind === 'room' ? rooms.indexOf(a.block) - rooms.indexOf(c.block) : first(a) - first(c) || a.name.localeCompare(c.name));
    for (const b of sorted) {
      const thin = ((b.sections['Still open'] || '').match(/Thin:/g) || []).length, extra = [];
      if (b.state !== 'proposed') extra.push(b.state);
      if (b.kind === 'place' || b.kind === 'road') extra.push(`from about hour ${first(b)}`);
      if (thin) extra.push(thin === 1 ? 'one part not worked out' : `${thin} parts not worked out`);
      out.push(`- **[${b.name}](blocks/${b.file}):** ${b.lead}${extra.length ? ` *${extra.join(", ").replace(/^./, c => c.toUpperCase())}.*` : ""}`);
    }
    out.push('');
  }
  const jobs = ['| Job | In the plans at | Blocks and what they want |', '|---|---|---|'];
  for (const [id, list] of [...claims].sort((a, b) => a[0].localeCompare(b[0]))) jobs.push(`| ${id} | ${bankLine(id)} | ${list.map(c => `${c.block}: ${c.verb}`).join(' · ')} |`);
  return { blocks: out.join('\n').trim(), jobs: jobs.join('\n') };
}
function fill(file, parts) {
  let text = read(file), made = 0;
  for (const [name, body] of Object.entries(parts)) {
    const re = new RegExp(`(<!-- made by check\\.mjs: ${name} -->\\n)[\\s\\S]*?(<!-- end ${name} -->)`);
    if (re.test(text)) { made++; text = text.replace(re, (_, a, z) => `${a}\n${body}\n\n${z}`); }
  }
  if (!made) broken.push(`${basename(file)}: the "made by check.mjs" lines are missing, so its table was not redrawn`);
  writeFileSync(file, text);
}
if (args.has('--write')) {
  mkdirSync(join(HERE, 'maps'), { recursive: true });
  for (const b of blocks) if (b.kind !== 'through' || b.map === 'yes') { const svg = drawBlock(b); if (svg) writeFileSync(join(HERE, 'maps', `${b.block}.svg`), svg); }
  writeFileSync(join(HERE, 'maps', 'world.svg'), await drawWorld());
  const t = tables();
  for (const f of ['README.md', 'JOBS.md']) if (existsSync(join(HERE, f))) fill(join(HERE, f), t);
}

// ---------- saying it ----------
console.log(`${blocks.length} blocks, ${claims.size} jobs named (${fresh.length} new), ${bank.length} in the plan bank`);
if (notes.length) { console.log(`\nOut of step (${notes.length}): the plan bank has moved on`); for (const n of notes) console.log('  ' + n); }
if (waits.length) {
  console.log(`\nWaiting on something these pages move (${waits.length}). Change the verdict, or say what happens in the Why cell:`);
  for (const w of waits.slice(0, args.has('--all') ? Infinity : 20)) console.log('  ' + w);
  if (waits.length > 20 && !args.has('--all')) console.log(`  and ${waits.length - 20} more. Add --all to see them`);
}
if (partHistory) console.log('\nThis copy has only part of the git history, so work that has landed can look open here, and a line above may be about one. `git fetch --unshallow` fixes that.');
if (args.has('--unclaimed')) {
  console.log('\nOpen jobs about a place that its block never names:');
  for (const b of blocks.filter(x => x.kind !== 'through' && x.sector)) {
    const short = b.sector.replace(/^sector_(the_)?/, '').split('_')[0], words = [short, ...(b.search || '').split(',').map(s => s.trim()).filter(Boolean)];
    const re = new RegExp(`\\b(${words.join('|')})\\b`, 'i');
    const miss = bank.filter(r => r.priority != null && isOpen(r) && !claims.has(r.id) && re.test(`${r.id.replace(/-/g, ' ')} ${r.title}`));
    if (miss.length) { console.log(`  ${b.name}`); for (const r of miss) console.log(`    ${r.id} (${r.priority}) ${r.title}`); }
  }
}
if (broken.length) { console.log(`\nBroken (${broken.length}):`); for (const m of broken) console.log('  ' + m); process.exitCode = 1; } else console.log('\nNothing broken.');
