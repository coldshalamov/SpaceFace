// Module customization hooks for scripts/test-kit/own-tree.mjs.
// Serve chosen repo files from a prepared directory (their HEAD content), keeping the file:// URL so relative
// imports resolve unchanged. A file deleted in the working tree but present at HEAD also resolves.
// Config: initialize({ dir, root }) from ownTreeRegister.mjs, or env OWNTREE_DIR / OWNTREE_ROOT.
// Read only the imported byte ranges. Every test process can share the same two files.
import { closeSync, openSync, readFileSync, readSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const norm = (s) => s.split('\\').join('/').toLowerCase();
let fd;
let ROOT = null;
let byLower = new Map();

export function initialize(data) {
  const dir = data?.dir || process.env.OWNTREE_DIR;
  const root = (data && data.root) || process.env.OWNTREE_ROOT;
  if (!dir || !root) return;
  ROOT = norm(root).replace(/\/$/, '');
  const list = JSON.parse(readFileSync(dir + '/files.json', 'utf8'));
  if (fd !== undefined) closeSync(fd);
  // A child can outlive a change to the launcher in a shared checkout.
  fd = Array.isArray(list[0]) ? openSync(dir + '/sources', 'r') : undefined;
  byLower = new Map(list.map(row => typeof row === 'string'
    ? [row.toLowerCase(), dir + '/tree/' + row] : [row[0].toLowerCase(), row]));
}

function relOf(url) {
  if (!url.startsWith('file:') || !ROOT) return null;
  const p = norm(fileURLToPath(url));
  return p.startsWith(ROOT + '/') ? p.slice(ROOT.length + 1) : null;
}

function formatOf(rel) {
  if (rel.endsWith('.json')) return 'json';
  if (rel.endsWith('.cjs')) return 'commonjs';
  return 'module';
}

export async function resolve(specifier, context, nextResolve) {
  try {
    return await nextResolve(specifier, context);
  } catch (err) {
    if (err && err.code === 'ERR_MODULE_NOT_FOUND' && context.parentURL && /^\.{0,2}\//.test(specifier)) {
      const url = new URL(specifier, context.parentURL).href;
      const rel = relOf(url);
      if (byLower.has(rel)) return { url, shortCircuit: true, format: formatOf(rel) };
    }
    throw err;
  }
}

export async function load(url, context, nextLoad) {
  const rel = relOf(url);
  const hit = byLower.get(rel);
  if (!hit) return nextLoad(url, context);
  if (typeof hit === 'string') return { format: formatOf(rel), source: readFileSync(hit, 'utf8'), shortCircuit: true };
  const [, start, size] = hit;
  const source = Buffer.allocUnsafe(size);
  for (let offset = 0; offset < size;) {
    const n = readSync(fd, source, offset, size - offset, start + offset);
    if (!n) throw new Error('Truncated own-tree module ' + rel);
    offset += n;
  }
  return { format: formatOf(rel), source, shortCircuit: true };
}
