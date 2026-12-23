// Landing receipts shared by plans/first-hour/fh2-status.mjs and scripts/fleet/gate.mjs.
// A job row may carry:
//   deletes:  a path, or path:symbol, that must be gone from the landed tree;
//   ratchets: check-arch row ids that must still hold.
// A tagged job is landed only while every delete is absent and every ratchet row holds.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const TAG_SOURCE = '\\[([^\\]]+)\\]';
const IDENT = '[A-Za-z_$][\\w$]*';
const PATH_SEGMENT = '[A-Za-z0-9_.@+-]+';
const PATH_RE = new RegExp(`^${PATH_SEGMENT}(?:/${PATH_SEGMENT})*$`);
const IDENT_RE = new RegExp(`^${IDENT}(?:\\.${IDENT})*$`);
const DECL_RE = new RegExp(
  `^(?:export\\s+)?(?:default\\s+)?(?:async\\s+)?(?:function\\*?|class|const|let|var)\\s+${IDENT}`
  + `(?:\\s*\\(\\s*(?:${IDENT}(?:\\s*,\\s*${IDENT})*)?\\s*\\))?`
  + `(?:\\s*\\{)?`
  + `(?:\\s*=\\s*.+)?$`,
);
const LINE_RANGE_SYMBOL_RE = /^(?:L|line\s*:?\s*)?\d+(?:\s*(?:-|–|—|\.\.|:)\s*(?:L)?\d+)?$/i;
const LINE_WORD_RE = /\blines?\s+\d+/i;

export const DEFAULT_MANIFESTS = ['design/program/engine/replays/manifest.json'];
export const JOBS_PATH = 'plans/first-hour/fh2-jobs.json';

export function tagsInSubject(subject, aliases = new Map()) {
  const tags = [];
  for (const [, raw] of String(subject).matchAll(new RegExp(TAG_SOURCE, 'g'))) {
    const id = raw.replace(/^(?:fh2|FND):/, '');
    // Only explicitly registered packets may use a bare bracket or [fix:...] tag.
    const tag = aliases.get(raw) ?? (id !== raw ? aliases.get(id) ?? id : null);
    if (tag) tags.push(tag);
  }
  return tags;
}

export function isRevertSubject(subject) {
  return /^Revert\b/.test(String(subject));
}

// Subject tags in order with the raw bracket text that produced each one.
function subjectTagSightings(subjects, jobs = []) {
  // Decide reverts by row even when the original and the revert use different aliases.
  const aliases = new Map();
  for (const job of jobs) {
    for (const alias of job.tagAliases || []) aliases.set(alias, job.id);
  }
  const sightings = [];
  for (const subject of subjects) {
    const revert = isRevertSubject(subject);
    for (const [, raw] of String(subject).matchAll(new RegExp(TAG_SOURCE, 'g'))) {
      const id = raw.replace(/^(?:fh2|FND):/, '');
      const tag = aliases.get(raw) ?? (id !== raw ? aliases.get(id) ?? id : null);
      if (tag) sightings.push({ tag, raw, revert });
    }
  }
  return sightings;
}

// Subjects arrive newest first, so the first sighting of a tag decides: a tag whose newest
// commit is a Revert is not landed (the Revert subtracts the original landing); a later
// re-landing commit (newer than the Revert) makes it landed again.
export function landedTagsFromSubjects(subjects, jobs = []) {
  const decided = new Map();
  for (const { tag, revert } of subjectTagSightings(subjects, jobs)) {
    if (!decided.has(tag)) decided.set(tag, !revert);
  }
  return new Set([...decided].filter(([, landed]) => landed).map(([tag]) => tag));
}

const normalizeTag = (value) => String(value).trim().replace(/^fh2-/, '');

function jobNames(job) {
  const names = [job?.id];
  for (const key of ['aliases', 'tagAliases']) {
    if (Array.isArray(job?.[key])) names.push(...job[key]);
  }
  return names.filter((name) => typeof name === 'string' && name.trim());
}

// A [fh2:id] or [FND:id] tag matches a row's id (with or without the fh2- prefix) or an alias.
export function jobTagLanded(job, landedTags) {
  if (!job) return false;
  const tags = landedTags instanceof Set ? landedTags : new Set(landedTags || []);
  const names = jobNames(job);
  for (const tag of tags) {
    const wanted = normalizeTag(tag);
    for (const name of names) {
      if (name === tag || normalizeTag(name) === wanted) return true;
    }
  }
  return false;
}

function parsePath(path) {
  const clean = String(path || '').replace(/\\/g, '/');
  if (!clean || !PATH_RE.test(clean)) return null;
  const segments = clean.split('/');
  if (segments.some((seg) => seg === '.' || seg === '..')) return null;
  if (clean.endsWith('/')) return null;
  return clean;
}

// Parse a valid delete entry into { raw, path, symbol? }. Returns null for invalid entries.
export function parseDelete(spec) {
  if (typeof spec !== 'string') return null;
  const raw = spec.trim();
  if (!raw) return null;
  const colon = raw.indexOf(':');
  if (colon < 0) {
    const path = parsePath(raw);
    return path ? { raw, path } : null;
  }
  const path = parsePath(raw.slice(0, colon));
  const symbol = raw.slice(colon + 1);
  if (!path || !symbol || symbol.trim() !== symbol) return null;
  if (!IDENT_RE.test(symbol) && !DECL_RE.test(symbol)) return null;
  return { raw, path, symbol };
}

// Returns null for a valid delete, otherwise { rule, detail } naming why the lint rejects it.
export function deleteSyntaxProblem(spec) {
  if (typeof spec !== 'string' || !spec.trim()) {
    return { rule: 'delete-invalid', detail: `delete must be a path or path:symbol string: ${JSON.stringify(spec)}` };
  }
  if (spec !== spec.trim() || /[\r\n\t]/.test(spec)) {
    return { rule: 'delete-invalid', detail: `delete has stray whitespace or a newline: ${JSON.stringify(spec)}` };
  }
  if (
    /:\s*L?\d+(?:\s*[-–—]\s*L?\d+)?$/.test(spec)
    || /#L\d+/.test(spec)
    || /^(?:L|line\s*:?\s*)\d+/i.test(spec)
    || /\blines?\s+\d+/i.test(spec)
  ) {
    return { rule: 'delete-line-range', detail: `delete names a line or line range instead of a path or path:symbol: ${spec}` };
  }
  if (parseDelete(spec)) return null;
  const colon = spec.indexOf(':');
  const pathPart = colon < 0 ? spec : spec.slice(0, colon);
  const symbolPart = colon < 0 ? '' : spec.slice(colon + 1);
  if (LINE_RANGE_SYMBOL_RE.test(symbolPart) || LINE_WORD_RE.test(symbolPart)) {
    return { rule: 'delete-line-range', detail: `delete names a line or line range instead of a path or path:symbol: ${spec}` };
  }
  const prose = /\s/.test(pathPart) || (!colon && /\s/.test(spec))
    || (colon >= 0 && /\s/.test(symbolPart) && !DECL_RE.test(symbolPart) && !IDENT_RE.test(symbolPart));
  if (prose) {
    return { rule: 'delete-prose', detail: `delete is prose, not a path or path:symbol: ${spec}` };
  }
  return { rule: 'delete-invalid', detail: `delete is not a repo path or path:symbol: ${spec}` };
}

// The one sentence the gate's deletes stage appends to any red result, so a failed
// landing always names the three ways out instead of leaving the author to guess.
export const DELETES_CLEAR_GUIDANCE = 'to clear this: finish the deletes, correct the job row, '
  + 'or withdraw the claim with a commit whose subject starts with "Revert" and carries the same tag';

function git(root, args, { deadline } = {}) {
  const timeout = deadline ? Math.max(1000, deadline - Date.now()) : undefined;
  const result = spawnSync('git', args, {
    cwd: root, encoding: 'utf8', maxBuffer: 64 << 20, windowsHide: true, timeout,
  });
  if (result.error) throw result.error;
  return result;
}

function gitOk(root, args, options) {
  const result = git(root, args, options);
  if (result.status !== 0) {
    throw new Error(`git ${args.join(' ')} failed: ${(result.stderr || result.stdout || '').trim()}`);
  }
  return result.stdout;
}

// One cat-file --batch-check process resolves many path existence checks at once.
function batchPathExists(root, ref, paths, { deadline } = {}) {
  const unique = [...new Set(paths)];
  const result = new Map();
  if (!unique.length) return result;
  const input = unique.map((path) => `${ref}:${path}\n`).join('');
  const checked = spawnSync('git', ['cat-file', '--batch-check'], {
    cwd: root, encoding: 'utf8', input, maxBuffer: 64 << 20, windowsHide: true,
    timeout: deadline ? Math.max(1000, deadline - Date.now()) : undefined,
  });
  if (checked.error) throw checked.error;
  const fatal = `${checked.stderr || ''}`.trim();
  if (checked.status !== 0 || /fatal:/i.test(fatal)) {
    throw new Error(`git cat-file --batch-check failed: ${fatal}`);
  }
  const lines = checked.stdout.split(/\r?\n/);
  unique.forEach((path, index) => {
    const line = lines[index] || '';
    result.set(path, !!line && !/\smissing$/.test(line));
  });
  return result;
}

// Search a bounded group of literal symbols in one Git process. A hit only
// counts in its declared file, even when two names occur on the same line.
function prefetchSymbols(entries, { root, ref, deadline, pathCache, symbolCache }) {
  const present = entries.filter(e => pathCache.get(e.path) && !symbolCache.has(e.raw));
  for (let start = 0; start < present.length; start += 64) {
    const batch = present.slice(start, start + 64);
    const symbols = [...new Set(batch.map(e => e.symbol))];
    const paths = [...new Set(batch.map(e => e.path))];
    const result = git(root, ['grep', '--no-color', '--no-line-number', '-z', '-a', '-F',
      ...symbols.flatMap(s => ['-e', s]), ref, '--', ...paths], { deadline });
    if (result.status !== 0 && result.status !== 1) throw Error('git grep failed: ' + result.stderr);
    const lines = new Map(paths.map(path => [ref + ':' + path, []]));
    for (const line of result.stdout.split('\n')) {
      if (!line) continue;
      const end = line.indexOf('\0');
      const hits = lines.get(line.slice(0, end));
      if (!hits) continue;
      hits.push(line.slice(end + 1));
    }
    for (const e of batch) {
      symbolCache.set(e.raw, lines.get(ref + ':' + e.path).some(line => line.includes(e.symbol)));
    }
  }
}

// Returns true when the path/symbol survives at ref; false when it is absent.
export function deleteSurvives(spec, { root = process.cwd(), ref = 'HEAD', deadline, pathCache, symbolCache } = {}) {
  const problem = deleteSyntaxProblem(spec);
  if (problem) return { survives: true, state: 'invalid', detail: problem.detail };
  const parsed = parseDelete(spec);
  let exists = pathCache?.get(parsed.path);
  if (exists === undefined) {
    const pathResult = git(root, ['cat-file', '-e', `${ref}:${parsed.path}`], { deadline });
    if (pathResult.status !== 0) {
      const err = `${pathResult.stderr || ''}`.trim();
      if (/not a valid object name|bad revision|unknown revision|ambiguous argument/i.test(err)) {
        throw new Error(`Cannot resolve ${ref}: ${err}`);
      }
      exists = false;
    } else exists = true;
    pathCache?.set(parsed.path, exists);
  }
  if (!exists) return { survives: false, state: 'absent' };
  if (!parsed.symbol) return { survives: true, state: 'present' };
  if (symbolCache?.has(parsed.raw)) {
    const survives = symbolCache.get(parsed.raw);
    return { survives, state: survives ? 'present' : 'absent' };
  }
  const grep = git(root, ['grep', '-q', '-F', '-e', parsed.symbol, ref, '--', parsed.path], { deadline });
  if (grep.status === 0) return { survives: true, state: 'present' };
  if (grep.status === 1) return { survives: false, state: 'absent' };
  const err = `${grep.stderr || ''}`.trim();
  if (/Not a valid object name|bad revision|unknown revision/i.test(err)) {
    throw new Error(`Cannot resolve ${ref}: ${err}`);
  }
  throw new Error(`git grep failed for ${spec}: ${err}`);
}

export function evaluateJobDeletes(job, options = {}) {
  const deletes = job?.deletes;
  if (deletes == null) return { ok: true, entries: [], surviving: [] };
  if (!Array.isArray(deletes)) {
    const detail = 'deletes is not an array of path or path:symbol strings';
    return { ok: false, entries: [{ spec: String(deletes), state: 'invalid', survives: true, detail }], surviving: [String(deletes)] };
  }
  const pathCache = options.pathCache instanceof Map ? options.pathCache : new Map();
  const missing = [];
  for (const spec of deletes) {
    const parsed = deleteSyntaxProblem(spec) ? null : parseDelete(spec);
    if (parsed && !pathCache.has(parsed.path)) missing.push(parsed.path);
  }
  if (missing.length) {
    const found = batchPathExists(options.root || process.cwd(), options.ref || 'HEAD', missing, options);
    for (const [path, exists] of found) pathCache.set(path, exists);
  }
  const entries = [];
  const surviving = [];
  for (const spec of deletes) {
    const result = deleteSurvives(spec, { ...options, pathCache });
    const entry = { spec, ...result };
    entries.push(entry);
    if (result.survives) surviving.push(typeof spec === 'string' ? spec.trim() : String(spec));
  }
  return { ok: surviving.length === 0, entries, surviving };
}

// Find every valid delete entry across jobs whose path or symbol is already absent at ref.
// Batches the path lookups and symbol greps so linting the open list stays one bounded read.
export function findAbsentDeletes(jobs, { root = process.cwd(), ref = 'HEAD', deadline } = {}) {
  const pathCache = new Map();
  const symbolCache = new Map();
  const entries = [];
  for (const job of jobs || []) {
    if (!Array.isArray(job?.deletes)) continue;
    for (const spec of job.deletes) {
      if (deleteSyntaxProblem(spec)) continue;
      const parsed = parseDelete(spec);
      if (parsed) entries.push({ job, spec, ...parsed });
    }
  }
  const paths = [...new Set(entries.map((entry) => entry.path))];
  const checks = batchPathExists(root, ref, paths, { deadline });
  for (const [path, exists] of checks) pathCache.set(path, exists);
  prefetchSymbols(entries.filter((entry) => entry.symbol), { root, ref, deadline, pathCache, symbolCache });
  const absent = [];
  for (const entry of entries) {
    const result = deleteSurvives(entry.spec, { root, ref, deadline, pathCache, symbolCache });
    if (!result.survives) absent.push({ job: entry.job, spec: entry.spec, state: result.state });
  }
  return absent;
}

function readRatchets(root, ref, deadline) {
  const shown = git(root, ['show', `${ref}:scripts/engine/ratchets.json`], { deadline });
  if (shown.status !== 0) return null;
  try {
    return JSON.parse(shown.stdout);
  } catch {
    return null;
  }
}

function findRatchetRow(table, id) {
  if (!table || typeof table !== 'object') return undefined;
  if (Array.isArray(table.rows)) return table.rows.find((row) => row && (row.id === id || row.row === id));
  if (table.rows && typeof table.rows === 'object' && Object.hasOwn(table.rows, id)) return table.rows[id];
  if (Object.hasOwn(table, id) && !Array.isArray(table[id])) return table[id];
  if (Array.isArray(table[id])) return table[id];
  if (Object.hasOwn(table, id)) return table[id];
  return undefined;
}

// Ratchets are check-arch row ids. An absent row fails; a row that check-arch exposes with a
// recognizable shape is evaluated, and any other named row holds while it is defined.
export function evaluateJobRatchets(job, { root = process.cwd(), ref = 'HEAD', deadline } = {}) {
  const ratchets = job?.ratchets;
  if (ratchets == null) return { ok: true, rows: [], failed: [] };
  if (!Array.isArray(ratchets)) {
    return { ok: false, rows: [], failed: ['ratchets is not an array of check-arch row ids'] };
  }
  if (!ratchets.length) return { ok: true, rows: [], failed: [] };
  const table = readRatchets(root, ref, deadline);
  const failed = [];
  for (const rawId of ratchets) {
    if (typeof rawId !== 'string' || !rawId.trim()) {
      failed.push(`ratchet id is not a string: ${JSON.stringify(rawId)}`);
      continue;
    }
    const id = rawId.trim();
    if (!table) {
      failed.push(`${id} (check-arch ratchets.json is missing)`);
      continue;
    }
    const row = findRatchetRow(table, id);
    if (row === undefined) {
      failed.push(`${id} (no such check-arch row)`);
      continue;
    }
    if (row === false || row === null) {
      failed.push(id);
      continue;
    }
    if (typeof row === 'object') {
      if (row.holds === false || row.ok === false) {
        failed.push(id);
        continue;
      }
      const kind = row.kind || row.type;
      if (kind === 'absent') {
        // A GATE-5 absent row names its entries as a list; older rows carry one spec/path.
        const specs = [];
        for (const value of [row.spec, row.delete, row.path]) {
          if (typeof value === 'string' && value) specs.push(value);
        }
        if (Array.isArray(row.entries)) {
          for (const entry of row.entries) {
            if (typeof entry === 'string' && entry) specs.push(entry);
          }
        }
        const surviving = specs.filter((spec) => deleteSurvives(spec, { root, ref, deadline }).survives);
        if (surviving.length) failed.push(`${id} (${surviving.join(', ')} survives)`);
        continue;
      }
      if (kind === 'count') {
        const current = Number(row.current ?? row.value);
        const limit = Number(row.limit ?? row.max);
        if (Number.isFinite(current) && Number.isFinite(limit) && current > limit) failed.push(`${id} (${current} > ${limit})`);
        continue;
      }
      if (row.kind && row.kind !== 'absent' && row.kind !== 'count' && row.hold === undefined && row.holds === undefined) {
        // Other row kinds still hold when present in the table.
      }
    }
  }
  return { ok: failed.length === 0, rows: ratchets.slice(), failed };
}

export function createLandingChecker({ root = process.cwd(), ref = 'HEAD', landedTags = new Set(), deadline, jobs } = {}) {
  const tags = landedTags instanceof Set ? landedTags : new Set(landedTags || []);
  const statusCache = new Map();
  const pathCache = new Map();
  const options = { root, ref, deadline, pathCache, symbolCache: new Map() };

  function prefetch(jobList) {
    const paths = [];
    const symbols = [];
    const pending = new Set();
    for (const job of jobList || []) {
      if (!jobTagLanded(job, tags) || !Array.isArray(job.deletes)) continue;
      for (const spec of job.deletes) {
        if (deleteSyntaxProblem(spec)) continue;
        const parsed = parseDelete(spec);
        if (parsed?.symbol) symbols.push(parsed);
        if (parsed && !pathCache.has(parsed.path) && !pending.has(parsed.path)) {
          pending.add(parsed.path);
          paths.push(parsed.path);
        }
      }
    }
    const checks = batchPathExists(root, ref, paths, { deadline });
    for (const [path, exists] of checks) pathCache.set(path, exists);
    prefetchSymbols(symbols, options);
  }

  function status(job) {
    const key = job?.id ?? job;
    if (statusCache.has(key)) return statusCache.get(key);
    const claimed = jobTagLanded(job, tags);
    // A reference brief (no domain) may carry the lead's record that nothing is left to build:
    // `built` names where the work already lives in the game, `closed` names the decision that cut it.
    // Foundation rows never take this path: they land by commit tag and their deletions.
    const record = !job?.domain && [job?.built, job?.closed].find(v => typeof v === 'string' && v.trim());
    let result;
    if (!claimed && record) {
      const state = job.built ? 'built' : 'closed';
      result = {
        state, claimed: false, landed: true,
        survivingDeletes: [], failedRatchets: [], surviving: [],
        text: `${state}: ${record.trim()}`,
      };
    } else if (!claimed) {
      result = {
        state: 'open', claimed: false, landed: false,
        survivingDeletes: [], failedRatchets: [], surviving: [],
        text: 'open',
      };
    } else {
      const deletes = evaluateJobDeletes(job, options);
      const ratchets = evaluateJobRatchets(job, options);
      const surviving = [...deletes.surviving, ...ratchets.failed];
      const landed = deletes.ok && ratchets.ok;
      result = {
        state: landed ? 'landed' : 'claimed-not-landed',
        claimed: true, landed,
        survivingDeletes: deletes.surviving,
        failedRatchets: ratchets.failed,
        surviving,
        entries: deletes.entries,
        text: landed ? 'landed' : `claimed, not landed: ${surviving.join(', ')}`,
      };
    }
    statusCache.set(key, result);
    return result;
  }

  if (Array.isArray(jobs)) prefetch(jobs);

  return {
    root, ref, landedTags: tags,
    prefetch,
    status,
    isLanded: (job) => status(job).landed,
    tagLanded: (job) => jobTagLanded(job, tags),
  };
}

// The foundation rows (jobs with a domain) as the checkout at root holds them on disk. Lives here, not in
// plans/, so scripts that the landing gate exports (behaviour-lock) load without the plans folder.
export function readFoundationJobsAt(root) {
  const plan = JSON.parse(readFileSync(join(root, JOBS_PATH), 'utf8'));
  const later = new Set((plan.assignments || []).filter(g => g.scope === 'later').flatMap(g => g.parts));
  // Preserve the complete graph for landing and dependency checks. The picker decides what to offer.
  return plan.briefs.filter(j => j.domain).map(j => later.has(j.id) ? { ...j, scope: 'later' } : j);
}

// A landing checker judged at ref of the checkout at root: landed tags come from that ref's own history.
export function foundationLandingChecker(jobs, { root = process.cwd(), ref = 'HEAD', deadline } = {}) {
  const subjects = gitOk(root, ['log', '--since=2026-11-25', '--format=%s', ref], { deadline });
  const landedTags = landedTagsFromSubjects(subjects.split(/\r?\n/), jobs);
  return createLandingChecker({ root, ref, landedTags, jobs, deadline });
}

export function readJobsFromTree({ root, commit, deadline }) {
  const shown = git(root, ['show', `${commit}:${JOBS_PATH}`], { deadline });
  if (shown.status !== 0) return null;
  const plan = JSON.parse(shown.stdout);
  return Array.isArray(plan) ? plan : (plan.briefs || []);
}

function escapeRegex(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function taggedNames(tag, jobs) {
  const names = new Set();
  const add = (value) => {
    if (typeof value !== 'string' || !value.trim()) return;
    const trimmed = value.trim();
    names.add(trimmed);
    if (trimmed.startsWith('fh2-')) names.add(trimmed.slice(4));
    if (!trimmed.startsWith('fh2-')) names.add(`fh2-${trimmed}`);
    if (!/^FND-/i.test(trimmed)) names.add(`FND-${trimmed}`);
  };
  add(tag);
  for (const job of jobs) {
    if (!jobTagLanded(job, new Set([tag]))) continue;
    for (const name of jobNames(job)) add(name);
  }
  return [...names];
}

export function findTestTodos({ root, commit, deadline } = {}) {
  const grep = git(root, ['grep', '-l', '-I', '-E', '\\btodo\\b', commit, '--', 'test'], { deadline });
  if (grep.status === 1) return [];
  if (grep.status !== 0) {
    const err = `${grep.stderr || ''}`.trim();
    if (/pathspec 'test' did not match/i.test(err)) return [];
    throw new Error(`git grep todo failed: ${err}`);
  }
  const files = [...new Set(grep.stdout.split(/\r?\n/).map((line) => {
    const prefix = `${commit}:`;
    return line.startsWith(prefix) ? line.slice(prefix.length) : line;
  }).filter(Boolean))];
  const found = [];
  for (const file of files) {
    const shown = git(root, ['show', `${commit}:${file}`], { deadline });
    if (shown.status !== 0) continue;
    const source = shown.stdout;
    const strings = new Set();
    for (const m of source.matchAll(/\{[^{}]*\btodo\s*:\s*(['"`])((?:\\.|(?!\1)[\s\S])*?)\1[^{}]*\}/g)) strings.add(m[2]);
    for (const m of source.matchAll(/\.\s*todo\s*\(\s*(['"`])((?:\\.|(?!\1)[\s\S])*?)\1/g)) strings.add(m[2]);
    for (const m of source.matchAll(/\btodo\s*:\s*(['"`])((?:\\.|(?!\1)[\s\S])*?)\1/g)) strings.add(m[2]);
    for (const text of strings) found.push({ file, text });
  }
  return found;
}

function collectManifestTodos(value, trail, out) {
  if (!value || typeof value !== 'object') return;
  if (Array.isArray(value)) {
    value.forEach((item, index) => collectManifestTodos(item, `${trail}[${index}]`, out));
    return;
  }
  for (const [key, item] of Object.entries(value)) {
    const here = trail ? `${trail}.${key}` : key;
    if (key === 'todo' && typeof item === 'string') out.push({ where: here, text: item });
    else collectManifestTodos(item, here, out);
  }
}

export function findManifestTodos({ root, commit, deadline, manifests = DEFAULT_MANIFESTS } = {}) {
  const found = [];
  for (const path of manifests) {
    const shown = git(root, ['show', `${commit}:${path}`], { deadline });
    if (shown.status !== 0) continue;
    let doc;
    try { doc = JSON.parse(shown.stdout); } catch { continue; }
    const list = [];
    collectManifestTodos(doc, '', list);
    for (const row of list) found.push({ manifest: path, ...row });
  }
  return found;
}

function todoNamesTaggedJob(text, namesByTag) {
  for (const [tag, names] of namesByTag) {
    for (const name of names) {
      const pattern = new RegExp(`(?<![A-Za-z0-9_])${escapeRegex(name)}(?![A-Za-z0-9_])`, 'i');
      if (pattern.test(text)) return { tag, name };
    }
  }
  return null;
}

// Verify every job tagged in base..candidate, and fail on any test or manifest todo naming one.
export function verifyCandidateDeletes({ root = process.cwd(), commit, base = null, deadline, manifests = DEFAULT_MANIFESTS } = {}) {
  if (!commit) throw new Error('verifyCandidateDeletes requires a commit');
  const options = { root, deadline };
  let range = commit;
  if (base) range = `${base}..${commit}`;
  else {
    const parent = gitOk(root, ['show', '-s', '--format=%P', commit], options).trim().split(/\s+/)[0];
    if (parent) range = `${parent}..${commit}`;
  }
  const log = gitOk(root, ['log', '--format=%s', range], options);
  const subjects = log.split(/\r?\n/).filter(Boolean);
  const jobs = readJobsFromTree({ root, commit, deadline });
  const landedTags = landedTagsFromSubjects(subjects, jobs || []);
  if (!landedTags.size) {
    return { ok: true, commit, base, range, tags: [], verified: [], unmatchedTags: [], todos: [], failures: [] };
  }
  if (!jobs) {
    return {
      ok: false, commit, base, range, tags: [...landedTags], verified: [], unmatchedTags: [...landedTags], todos: [],
      failures: [`commit ${commit} tags jobs but has no ${JOBS_PATH}`],
    };
  }
  const checker = createLandingChecker({ root, ref: commit, landedTags, deadline, jobs });
  const verified = [];
  const verifiedIds = new Set();
  const unmatchedTags = [];
  const failures = [];
  // Legacy [fh2:...] / [fh2:x-...] tags without a row stay notes; a landed [FND:<id>] tag must name one.
  const decidedFnd = new Map();
  for (const sighting of subjectTagSightings(subjects, jobs)) {
    if (!decidedFnd.has(sighting.tag)) decidedFnd.set(sighting.tag, sighting);
  }
  const fndTags = new Set([...decidedFnd]
    .filter(([, sighting]) => !sighting.revert && /^FND:/.test(sighting.raw))
    .map(([tag]) => tag));
  for (const tag of landedTags) {
    const matching = jobs.filter((job) => jobTagLanded(job, new Set([tag])));
    if (!matching.length) {
      unmatchedTags.push(tag);
      if (fndTags.has(tag)) failures.push(`landed [FND:${tag}] tag names no row in ${JOBS_PATH}`);
      continue;
    }
    for (const job of matching) {
      if (verifiedIds.has(job.id)) continue;
      verifiedIds.add(job.id);
      const state = checker.status(job);
      verified.push({
        id: job.id,
        tags: [...landedTags].filter((t) => jobTagLanded(job, new Set([t]))),
        deletes: (state.entries || []).map((entry) => ({ spec: entry.spec, state: entry.state })),
        ratchets: Array.isArray(job.ratchets) ? job.ratchets : [],
        landed: state.landed,
        surviving: state.surviving,
      });
    }
  }
  const namesByTag = new Map();
  for (const tag of landedTags) namesByTag.set(tag, taggedNames(tag, jobs));
  const todos = [];
  for (const todo of findTestTodos({ root, commit, deadline })) {
    const hit = todoNamesTaggedJob(todo.text, namesByTag);
    if (hit) todos.push({ kind: 'test', ...todo, ...hit });
  }
  for (const todo of findManifestTodos({ root, commit, deadline, manifests })) {
    const hit = todoNamesTaggedJob(todo.text, namesByTag);
    if (hit) todos.push({ kind: 'manifest', ...todo, ...hit });
  }
  for (const job of verified) {
    if (!job.landed) failures.push(`job ${job.id} claimed landed but its deletions survive: ${job.surviving.join(', ')}`);
  }
  for (const todo of todos) {
    failures.push(`${todo.kind} todo in ${todo.file || todo.manifest}${todo.where ? ` (${todo.where})` : ''} names tagged job ${todo.tag}: ${JSON.stringify(todo.text)}`);
  }
  return {
    ok: failures.length === 0, commit, base, range,
    tags: [...landedTags], verified, unmatchedTags, todos, failures,
  };
}
