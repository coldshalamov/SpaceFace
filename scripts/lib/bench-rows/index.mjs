import { readdir } from 'node:fs/promises';

// A row exports id, collect(armContext), and format(result, reportContext). collect can
// return per-arm hooks: start, beforeStep, afterStep (measured ticks only), afterRun,
// finish, and dispose. format returns lines and can supply a nonzero exit code.
export async function loadBenchRows() {
  const directory = new URL('./', import.meta.url);
  // Preserve the profile-before-budget order of the existing JSON report.
  const names = (await readdir(directory)).filter((name) => name.endsWith('.mjs') && name !== 'index.mjs')
    .sort().reverse();
  const rows = await Promise.all(names.map((name) => import(new URL(encodeURIComponent(name), directory))));
  const ids = new Set();
  for (const row of rows) {
    if (typeof row.id !== 'string' || !row.id || ids.has(row.id)
        || typeof row.collect !== 'function' || typeof row.format !== 'function') {
      throw new Error('Invalid or duplicate bench row: ' + String(row.id));
    }
    ids.add(row.id);
  }
  return rows;
}
