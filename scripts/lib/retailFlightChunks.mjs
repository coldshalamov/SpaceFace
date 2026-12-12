// esbuild splits a shared module for each different subset of importers. With
// a title, many lazy screens and several workers that leaves hundreds of tiny
// files. Link the already-minified modules by the first wave that needs them.
// Keep each worker's static dependencies and both title boundaries separate.
import { rollup } from 'rollup';
import { dirname, posix, relative } from 'node:path';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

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

function flightGroups(files) {
  const roles = new Map();
  function mark(root, member) {
    const seen = new Set([root]);
    for (const file of seen) {
      let role = roles.get(file);
      if (!role) roles.set(file, role = { early: [], wave: null });
      member(role);
      for (const edge of files[file].imports) {
        if (edge.kind === 'import-statement' && files[edge.path]) seen.add(edge.path);
      }
    }
  }
  for (const [file, row] of Object.entries(files)) {
    if (!row.entryPoint) continue;
    if (file.includes('/workers/') || /\/(bootEntry|titleEntry|introSignalRemixBoot|loadingTerminalArt|assetLoader)\.js$/.test(row.entryPoint)) {
      const tag = posix.basename(row.entryPoint, '.js');
      mark(file, role => role.early.push(tag));
    }
  }
  for (const [file, row] of Object.entries(files)) {
    const match = /^flight-wave:sf-wave-(\d+)$/.exec(row.entryPoint);
    if (!match) continue;
    const wave = +match[1];
    mark(file, role => { role.wave = Math.min(role.wave ?? wave, wave); });
  }
  const groups = new Map();
  const earlyNames = new Map();
  for (const [file, role] of roles) {
    if (files[file].entryPoint && !files[file].entryPoint.startsWith('flight-wave:')) continue;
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
  return groups;
}

export async function linkFlightChunks(result, { root, outdir, entries, write }) {
  const { outputs } = result.metafile;
  const js = new Map(result.outputFiles.map(f => [relative(root, f.path).replaceAll('\\', '/'), f]));
  const prefix = relative(root, outdir).replaceAll('\\', '/') + '/';
  const groups = flightGroups(outputs);
  const input = Object.fromEntries(Object.keys(entries).map(name => [name, prefix + name + '.js']));
  const graph = await rollup({
    input, treeshake: false,
    plugins: [{
      name: 'compiled-flight',
      resolveId(spec, importer) {
        if (spec.startsWith('node:')) return false;
        const id = importer ? posix.join(posix.dirname(importer), spec) : spec;
        if (!js.has(id)) throw new Error('Missing bundled dependency ' + id);
        return id;
      },
      load(id) { return js.get(id).text; },
    }],
  });
  try {
    const { output } = await graph.generate({
      format: 'es', entryFileNames: '[name].js', chunkFileNames: c => c.name.replace(/-[A-Z0-9]{8}$/, '') + '-[hash].js',
      experimentalMinChunkSize: 65000, onlyExplicitManualChunks: true, manualChunks: id => groups.get(id), compact: true,
    });
    const linked = {};
    for (const file of output) {
      const inputs = {};
      for (const id of file.moduleIds) Object.assign(inputs, outputs[id].inputs);
      const original = outputs[file.facadeModuleId];
      linked[prefix + file.fileName] = {
        ...(original?.entryPoint ? { entryPoint: original.entryPoint } : {}),
        inputs, exports: file.exports, bytes: Buffer.byteLength(file.code),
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
  } finally {
    await graph.close();
  }
}
