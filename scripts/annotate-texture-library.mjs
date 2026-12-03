// Find exact source copies of generated textures. Cropped, channel-packed or compressed
// derivatives are traced separately through their asset builders and material review events.
import fs from 'node:fs';
import { createHash } from 'node:crypto';

const ROOT = process.cwd();
const manifestPath = `${ROOT}/assets/incubator/texture_library/manifest.json`;
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

const byHash = new Map(manifest.textures.map((t) => [t.sha256, t]));
const sourceSizes = new Set(manifest.textures.map((t) => t.bytes));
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
      if (!sourceSizes.has(fs.statSync(p).size)) continue;
      const h = createHash('sha256').update(fs.readFileSync(p)).digest('hex');
      if (byHash.has(h)) {
        if (!seen.has(h)) seen.set(h, []);
        seen.get(h).push(p.replace(`${ROOT}/`, '').replace(/\\/g, '/'));
      }
    } catch { /* unreadable file: skip */ }
  }
}

for (const dir of ['assets', 'tools/blender/forge/textures']) walk(dir);

let copied = 0;
for (const t of manifest.textures) {
  delete t.liveAt;
  t.exactSourceCopies = (seen.get(t.sha256) || []).filter((p) => p !== t.file).sort();
  if (t.exactSourceCopies.length) copied++;
}
manifest.usageSummary = {
  total: manifest.textures.length,
  withExactSourceCopies: copied,
  withoutExactSourceCopies: manifest.textures.length - copied,
  note: 'Exact source copies establish byte identity. A texture can also reach the game through a transformed atlas, crop or encode. '
    + 'See package material bindings and asset review events for runtime use and fit.',
};
fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`annotated ${manifest.textures.length} textures; ${copied} have exact source copies`);
for (const t of manifest.textures) if (t.exactSourceCopies.length) console.log(' ', t.name, '->', t.exactSourceCopies.join(', '));
