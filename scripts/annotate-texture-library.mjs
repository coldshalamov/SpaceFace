// Annotate the recovered texture library with where each texture is already used in the repository,
// so the manifest is a true record of reuse rather than a pile of files.
import fs from 'node:fs';
import { createHash } from 'node:crypto';

const ROOT = process.cwd();
const manifestPath = `${ROOT}/assets/incubator/texture_library/manifest.json`;
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

const byHash = new Map(manifest.textures.map((t) => [t.sha256, t]));
const seen = new Map(); // sha -> [paths]

function walk(d) {
  let entries;
  try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
  for (const e of entries) {
    const p = `${d}/${e.name}`;
    if (e.isDirectory()) { walk(p); continue; }
    if (!/\.png$/i.test(e.name)) continue;
    if (p.includes('texture_library/source')) continue;
    try {
      const h = createHash('sha256').update(fs.readFileSync(p)).digest('hex');
      if (byHash.has(h)) {
        if (!seen.has(h)) seen.set(h, []);
        seen.get(h).push(p.replace(`${ROOT}/`, '').replace(/\\/g, '/'));
      }
    } catch { /* unreadable file: skip */ }
  }
}

const previousLive = new Map(manifest.textures.map((t) => [t.sha256, t.liveAt || null]));
for (const dir of ['assets', 'tools/blender/forge/textures']) walk(dir);

let used = 0;
for (const t of manifest.textures) {
  const hits = (seen.get(t.sha256) || []).filter((p) => p !== t.file);
  t.liveAt = hits;
  if (hits.length || previousLive.get(t.sha256)) used++;
}
manifest.usageSummary = {
  total: manifest.textures.length,
  referencedSomewhere: used,
  unreferenced: manifest.textures.length - used,
  note: 'liveAt lists repository files whose bytes are identical to this texture. An empty list means the '
    + 'texture is recovered but not yet used by any asset; it is available as a source candidate.',
};
fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`annotated ${manifest.textures.length} textures; ${used} referenced, ${manifest.textures.length - used} available candidates`);
for (const t of manifest.textures) if (t.liveAt.length) console.log(' ', t.name, '->', t.liveAt.join(', '));
