// Narrow by literal first, then resolve actual imports. The game never boots.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import { init, parse } from 'es-module-lexer';
import { closingBracket, isEventName, pageToWorker, scanEvents, systemLocations } from '../build-code-index.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
function matches(terms, paths, word = false) {
  try {
    return execFileSync('git', ['grep', '--threads=2', '--untracked', word ? '-IlzFw' : '-IlzF', ...terms.flatMap(t => ['-e', t]), '--', ...paths],
      { cwd: root, encoding: 'utf8', windowsHide: true }).split('\0').filter(Boolean);
  } catch (error) {
    if (error.status === 1) return [];
    throw error;
  }
}

// Lines where a class or object declares `name`: `name(a) {`, `async *name(`,
// `name: function`, `name = (a) =>`, at a line start or after `{` `,` `;`.
// A call such as `name(function () {` is not one.
export function memberLines(source, name) {
  const found = new Set();
  const add = index => {
    const start = source.lastIndexOf('\n', index - 1) + 1;
    // Comment text is not a declaration. `*name(` without a space is a generator.
    if (/^[ \t]*(?:\/\/|\/\*|\*[ \t/])/.test(source.slice(start, start + 200))) return;
    found.add(source.slice(0, index).split('\n').length);
  };
  const followedBy = (match, next) => {
    const close = closingBracket(source, match.index + match[0].length - 1);
    next.lastIndex = close + 1;
    return close >= 0 && next.test(source);
  };
  const lead = '(?:^|[{},;])[ \\t]*';
  const method = new RegExp(`${lead}(?:(?:static|async|get|set)[ \\t]+)*\\*?${name}[ \\t]*\\(`, 'gm');
  for (const match of source.matchAll(method)) if (followedBy(match, /[ \t]*\{/y)) add(match.index);
  const value = new RegExp(`${lead}(?:static[ \\t]+|(?:[\\w$]+\\.)+)?${name}[ \\t]*(?::|=(?!=))\\s*`
    + '(?:async\\s+)?(function\\b|[\\w$]+\\s*=>|\\()', 'gm');
  for (const match of source.matchAll(value)) if (match[1] !== '(' || followedBy(match, /\s*=>/y)) add(match.index);
  return found;
}

// A binding name can cross several barrels. Keep its usage sites separate from
// imports of unrelated exports in the same (sometimes very large) module.
async function symbolSites(name) {
  const defined = [], forwarded = [], references = [], tests = [];
  const word = new RegExp('\\b' + name + '\\b');
  const local = new RegExp('^\\s*(?:export\\s+)?(?:async\\s+)?(?:function\\b\\s*\\*?\\s*|(?:const|let|var|class)\\s+)' + name + '\\b');
  await init;
  for (const file of matches([name], ['src/*.js', 'test/*.test.mjs', 'test/*.spec.mjs'], true)) {
    const source = readFileSync(join(root, file), 'utf8');
    if (isTest(file)) { tests.push(file); continue; }
    const sites = new Set();
    try {
      for (const entry of parse(source)[1]) if (entry.name === name) {
        const line = source.slice(0, entry.start).split('\n').length;
        (entry.type === 'reexport' ? forwarded : defined).push(file + ':' + line);
        sites.add(line);
      }
    } catch { /* still locate literals in a file being edited */ }
    const members = memberLines(source, name);
    const lines = source.split('\n');
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i], member = members.has(i + 1);
      // A member line may open with `*` (a generator), which otherwise reads as a comment.
      if (sites.has(i + 1) || !word.test(line) || (!member && /^\s*(?:\/\/|\/\*|\*)/.test(line))) continue;
      (member || local.test(line) ? defined : references).push(file + ':' + (i + 1));
    }
  }
  if (defined.length || forwarded.length) return { symbol: name, defined, forwarded, references, tests };
}

export async function locate(query) {
  const name = posix.normalize(query.trim().replaceAll('\\', '/'));
  if (isEventName(name)) {
    const result = {
      event: name, pageToWorker: pageToWorker(name), forwardingSource: 'src/core/mainToSimEventSurface.js',
      emits: [], listens: [], otherReferences: [], tests: [],
    };
    const exact = new RegExp('(?<![\\w.:-])' + name.replaceAll('.', '\\.') + '(?![\\w:-]|\\.[\\w-])');
    for (const file of matches([name], ['src/*.js', 'test/*.test.mjs', 'test/*.spec.mjs'], /^\w.*\w$/.test(name))) {
      const source = readFileSync(join(root, file), 'utf8');
      if (!exact.test(source)) continue;
      if (isTest(file)) { result.tests.push(file); continue; }
      let hits;
      try { hits = scanEvents(source, name); } catch (error) {
        if (!(error instanceof SyntaxError)) throw error;
        (result.unparsed ??= []).push(file);
        hits = { emits: [], subs: [] };
      }
      const sites = new Set();
      for (const site of hits.emits) {
        const at = file + ':' + site.line;
        result.emits.push(at);
        if (site.kind === 'laneBusEmit') (result.directToWorker ??= []).push(at);
        sites.add(site.line);
      }
      for (const site of hits.subs) {
        result.listens.push(file + ':' + site.line);
        sites.add(site.line);
      }
      source.split('\n').forEach((line, i) => {
        if (!sites.has(i + 1) && exact.test(line)) result.otherReferences.push(file + ':' + (i + 1));
      });
    }
    return result;
  }

  const file = sourceFor(name);
  if (!sourceOrFixture(file) || !existsSync(join(root, file))) {
    if (/^[A-Za-z_]\w*$/.test(name)) {
      const sites = await symbolSites(name);
      if (sites) return sites;
    }
    return { query, suggestions: systemLocations.filter(d => d.file.toLowerCase().includes(name.toLowerCase()))
      .slice(0, 12).map(d => d.id) };
  }
  // `modes` is when update runs. `boot` is which door builds the system at all, and
  // `eventModes` limits its init-time listeners on the bus's hot events. The page calls
  // presentation updates every frame and ignores their declared modes, so those say 'any'.
  const systems = systemLocations.filter(d => d.file === file).map(({ id, binding, lane, order, update, door, events }) => ({
    id, entry: binding.exportName, lane, step: order || undefined, clock: update?.clock,
    modes: update && lane === 'presentation' ? 'any' : update?.modes,
    boot: door ? [door] : ['flight', 'swarm'], eventModes: events ? [...events] : 'any',
  }));
  const { callers, tests, unparsed, viaFixture } = (await incoming([file], true)).get(file);
  return { file, systems, callers, tests, ...(viaFixture && { viaFixture }), ...(unparsed.length ? { unparsed } : {}) };
}

const sourceFor = name => systemLocations.find(d => [d.id, d.registryName, ...d.aliases].includes(name))?.file || name;
const sourceOrFixture = path => /^src\/.+\.js$|^(?:test\/helpers|tools\/art)\/.+\.m?js$/.test(path);
const isTest = path => /^test\/.+\.(?:test|spec)\.mjs$/.test(path);

// A short answer should lead with the requested owner, its tests and the
// installed systems, before an alphabetical list of incidental mentions.
export function summarizeLocation(result) {
  const slug = s => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  const name = result.event || result.symbol || posix.parse(result.file || '').name;
  const exact = slug(name), prefix = slug(name.split(':')[0]);
  const systems = new Set(systemLocations.map(s => s.file));
  const primary = new Set(systemLocations.filter(s => s.file.startsWith('src/' + s.id + '/')).map(s => s.file));
  const rank = site => {
    const file = site.split(':')[0], stem = slug(posix.parse(file).name);
    if (stem.includes(exact)) return 0;
    if (stem.startsWith(prefix)) return 1;
    return primary.has(file) ? 2 : systems.has(file) ? 3 : 4;
  };
  const limits = { callers: 8, tests: 4, defined: 8, forwarded: 4, references: 6,
    emits: 8, listens: 8, directToWorker: 4, otherReferences: 3, unparsed: 3 };
  for (const [key, limit] of Object.entries(limits)) {
    const rows = result[key];
    if (!(rows?.length > limit)) continue;
    result[key + 'Total'] = rows.length;
    result[key] = rows.map(site => ({ site, rank: rank(site) })).sort((a, b) => a.rank - b.rank)
      .slice(0, limit).map(row => row.site);
    result.more = 'Use --all for remaining matches';
  }
  return result;
}

// Prefer direct imports. For an owner covered only through a shared fixture,
// look up that fixture's tests in one additional batch. Never walk the game graph.
async function incoming(files, includeCallers = false, followFixtures = true) {
  const results = new Map(files.map(file => [file, { callers: [], tests: [], unparsed: [] }]));
  if (!results.size) return results;
  const paths = ['test/*.test.mjs', 'test/*.spec.mjs'];
  if (includeCallers) paths.push('src/*.js');
  if (followFixtures) paths.push('test/helpers/*.js', 'test/helpers/*.mjs');
  await init;
  const names = new Set(files.map(file => posix.basename(file)));
  for (const path of matches([...names], paths)) {
    const source = readFileSync(join(root, path), 'utf8');
    let imports;
    try { [imports] = parse(source); } catch {
      for (const [file, result] of results) if (source.includes(posix.basename(file))) result.unparsed.push(path);
      continue;
    }
    const seen = new Set([path]);
    for (const { specifier, start } of imports) {
      if (!specifier || !/^[./]/.test(specifier)) continue;
      const ref = specifier.split(/[?#]/, 1)[0];
      const file = ref.startsWith('/') ? ref.slice(1) : posix.join(posix.dirname(path), ref);
      const result = results.get(file);
      if (!result || seen.has(file)) continue;
      seen.add(file);
      if (isTest(path)) result.tests.push(path);
      else {
        if (path.startsWith('test/helpers/')) (result.fixtures ??= []).push(path);
        if (includeCallers) result.callers.push(path + ':' + source.slice(0, start).split('\n').length);
      }
    }
  }
  const missing = [...results.values()].filter(row => !row.tests.length && row.fixtures);
  if (missing.length) {
    const helpers = await incoming([...new Set(missing.flatMap(row => row.fixtures))], false, false);
    for (const row of missing) {
      row.tests = [...new Set(row.fixtures.flatMap(file => helpers.get(file).tests))];
      row.viaFixture = true;
    }
  }
  return results;
}

/** Same isolated runner as --own. Explicit test paths always win over discovery. */
export async function focusedTestArgs(args) {
  const files = new Set(), tests = new Set();
  const normalize = name => name.toLowerCase().replace(/[^a-z0-9]/g, '');
  for (const arg of args) {
    const file = sourceFor(posix.normalize(arg.replaceAll('\\', '/')));
    if (!/^(?:src|scripts|test|tools\/art)\/[^,]+$/.test(file) || !existsSync(join(root, file))) {
      throw new Error('No source or test for ' + arg + '. Try npm run sf -- where ' + arg);
    }
    files.add(file);
    if (isTest(file)) tests.add(file);
  }
  const infer = tests.size ? [] : [...files].filter(sourceOrFixture);
  for (const [file, { tests: direct }] of await incoming(infer)) {
    const stem = normalize(posix.parse(file).name).replace(/v\d+$/, '');
    const score = p => {
      const name = normalize(posix.basename(p).replace(/\.(test|spec)\.mjs$/, ''));
      return name === stem ? 0 : name.startsWith(stem) ? 1 : name.includes(stem) ? 2 : 3;
    };
    direct.sort((a, b) => score(a) - score(b) || a.length - b.length);
    if (!direct.length) throw new Error('No focused test imports ' + file + '. Supply a test path.');
    const sample = direct.filter(test => score(test) === score(direct[0])).slice(0, 3);
    for (const test of sample) tests.add(test);
    if (direct.length > sample.length) console.log(file + ': sampling ' + sample.length + ' of ' + direct.length + ' tests. See sf where ' + file + ' --all for the rest.');
  }
  if (!tests.size) throw new Error('Usage: npm test -- <system | src/path.js | test/name.test.mjs> [...paths]');
  for (const test of tests) files.add(test);
  return ['--own=' + [...files].join(','), '--', 'node', '--import=./scripts/test-kit/register.mjs', '--test', '--test-concurrency=1', ...tests];
}
