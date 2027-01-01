#!/usr/bin/env node
// Change fields on job rows that already exist in plans/first-hour/fh2-jobs.json, touching nothing else.
// The partner of fnd-add.mjs: the list is tens of thousands of lines that many agents edit, so a value is replaced as
// text in place and every other row is proven unchanged before anything is written.
//
//   node scripts/fleet/fnd-edit.mjs <spec.mjs> [<spec.mjs> ...] [--dry]
//
// A spec is a module:
//   export const scopes = { 'group-id': 'later' }; // or 'foundation' / 'first-hour'
//   export const edits = { 'ROW-ID': { priority: 3, design: 'new text', dependsOn: old => [...old, 'OTHER'] } };
//   export const ranks = { 3: 'ROW-A ROW-B', 90: 'ROW-C' };          // priority: ids
// A function receives the present value (undefined when absent). craft is one field: give all of it, or old => ({ ...old, level: 'any' }).
// Give supersededBy a row id to retire a row.
// A row a builder holds (.devshots/fleet/fnd-assigned.json) is refused.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { craftProblems } from '../../plans/first-hour/fh2-status.mjs';

const FILE = 'plans/first-hour/fh2-jobs.json';
const escape = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const same = (a, b) => JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort());

// Pure: returns the new file text and the rows it changed. `edits` is { id: { field: value | old => value } }.
export function planEdit(before, edits, held = new Set(), scopes = {}) {
  if (before.includes('\r\n')) throw Error('The work list has CRLF line endings. Stop and restore LF.');
  const old = JSON.parse(before), rows = new Map(old.briefs.map(b => [b.id, b]));
  const problems = [], wanted = new Map();
  let text = before;
  for (const [id, fields] of Object.entries(edits)) {
    const row = rows.get(id);
    if (!row) { problems.push(`${id}: no such row`); continue; }
    if (held.has(id)) { problems.push(`${id}: a builder holds it`); continue; }
    const next = { ...row };
    for (const [field, to] of Object.entries(fields)) {
      let value;
      try { value = typeof to === 'function' ? to(row[field]) : to; } catch (e) { problems.push(`${id}.${field}: ${e.message}`); continue; }
      if (value === undefined) { problems.push(`${id}.${field}: no value`); continue; }
      if (field === 'craft') {
        const wrong = craftProblems(value);
        if (wrong.length) { problems.push(...wrong.map(p => `${id}: ${p}`)); continue; }
      }
      if (field === 'files') value = value.map(f => f.replace(/^\+/, ''));   // '+path' marks a file the row creates
      if (JSON.stringify(value) === JSON.stringify(row[field])) continue;
      next[field] = value;
      text = splice(text, id, field, value, row[field]);
    }
    if (!same(next, row)) wanted.set(id, next);
  }
  const changedGroups = [];
  for (const [id, scope] of Object.entries(scopes)) {
    const group = old.assignments?.find(g => g.id === id);
    if (!group) { problems.push(`${id}: no such assignment`); continue; }
    if (!['foundation', 'first-hour', 'later'].includes(scope)) { problems.push(`${id}: unknown scope ${scope}`); continue; }
    if (group.scope === scope) continue;
    if (group.parts.some(p => held.has(p))) { problems.push(`${id}: a builder holds a member`); continue; }
    text = splice(text, id, 'scope', scope, group.scope);
    group.scope = scope;
    changedGroups.push(id);
  }
  const now = JSON.parse(text);
  if (JSON.stringify(now.assignments) !== JSON.stringify(old.assignments) || now.briefs.length !== old.briefs.length) throw Error('The shape of the list moved.');
  now.briefs.forEach((b, i) => { if (!same(b, wanted.get(b.id) || old.briefs[i])) throw Error('An unexpected change in ' + b.id); });
  for (const b of wanted.values()) {
    for (const d of b.dependsOn || []) if (!rows.has(d)) problems.push(`${b.id}: unknown dependsOn ${d}`);
    if (b.supersededBy && !rows.has(b.supersededBy)) problems.push(`${b.id}: unknown supersededBy ${b.supersededBy}`);
  }
  return { text, changed: [...wanted.keys()], changedGroups, problems };
}

// Rows were written by several tools, so each keeps its own indent. Find the row by its id line,
// read that indent, and replace or append one field inside the row's own braces.
function splice(text, id, field, value, current) {
  const at = new RegExp('\\n( *)"id": ' + escape(JSON.stringify(id)) + ',').exec(text);
  if (!at) return spliceLine(text, id, field, value);
  const pad = at[1], outer = pad.slice(2);
  const from = text.lastIndexOf('\n' + outer + '{', at.index), to = text.indexOf('\n' + outer + '}', at.index);
  let row = text.slice(from, to);
  const json = JSON.stringify(value, null, 2).split('\n').map((l, i) => i ? pad + l : l).join('\n');
  if (current === undefined) row += `,\n${pad}"${field}": ${json}`;
  else {
    const key = `\n${pad}"${field}": `, start = row.indexOf(key) + key.length;
    if (start < key.length) throw Error(`Field text not found: ${id}.${field}`);
    const open = row[start], block = (open === '[' || open === '{') && row[start + 1] === '\n';
    let end = block ? row.indexOf(`\n${pad}${open === '[' ? ']' : '}'}`, start) + pad.length + 2 : row.indexOf('\n', start);
    if (end < 0) end = row.length;
    if (!block && row[end - 1] === ',') end--;
    row = row.slice(0, start) + json + row.slice(end);
  }
  return text.slice(0, from) + row + text.slice(to);
}

// Finished and a few older rows are a whole object on one line. Those are read, changed and written back as one line.
function spliceLine(text, id, field, value) {
  const at = new RegExp('\\n( *)(\\{"id": ?' + escape(JSON.stringify(id)) + ',.*\\})(,?)(?=\\n)').exec(text);
  if (!at) throw Error('Row text not found: ' + id);
  const row = JSON.stringify({ ...JSON.parse(at[2]), [field]: value });
  return text.slice(0, at.index) + '\n' + at[1] + row + at[3] + text.slice(at.index + at[0].length);
}

async function main(args) {
  const dry = args.includes('--dry'), specs = args.filter(a => a !== '--dry');
  if (!specs.length) throw Error('Usage: fnd-edit.mjs <spec.mjs> [<spec.mjs> ...] [--dry]');
  const edits = {}, scopes = {};
  const put = (id, fields) => {
    for (const f of Object.keys(fields)) if (edits[id] && f in edits[id]) throw Error(`Two specs set ${id}.${f}`);
    edits[id] = { ...edits[id], ...fields };
  };
  for (const s of specs) {
    const mod = await import(pathToFileURL(path.resolve(s)).href);
    for (const [id, scope] of Object.entries(mod.scopes || {})) {
      if (Object.hasOwn(scopes, id)) throw Error('Two scopes for ' + id);
      scopes[id] = scope;
    }
    for (const [id, fields] of Object.entries(mod.edits || {})) put(id, fields);
    for (const [p, ids] of Object.entries(mod.ranks || {})) for (const id of ids.trim().split(/\s+/).filter(Boolean)) put(id, { priority: Number(p) });
  }
  const claims = '.devshots/fleet/fnd-assigned.json';
  const held = new Set(existsSync(claims) ? JSON.parse(readFileSync(claims, 'utf8')).map(c => c.id) : []);
  const before = readFileSync(FILE, 'utf8'), out = planEdit(before, edits, held, scopes);
  for (const p of out.problems) console.log('PROBLEM ' + p);
  console.log(`${out.changed.length} rows and ${out.changedGroups.length} assignment scopes ${out.problems.length || dry ? 'would change' : 'changed'}`);
  if (out.problems.length) { process.exitCode = 1; return; }
  if (dry) return;
  if (readFileSync(FILE, 'utf8') !== before) throw Error('The list moved while this ran. Run it again.');
  writeFileSync(FILE, out.text);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch(e => { console.error(e.message); process.exitCode = 1; });
}
