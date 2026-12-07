// Module customization hooks for scripts/test-kit/own-tree.mjs.
// Serve chosen repo files from a prepared directory (their HEAD content), keeping the file:// URL so relative
// imports resolve unchanged. A file deleted in the working tree but present at HEAD also resolves.
// Config: initialize({ dir, root }) from ownTreeRegister.mjs, or env OWNTREE_DIR / OWNTREE_ROOT.
// dir holds files.json (array of repo-relative paths) and tree/<repo-relative path>.
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const norm = (s) => s.split('\\').join('/').toLowerCase();
let DIR = null;
let ROOT = null;
let byLower = new Map();

export function initialize(data) {
  DIR = (data && data.dir) || process.env.OWNTREE_DIR;
  const root = (data && data.root) || process.env.OWNTREE_ROOT;
  if (!DIR || !root) return;
  ROOT = norm(root).replace(/\/$/, '');
  const list = JSON.parse(readFileSync(DIR + '/files.json', 'utf8'));
  byLower = new Map(list.map((p) => [p.toLowerCase(), p]));
}

function relOf(url) {
  if (!url.startsWith('file:') || !ROOT) return null;
  const p = norm(fileURLToPath(url));
  return p.startsWith(ROOT + '/') ? p.slice(ROOT.length + 1) : null;
}

function altOf(url) {
  const rel = relOf(url);
  if (!rel) return null;
  const orig = byLower.get(rel);
  if (!orig) return null;
  const alt = DIR + '/tree/' + orig;
  return existsSync(alt) ? { rel, alt } : null;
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
      const hit = altOf(url);
      if (hit) return { url, shortCircuit: true, format: formatOf(hit.rel) };
    }
    throw err;
  }
}

export async function load(url, context, nextLoad) {
  const hit = altOf(url);
  if (hit) {
    return { format: formatOf(hit.rel), source: readFileSync(hit.alt, 'utf8'), shortCircuit: true };
  }
  return nextLoad(url, context);
}
