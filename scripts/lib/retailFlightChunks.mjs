// esbuild splits a shared module for each different subset of importers. With
// a title, many lazy screens and several workers that leaves hundreds of tiny
// files. Link the already-minified modules by the first wave that needs them.
// Keep each worker's static dependencies and both title boundaries separate.
import { rollup } from 'rollup';
import { parseAst } from 'rollup/parseAst';
import { createHash } from 'node:crypto';
import { dirname, posix, relative } from 'node:path';
import { readFileSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import staticCachePolicy from './staticCachePolicy.cjs';
import { EAGER_COMPILE } from './eagerCompile.mjs';
import { RUNTIME_WORKERS } from '../../src/core/runtimeWorkerUrls.js';

const { HASHED_CHUNK_HASH_LENGTH, asciiSource, isHashedChunkPath } = staticCachePolicy;

// A dynamic import for each leaf creates hundreds of public entry facades.
// Each generated wave is awaited for side effects only. Keep its import order
// and its async boundary, with a single ESM entry sharing the main/worker graph.
export const wavePlugin = {
  name: 'flight-waves',
  setup(build) {
    const groups = new Map();
    build.onLoad({ filter: /[\\/]ui[\\/]gameGraphWaves\.js$/ }, async ({ path }) => {
      const source = await readFile(path, 'utf8');
      const contents = source.replace(/^(  Object\.freeze\(\{ id: .*?, load: ).*?( \}\),)$/gm, (line, prefix, end) => {
        const steps = Array.from(line.matchAll(/import\(("[^"]+")\)/g), m => 'import ' + m[1] + ';');
        if (!steps.length) throw new Error('Empty launch wave ' + prefix);
        const name = 'sf-wave-' + groups.size;
        groups.set(name, { contents: steps.join('\n'), resolveDir: dirname(path) });
        return prefix + '() => import("' + name + '")' + end;
      });
      if (!groups.size) throw new Error('Launch wave format changed');
      return { contents };
    });
    build.onResolve({ filter: /^sf-wave-\d+$/ }, ({ path }) => ({ path, namespace: 'flight-wave' }));
    build.onLoad({ filter: /.*/, namespace: 'flight-wave' }, ({ path }) => groups.get(path));
  },
};

// The manual chunk each linked module joins (rollup links esbuild's output files as its modules).
// Tag the static dependency closure of every generated lazy door entry.
// Reuse the plant partitions so tiny-chunk folding cannot join opposite doors.
export const workerDoorEntries = new Map();
for (const door of ['flight', 'swarm']) {
  workerDoorEntries.set('src/runtime/' + door + 'Systems.js', door);
  workerDoorEntries.set('src/runtime/' + door + 'Plants.js', door);
}

// `inputs` are the true entry files, whose names the page and the worker URLs use: never grouped.
function flightGroups(files, { inputs, codeOf }) {
  const roles = new Map();
  const workerTags = new Set();
  function mark(root, member, lazy = false) {
    const seen = new Set([root]);
    for (const file of seen) {
      let role = roles.get(file);
      if (!role) roles.set(file, role = { early: [], wave: null });
      member(role);
      for (const edge of files[file].imports) {
        if ((edge.kind === 'import-statement' || (lazy && edge.kind === 'dynamic-import')) && files[edge.path]) seen.add(edge.path);
      }
    }
  }
  for (const [file, row] of Object.entries(files)) {
    if (!row.entryPoint) continue;
    if (file.includes('/workers/') || /\/(bootEntry|titleEntry|assetLoader)\.js$/.test(row.entryPoint)) {
      const tag = posix.basename(row.entryPoint, '.js');
      mark(file, role => role.early.push(tag));
    }
  }
  // A chunk evaluates every module in it. What a worker can reach only through a later import() must
  // still never share a group with page-only modules (main.js's wave), or the worker runs the page boot.
  // A separate lazy tag keeps those modules out of the worker's eager chunks too.
  for (const [file, row] of Object.entries(files)) {
    if (!row.entryPoint || !file.includes('/workers/')) continue;
    const tag = posix.basename(row.entryPoint, '.js');
    workerTags.add(tag).add(tag + '~lazy');
    mark(file, role => {
      if (!role.early.includes(tag) && !role.early.includes(tag + '~lazy')) role.early.push(tag + '~lazy');
    }, true);
  }
  // Keep door-specific dependencies apart even when other importers split
  // them out of their entry chunk. Common worker modules stay common.
  for (const [file, row] of Object.entries(files)) {
    const door = workerDoorEntries.get(row.entryPoint);
    if (!door) continue;
    const tag = door + 'Plants';
    workerTags.add(tag);
    mark(file, role => {
      if (!role.early.includes(tag) && role.early.some(name => name.endsWith('~lazy'))) role.early.push(tag);
    });
  }
  for (const [file, row] of Object.entries(files)) {
    const match = /^flight-wave:sf-wave-(\d+)$/.exec(row.entryPoint);
    if (!match) continue;
    const wave = +match[1];
    mark(file, role => { role.wave = Math.min(role.wave ?? wave, wave); });
  }
  const groups = new Map();
  const earlyNames = new Map();
  const plantGroup = role => role?.early.includes('flightPlants') || role?.early.includes('swarmPlants');
  for (const [file, role] of roles) {
    if (files[file].entryPoint && !files[file].entryPoint.startsWith('flight-wave:')) {
      // Rollup can inline a small re-exporting entry into its importer,
      // making the entry's static imports eager too. Pin lazy plant entries
      // and their re-exporters, leaving true page and worker entries alone.
      if (!inputs.has(file) && (plantGroup(role)
        || files[file].imports.some(e => e.kind === 'import-statement' && plantGroup(roles.get(e.path))))) {
        groups.set(file, posix.basename(file, '.js'));
      }
      continue;
    }
    const startup = role.early.some(tag => tag === 'titleEntry' || tag === 'bootEntry');
    const stage = startup || role.wave == null ? 'shared' : 'wave-' + role.wave;
    // This entire set was already static in the first browser entry. Fold
    // the tiny clock, scheduler and boot helpers together, away from workers.
    if (role.early.includes('bootEntry') && !role.early.some(name => name.includes('Worker'))) {
      groups.set(file, 'boot');
    } else {
      const key = role.early.slice().sort().join('/');
      if (!earlyNames.has(key)) earlyNames.set(key, earlyNames.size);
      groups.set(file, key ? stage + '-' + earlyNames.get(key) : stage);
    }
  }
  foldImportLists(files, groups, inputs, codeOf);
  foldTinyGroups(files, groups, roles, workerTags);
  return groups;
}

// ---- Folding files that do not earn a request --------------------------------------------------
// Grouping by exact loader set leaves files of a few hundred bytes, and the launch budget counts files.
// rollup's experimentalMinChunkSize cannot merge them: with treeshake off every module counts as having
// side effects. These two passes do that merge under the rules rollup cannot see: a worker never gains
// page code, the title closure never grows, and nobody fetches a file it did not fetch before. An import
// list adds nothing anyone evaluates; a tiny group adds under 4 KB to a chunk its new loaders already load.

// What loading `group`'s chunk fetches and evaluates: its files, their static imports, and every
// group those reach (a chunk is one file, so reaching one member loads them all).
function chunkLoads(files, groups, members, group) {
  const seen = new Set(members.get(group));
  for (const file of seen) {
    for (const edge of files[file].imports) {
      if (edge.kind !== 'import-statement' || !files[edge.path] || seen.has(edge.path)) continue;
      seen.add(edge.path);
      for (const mate of members.get(groups.get(edge.path)) ?? []) seen.add(mate);
    }
  }
  return seen;
}

function groupMembers(groups) {
  const members = new Map();
  for (const [file, group] of groups) {
    if (!members.has(group)) members.set(group, []);
    members.get(group).push(file);
  }
  return members;
}

// Under this a group costs more as its own request than as early evaluation inside a chunk already loaded.
const TINY_GROUP_BYTES = 4096;

// A tiny group joins a host group that everything loading it already loads (every early entry and
// worker that reaches it, and the page no later than its wave), when the host's other loaders can
// evaluate it early: they run only in realms it already runs in, the host is not part of the title
// unless the group is, and the host's chunk already fetches everything the group imports. The tightest
// such host wins: fewest loaders the group did not have, then the latest page time.
function foldTinyGroups(files, groups, roles, workerTags) {
  const members = groupMembers(groups);
  const profiles = new Map();
  for (const [group, list] of members) {
    const loaders = new Set();
    let wave = Infinity, bytes = 0;
    for (const file of list) {
      // A folded import list has no role: it runs nothing, and its loaders already load this chunk.
      const role = roles.get(file) ?? { early: [], wave: null };
      for (const tag of role.early) loaders.add(tag);
      if (role.wave != null) wave = Math.min(wave, role.wave);
      bytes += files[file].bytes;
    }
    const startup = loaders.has('titleEntry') || loaders.has('bootEntry');
    const realms = new Set([...loaders].map(tag => workerTags.has(tag) ? 'worker' : 'page'));
    if (wave !== Infinity) realms.add('page');
    const deps = new Set();
    for (const file of list) {
      for (const edge of files[file].imports) {
        if (edge.kind === 'import-statement' && files[edge.path] && groups.get(edge.path) !== group) deps.add(edge.path);
      }
    }
    profiles.set(group, { loaders, startup, realms, deps, bytes, pageTime: startup ? -1 : wave });
  }
  const loads = new Map();
  const hostOf = new Map();
  for (const [group, own] of profiles) {
    if (own.bytes >= TINY_GROUP_BYTES) continue;
    const hosts = [];
    for (const [host, it] of profiles) {
      if (host === group || it.pageTime > own.pageTime || (it.startup && !own.startup)) continue;
      if (own.loaders.has('flightPlants') !== it.loaders.has('flightPlants')
        || own.loaders.has('swarmPlants') !== it.loaders.has('swarmPlants')) continue;
      if (![...own.loaders].every(tag => it.loaders.has(tag) || (tag.endsWith('~lazy') && it.loaders.has(tag.slice(0, -5))))) continue;
      if (![...it.realms].every(realm => own.realms.has(realm))) continue;
      if (!loads.has(host)) loads.set(host, chunkLoads(files, groups, members, host));
      if (![...own.deps].every(dep => loads.get(host).has(dep))) continue;
      hosts.push({ host, extra: [...it.loaders].filter(tag => !own.loaders.has(tag)).length, pageTime: it.pageTime });
    }
    hosts.sort((a, b) => a.extra - b.extra || b.pageTime - a.pageTime || (a.host < b.host ? -1 : 1));
    if (hosts.length) hostOf.set(group, hosts[0].host);
  }
  // Every rule above carries through a host that itself folds, so a chain lands on its last host. A host
  // is loaded at least as widely and as early as its guest and no two groups share that profile, so the
  // hops cannot loop; the bound only guards.
  const lastHost = (group) => {
    for (let hops = 0; hostOf.has(group) && hops < hostOf.size; hops++) group = hostOf.get(group);
    return group;
  };
  for (const [file, group] of groups) groups.set(file, lastHost(group));
}

// A file that only lists imports is a request with no code in it: a launch wave stub (wavePlugin), or
// esbuild's file for a lazy entry whose code went into a shared chunk (only imports, re-exports and the
// injected process define's init). It joins a group it imports whose chunk already loads everything it
// lists, so each loader fetches and evaluates exactly what it did before, one file fewer.
function foldImportLists(files, groups, inputs, codeOf) {
  const members = groupMembers(groups);
  const defines = new Set(Object.keys(files).filter(file => Object.keys(files[file].inputs).some(input => input.startsWith('<define:'))));
  const importOnly = (file) => {
    // A source that put bytes here put code here: skip parsing megabytes of chunk to learn that.
    if (Object.entries(files[file].inputs).some(([input, { bytesInOutput }]) => bytesInOutput && !input.startsWith('flight-wave:'))) return false;
    const fromDefine = new Set();
    for (const node of parseAst(codeOf(file)).body) {
      if (node.type === 'ImportDeclaration') {
        if (defines.has(posix.join(posix.dirname(file), node.source.value))) for (const s of node.specifiers) fromDefine.add(s.local.name);
      } else if (node.type === 'ExpressionStatement' && node.expression.type === 'CallExpression') {
        const { callee, arguments: args } = node.expression;
        if (args.length || callee.type !== 'Identifier' || !fromDefine.has(callee.name)) return false;
      } else if (node.type !== 'ExportAllDeclaration' && (node.type !== 'ExportNamedDeclaration' || node.declaration)) {
        return false;
      }
    }
    return true;
  };
  for (const file of Object.keys(files)) {
    if (!file.endsWith('.js') || inputs.has(file)) continue;
    const own = groups.get(file);
    if (own && members.get(own).length > 1) continue;
    if (!importOnly(file)) continue;
    const listed = files[file].imports.filter(edge => edge.kind === 'import-statement' && files[edge.path]).map(edge => edge.path);
    for (const host of new Set(listed.map(path => groups.get(path)))) {
      if (!host || host === own) continue;
      const loads = chunkLoads(files, groups, members, host);
      if (!listed.every(path => loads.has(path))) continue;
      groups.set(file, host);
      members.get(host).push(file);
      if (own) members.delete(own);
      break;
    }
  }
}

// The linked modules only the simulation worker can load, now or through a later import(). Their chunks are
// compiled whole as they load (eagerCompile.mjs). Anything another entry can reach stays lazy: the page would
// pay for it on its own thread.
function simWorkerOnly(files) {
  const reach = (roots) => {
    const seen = new Set(roots);
    for (const file of seen) for (const edge of files[file].imports) if (files[edge.path]) seen.add(edge.path);
    return seen;
  };
  const sim = RUNTIME_WORKERS.find(worker => worker.id === 'simLane').source;
  const entries = Object.keys(files).filter(file => files[file].entryPoint);
  const own = reach(entries.filter(file => files[file].entryPoint === sim));
  const others = reach(entries.filter(file => files[file].entryPoint !== sim && !own.has(file)));
  return new Set([...own].filter(file => !others.has(file)));
}

export async function linkFlightChunks(result, { root, outdir, entries, write }) {
  const { outputs } = result.metafile;
  const js = new Map(result.outputFiles.map(f => [relative(root, f.path).replaceAll('\\', '/'), asciiSource(f.text)]));
  const prefix = relative(root, outdir).replaceAll('\\', '/') + '/';
  const input = Object.fromEntries(Object.keys(entries).map(name => [name, prefix + name + '.js']));
  const groups = flightGroups(outputs, { inputs: new Set(Object.values(input)), codeOf: file => js.get(file) });
  const output = await renderLinkedChunks({ js, input, groups, eager: simWorkerOnly(outputs) });
  // The web host caches a hashed name forever and revalidates everything else, so a stable file that looks
  // hashed would pin a player to stale code, and a chunk that does not would be re-fetched every launch.
  const misnamed = output.filter(file => isHashedChunkPath(file.fileName) !== (file.type === 'chunk' && !file.isEntry));
  if (misnamed.length) {
    throw new Error('[bundle] chunk names disagree with the long-cache rule (staticCachePolicy HASHED_CHUNK_SOURCE): '
      + misnamed.map(file => (file.isEntry ? 'entry ' : 'chunk ') + file.fileName).join(', '));
  }
  const linked = {};
  for (const file of output) {
    const inputs = {};
    for (const id of file.moduleIds) Object.assign(inputs, outputs[id].inputs);
    const original = outputs[file.facadeModuleId];
    linked[prefix + file.fileName] = {
      ...(original?.entryPoint ? { entryPoint: original.entryPoint } : {}),
      inputs, exports: file.exports, bytes: Buffer.byteLength(file.code),
      // This is the final linked code, after Rollup has rewritten every chunk URL.
      sha256: createHash('sha256').update(file.code).digest('hex'),
      imports: [
        ...file.imports.map(path => ({ path: prefix + path, kind: 'import-statement' })),
        ...file.dynamicImports.filter(path => !path.startsWith('node:')).map(path => ({ path: prefix + path, kind: 'dynamic-import' })),
      ],
    };
  }
  if (write) {
    for (const name of new Set(output.map(file => posix.dirname(file.fileName)))) {
      await mkdir(posix.join(outdir, name), { recursive: true });
    }
    await Promise.all(output.map(file => writeFile(posix.join(outdir, file.fileName), file.code)));
  }
  result.metafile.outputs = linked;
}

// rollup holds an AST for every module of the ~41 MB bundle, gigabytes in all. Render the chunks and keep only
// what the build reads (names, code, edges), so the graph and its output objects are garbage once this returns.
// The graph is never rebuilt, so it keeps no cache (rollup would otherwise pin a module's AST once anything reads it).
async function renderLinkedChunks({ js, input, groups, eager }) {
  const graph = await rollup({
    input, treeshake: false, cache: false,
    plugins: [{
      name: 'compiled-flight',
      resolveId(spec, importer) {
        if (spec.startsWith('node:')) return false;
        const id = importer ? posix.join(posix.dirname(importer), spec) : spec;
        if (!js.has(id)) throw new Error('Missing bundled dependency ' + id);
        return id;
      },
      load(id) { return js.get(id); },
    }],
  });
  try {
    // Entries keep the stable names the page and the worker URLs use. Every other chunk is named to the one
    // hashed-chunk shape the long-cache rules match (staticCachePolicy.cjs): esbuild's own hash comes off the
    // name it gave the module, and the content hash is hex, so no hand-picked name can look like one.
    const { output } = await graph.generate({
      format: 'es', entryFileNames: '[name].js', hashCharacters: 'hex',
      chunkFileNames: c => c.name.replace(/-[A-Z0-9]{8}$/, '').replace(/[^A-Za-z0-9_.-]/g, '_') + `-[hash:${HASHED_CHUNK_HASH_LENGTH}].js`,
      experimentalMinChunkSize: 65000, onlyExplicitManualChunks: true, manualChunks: id => groups.get(id), compact: true,
      banner: c => (c.moduleIds.length && c.moduleIds.every(id => eager.has(id)) ? EAGER_COMPILE : ''),
    });
    return output.map(({ type, fileName, code, isEntry, facadeModuleId, moduleIds, exports, imports, dynamicImports }) =>
      ({ type, fileName, code, isEntry, facadeModuleId, moduleIds, exports, imports, dynamicImports }));
  } finally {
    await graph.close();
  }
}

// ---- Worker realm guard ------------------------------------------------------
// A linked chunk evaluates every module in it, so a worker that imports one module of a chunk runs
// the top level of all of them. The page's boot (src/main.js, the boot/title entries, the screens)
// and any module that reads `document`/`window` while it evaluates must never be in a chunk a worker
// can load, statically or through a later import(). On 12-13 the sim worker's AutomationSystem
// imported a UI summary, the link folded main.js into that chunk, and the page boot ran inside the
// sim worker ("document is not defined"): no thrust, a stalled sim.
const PAGE_ONLY = /^src\/(main\.js|ui\/bootEntry\.js|ui\/titleEntry\.js|ui\/screens\/.*)$/;
const PAGE_GLOBALS = new Set(['document', 'window']);

function typeofNames(node, out = new Set()) {
  if (!node || typeof node !== 'object') return out;
  if (node.type === 'UnaryExpression' && node.operator === 'typeof' && node.argument?.type === 'Identifier') {
    out.add(node.argument.name);
    return out;
  }
  for (const key of ['left', 'right', 'argument', 'test', 'expressions']) {
    const child = node[key];
    if (Array.isArray(child)) for (const c of child) typeofNames(c, out);
    else if (child) typeofNames(child, out);
  }
  return out;
}

/** First `document`/`window` read that runs while the module evaluates (not inside a function, a
 *  `typeof` test, a branch that test guards, or a try block), as a source offset; -1 when none. */
export function topLevelPageGlobal(source) {
  let found = -1;
  const walk = (node, exempt) => {
    if (found >= 0 || !node || typeof node !== 'object') return;
    if (Array.isArray(node)) { for (const n of node) walk(n, exempt); return; }
    switch (node.type) {
      case 'FunctionDeclaration': case 'FunctionExpression': case 'ArrowFunctionExpression':
      case 'ImportDeclaration': case 'ExportAllDeclaration':
      case 'LabeledStatement': case 'BreakStatement': case 'ContinueStatement':
        if (node.type === 'LabeledStatement') walk(node.body, exempt);
        return;
      case 'TryStatement': return walk(node.finalizer, exempt);
      case 'Identifier':
        if (PAGE_GLOBALS.has(node.name) && !exempt.has(node.name)) found = node.start;
        return;
      case 'UnaryExpression':
        if (node.operator === 'typeof' && node.argument?.type === 'Identifier') return;
        return walk(node.argument, exempt);
      case 'MemberExpression':
        walk(node.object, exempt);
        if (node.computed) walk(node.property, exempt);
        return;
      case 'Property':
        if (node.computed) walk(node.key, exempt);
        return walk(node.value, exempt);
      case 'MethodDefinition': return node.computed ? walk(node.key, exempt) : undefined;
      case 'PropertyDefinition':
        if (node.computed) walk(node.key, exempt);
        return node.static ? walk(node.value, exempt) : undefined;
      case 'VariableDeclarator': return walk(node.init, exempt);
      case 'ExportNamedDeclaration': return walk(node.declaration, exempt);
      case 'IfStatement': case 'ConditionalExpression': {
        walk(node.test, exempt);
        const guarded = new Set([...exempt, ...typeofNames(node.test)]);
        walk(node.consequent, guarded);
        return walk(node.alternate, guarded);
      }
      case 'LogicalExpression': {
        walk(node.left, exempt);
        return walk(node.right, new Set([...exempt, ...typeofNames(node.left)]));
      }
      default:
        for (const [key, child] of Object.entries(node)) {
          if (key === 'type' || key === 'start' || key === 'end' || !child || typeof child !== 'object') continue;
          walk(child, exempt);
        }
    }
  };
  walk(parseAst(source).body, new Set());
  return found;
}

/**
 * Every chunk a worker entry can load (static and dynamic edges of the linked graph) and every page
 * module in those chunks. `outputs` is the linked metafile; `readSource(input)` returns a module's
 * source. Returns one row per offending module with the import chain that reaches it.
 */
export function workerRealmLeaks(outputs, { readSource = input => readFileSync(input, 'utf8') } = {}) {
  const verdicts = new Map();
  const pageReason = (input) => {
    if (verdicts.has(input)) return verdicts.get(input);
    let reason = null;
    if (PAGE_ONLY.test(input)) reason = 'page module';
    else if (/\.m?js$/.test(input) && !/^[\w-]{2,}:/.test(input)) {
      const source = readSource(input);
      const at = topLevelPageGlobal(source);
      if (at >= 0) reason = 'reads ' + source.slice(at, at + 8).replace(/\W.*$/s, '') + ' while it evaluates';
    }
    verdicts.set(input, reason);
    return reason;
  };
  const leaks = [];
  for (const [entry, row] of Object.entries(outputs)) {
    if (!row.entryPoint || !entry.includes('/workers/')) continue;
    const via = new Map([[entry, null]]);
    for (const file of via.keys()) {
      for (const edge of outputs[file]?.imports || []) {
        if (outputs[edge.path] && !via.has(edge.path)) via.set(edge.path, file);
      }
      for (const input of Object.keys(outputs[file]?.inputs || {})) {
        const reason = pageReason(input);
        if (!reason) continue;
        const chain = [];
        for (let at = file; at; at = via.get(at)) chain.unshift(posix.basename(at));
        leaks.push({ worker: posix.basename(entry), module: input, reason, chain });
      }
    }
  }
  return leaks;
}

/** Fail the build when any worker can load a page module (see workerRealmLeaks). */
export function assertWorkerRealm(metafile, options) {
  const leaks = workerRealmLeaks(metafile.outputs, options);
  console.log(`[bundle] worker realm gate: ${leaks.length} page modules reachable from workers (budget 0)`);
  if (!leaks.length) return;
  throw new Error('[bundle] worker realm gate FAILED: a worker can load a chunk that runs page code.\n'
    + leaks.slice(0, 12).map(l => `  ${l.module} (${l.reason}) via ${l.chain.join(' -> ')}`).join('\n')
    + (leaks.length > 12 ? `\n  ...and ${leaks.length - 12} more` : '')
    + '\nKeep simulation and worker code from importing UI: move the call to the main thread.');
}
