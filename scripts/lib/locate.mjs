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
