// Narrow by literal first, then resolve actual imports. The game never boots.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import { init, parse } from 'es-module-lexer';
import { scanEvents, systemLocations } from '../build-code-index.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
function matches(term, paths) {
  try {
    return execFileSync('git', ['grep', '--threads=2', '--untracked', '-IlzF', '-e', term, '--', ...paths],
      { cwd: root, encoding: 'utf8', windowsHide: true }).split('\0').filter(Boolean);
  } catch (error) {
    if (error.status === 1) return [];
    throw error;
  }
}

export async function locate(query) {
  const name = posix.normalize(query.trim().replaceAll('\\', '/'));
  if (/^[\w-]+:[\w-]+$/.test(name)) {
    const result = { event: name, emits: [], listens: [], otherReferences: [] };
    for (const file of matches(name, ['src/*.js'])) {
      const source = readFileSync(join(root, file), 'utf8');
      const { emits, subs } = scanEvents(source);
      const sites = new Set([...emits, ...subs].filter(s => s.event === name).map(s => s.line));
      source.split('\n').forEach((line, i) => {
        if (!sites.has(i + 1) && line.includes(name)) result.otherReferences.push(file + ':' + (i + 1));
      });
      for (const site of emits) if (site.event === name) result.emits.push(file + ':' + site.line);
      for (const site of subs) if (site.event === name) result.listens.push(file + ':' + site.line);
    }
    return result;
  }

  const owner = systemLocations.find(d => [d.id, d.registryName, ...d.aliases].includes(name));
  const file = owner?.file || name;
  if (!/^src\/.+\.js$/.test(file) || !existsSync(join(root, file))) {
    return { query, suggestions: systemLocations.filter(d => d.file.toLowerCase().includes(name.toLowerCase()))
      .slice(0, 12).map(d => d.id) };
  }
  const systems = systemLocations.filter(d => d.file === file).map(({ id, binding, lane, order, update }) => ({
    id, entry: binding.exportName, lane, step: order || undefined, clock: update?.clock, modes: update?.modes,
  }));
  const callers = [], tests = [], unparsed = [];
  await init;
  for (const path of matches(posix.basename(file), ['src/*.js', 'test/*.test.mjs'])) {
    if (path === file) continue;
    const source = readFileSync(join(root, path), 'utf8');
    let imports;
    try { [imports] = parse(source); } catch { unparsed.push(path); continue; }
    const edge = imports.find(({ specifier: n }) => {
      if (!n || !/^[./]/.test(n)) return false;
      const ref = n.split(/[?#]/, 1)[0];
      return (ref.startsWith('/') ? ref.slice(1) : posix.join(posix.dirname(path), ref)) === file;
    });
    if (!edge) continue;
    if (path.startsWith('test/')) tests.push(path);
    else callers.push(path + ':' + source.slice(0, edge.start).split('\n').length);
  }
  return { file, systems, callers, tests, ...(unparsed.length ? { unparsed } : {}) };
}

/** Same isolated runner as --own. Explicit test paths always win over discovery. */
export async function focusedTestArgs(args) {
  const files = new Set(), tests = new Set(), inferred = new Set();
  const normalize = name => name.toLowerCase().replace(/[^a-z0-9]/g, '');
  const inputs = args.map(arg => posix.normalize(arg.replaceAll('\\', '/')));
  const explicit = inputs.some(arg => arg.startsWith('test/') && arg.endsWith('.test.mjs'));
  for (const arg of inputs) {
    if (/^(src|scripts|test)\/[^,]+$/.test(arg) && existsSync(join(root, arg))) {
      files.add(arg);
      if (arg.startsWith('test/') && arg.endsWith('.test.mjs')) tests.add(arg);
      if (explicit || !arg.startsWith('src/') || !arg.endsWith('.js')) continue;
    }
    const result = await locate(arg);
    if (!result.file) throw new Error('No source or test for ' + arg + '. Try npm run sf -- where ' + arg);
    files.add(result.file);
    if (explicit) continue;
    const stem = normalize(posix.basename(result.file, '.js')).replace(/v\d+$/, '');
    // Prefer tests named for the owner over incidental integration imports.
    const score = p => {
      const name = normalize(posix.basename(p, '.test.mjs'));
      return name === stem ? 0 : name.startsWith(stem) ? 1 : name.includes(stem) ? 2 : 3;
    };
    const matches = result.tests.sort((a, b) => score(a) - score(b) || a.length - b.length);
    if (!matches.length) throw new Error('No direct test imports ' + result.file + '. Supply a test path.');
    const sample = matches.filter(test => score(test) === score(matches[0])).slice(0, 3);
    for (const test of sample) inferred.add(test);
    if (matches.length > sample.length) console.log(result.file + ': sampling ' + sample.length + ' of ' + matches.length + ' direct tests. See sf where ' + arg + ' --all for the rest.');
  }
  const selected = explicit ? tests : inferred;
  if (!selected.size) throw new Error('Usage: npm test -- <system | src/path.js | test/name.test.mjs> [...paths]');
  for (const test of selected) files.add(test);
  return ['--own=' + [...files].join(','), '--', 'node', '--test', '--test-concurrency=1', ...selected];
}
