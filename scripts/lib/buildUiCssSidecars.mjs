import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { HUD_CSS } from '../../src/ui/views/hudStyles.js';
import { ARCHIVE_CSS } from '../../src/ui/orrery/archiveCssSource.js';
import { CONSTELLATION_CSS } from '../../src/ui/orrery/constellationCssSource.js';
import { MOBILE_CSS } from '../../src/systems/mobile/mobileCssSource.js';

// styles/deckplate.generated.css is no longer regenerated: its authored JS fragments were
// retired, and the tracked sheet is now the source of truth the page loads.
const OUTPUTS = Object.freeze([
  Object.freeze({ path: 'styles/hud-flight.generated.css', content: HUD_CSS }),
  Object.freeze({ path: 'styles/archive.generated.css', content: ARCHIVE_CSS }),
  Object.freeze({ path: 'styles/constellation.generated.css', content: CONSTELLATION_CSS }),
  Object.freeze({ path: 'styles/mobile.generated.css', content: MOBILE_CSS }),
]);

/** Generate or verify the tracked CSS used by source and retail index pages. */
export async function buildUiCssSidecars({ root, check = false } = {}) {
  if (!root) throw new TypeError('buildUiCssSidecars requires the repository root');
  const results = [];
  for (const output of OUTPUTS) {
    const target = join(root, output.path);
    let current = null;
    try { current = await readFile(target, 'utf8'); } catch (error) {
      if (error?.code !== 'ENOENT') throw error;
    }
    if (!check && current !== output.content) {
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, output.content, 'utf8');
    }
    results.push({ path: output.path, bytes: Buffer.byteLength(output.content), changed: current !== output.content });
  }
  const stale = results.filter(result => result.changed).map(result => result.path);
  if (check && stale.length) throw new Error('[ui-css] stale: ' + stale.join(', ') + '. Run npm run generate');
  return results;
}

const invokedPath = process.argv[1] ? resolve(process.argv[1]) : '';
if (invokedPath === fileURLToPath(import.meta.url)) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
  const check = process.argv.slice(2).includes('--check');
  const unknown = process.argv.slice(2).filter((arg) => arg !== '--check');
  if (unknown.length) throw new Error(`[ui-css] unknown option: ${unknown[0]}`);
  const results = await buildUiCssSidecars({ root, check });
  for (const result of results) {
    console.log(`[ui-css] ${check ? 'current' : result.changed ? 'wrote' : 'current'} ${result.path} (${result.bytes} bytes)`);
  }
}
