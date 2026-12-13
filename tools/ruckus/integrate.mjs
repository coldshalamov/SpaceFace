/** Scoped, idempotent adapter for the current SpaceFace registry/save/world architecture.
 * Fails on missing anchors instead of guessing and rewriting another agent's work.
 * Read every target and validate every insertion before writing anything.
 */
import { SYSTEM_DECLARATIONS, PRODUCTION_UPDATE_ORDER } from '../../src/sim/schedule.js';
import { readFile, writeFile } from 'node:fs/promises';
const root = new URL('../../', import.meta.url), pending = new Map();
async function change(file, anchor, text, marker) {
  let s = pending.has(file) ? pending.get(file) : await readFile(new URL(file, root), 'utf8');
  if (s.includes(marker)) return;
  if (!s.includes(anchor)) throw Error(`RUCKUS integration drift: ${file} lacks ${anchor.slice(0,80)}`);
  s = s.replace(anchor, text); pending.set(file, s);
}
// System registration is authored once in the schedule. Do not patch generated files.
const owner = SYSTEM_DECLARATIONS.find(row => row.id === 'ruckus');
const slot = PRODUCTION_UPDATE_ORDER.indexOf('ruckus');
if (owner?.lane !== 'worker' || owner.binding.exportName !== 'ruckus'
    || owner.binding.module !== '../systems/ruckus.js' || owner.update?.clock !== 'table'
    || slot < 1 || PRODUCTION_UPDATE_ORDER[slot - 1] !== 'rubric') {
  throw Error('RUCKUS integration drift in src/sim/schedule.js');
}
await change('src/render/visualFactory.js',"import { buildRubricVisual } from './characters/rubricModel.js';", "import { buildRubricVisual } from './characters/rubricModel.js';\nimport { buildRuckusVisual } from './characters/ruckusModel.js';",'import { buildRuckusVisual }');
await change('src/render/visualFactory.js','if (e.data?.ravelPart) return stampBuiltVisual(buildRavelVisual(e));', 'if (e.data?.ruckusPart) return stampBuiltVisual(buildRuckusVisual(e));\n        if (e.data?.ravelPart) return stampBuiltVisual(buildRavelVisual(e));','if (e.data?.ruckusPart)');
await change('src/data/audioRecipes.js',"import { RUBRIC_AUDIO_RECIPES } from './rubric.js';","import { RUBRIC_AUDIO_RECIPES } from './rubric.js';\nimport { RUCKUS_AUDIO_RECIPES } from './ruckus.js';",'import { RUCKUS_AUDIO_RECIPES }');
await change('src/data/audioRecipes.js','...RUBRIC_AUDIO_RECIPES,','...RUBRIC_AUDIO_RECIPES,\n  ...RUCKUS_AUDIO_RECIPES,','...RUCKUS_AUDIO_RECIPES,');
const save='src/save/saveSystem.js';
const sections = await readFile(new URL('src/save/sectionTable.js', root), 'utf8');
if (!/def\('ruckus', [^\n]*save\._callSerialize\('ruckus'\)/.test(sections)) {
  throw Error('RUCKUS integration drift in src/save/sectionTable.js');
}
await change(save,"this._callDeserialize('rubric', data.rubric);", "this._callDeserialize('rubric', data.rubric);\n    this._callDeserialize('ruckus', data.ruckus);","this._callDeserialize('ruckus'");
const anchor="      // The Kettle Line drift trail";
await change('src/data/sectors.js',anchor,`      // RU-7's empty work yard: actual encounter owns its two physical bodies.
      { id: 'poi_ruckus_work_yard', type: 'anomaly', name: 'RUCKUS · Open Work Order',
        pos: { x: 680, z: 640 }, runtimeOwner: 'ruckus', scannerSignalKind: 'anomaly', dressingExclusionRadius: 480,
        chartNote: 'An old demolition retriever is keeping one pressure core. Scan to hail. Massline the core and throw it.',
        discoveryPlate: { title: 'RU-7 / Open Work Order',
          body: 'The crew clocks stopped. The retrieval service did not. Scan to wake RUCKUS; throw his caged core with the Massline. Three returns earn a pressure present. A held line pauses its countdown. Keep clear of the amber ring.' } },
${anchor}`,'poi_ruckus_work_yard');
for(const [file,text] of pending)await writeFile(new URL(file,root),text);
console.log(`RUCKUS integrated: ${pending.size} scoped files changed.`);
