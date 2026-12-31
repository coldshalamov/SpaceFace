// Fails when the simulation changes a field of a body, the page reads it, and nobody sends it after birth.
//   node scripts/check-page-reads.mjs
// Parses the source and lists every field of a body that the page uses and every place the simulation writes one.
// It cannot see a field read through a helper outside the page's own folders.
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { LIVE_DATA_PATHS } from '../src/sim/runtime/liveEntityData.js';

const { parse } = createRequire(createRequire(import.meta.url).resolve('eslint/package.json'))('espree');
const SRC = fileURLToPath(new URL('../src/', import.meta.url));
const PAGE = /^(render|ui|audio|presentation)\//; // runs on the page only
const RECEIVER = /^sim\/runtime\//; // puts what was sent into the page's copy
// Saves, test tools, the page's own stand-in bodies, and the world laid out before the first step.
const SKIP = /^(save|testing)\/|^ui\/gameGraph|^runtime\/representativeCombatActors|^core\/newGameBoot/;
const BODY = /^(entity|ent|e|ship|player|playerEntity|playerShip|target|hull|liveEntity|station|bomb|charge|mine|actor)$/;
// A write to the recipe of a body that is not born yet is part of its birth.
const RECIPE = /spec$|recipe|^(chunk|canonical)/i, BIRTH = /spawnEntity\(|createEntity\(/, MAKER = /^_?(make|build|create)|Spec$/;

const inner = node => {
  while (node && /^(ChainExpression|LogicalExpression|AssignmentExpression)$/.test(node.type)) node = node.expression ?? node.left;
  return node;
};
const nameOf = node => (node.computed ? (node.property.type === 'Literal' ? String(node.property.value) : null) : node.property.name);

function scanFile(file, source, out) {
  const known = new Map(); // names that stand for a body's data, or for something inside it
  const learn = (name, alias) => { if (known.has(name)) known.get(name).push(alias); else known.set(name, [alias]); };
  const functions = [];
  const isBirth = () => { const fn = functions.at(-1); return !!fn && (MAKER.test(fn.name) || BIRTH.test(source.slice(fn.node.start, fn.node.end))); };
  const page = PAGE.test(file);
  const at = node => `src/${file}:${node.loc.start.line}`;
  function dataPath(raw) {
    const node = inner(raw);
    if (node?.type === 'Identifier') {
      const alias = known.get(node.name)?.findLast(k => node.start >= k.from && node.end <= k.to);
      return alias ? { path: alias.path, owner: alias.owner } : null;
    }
    if (node?.type !== 'MemberExpression') return null;
    if (!node.computed && node.property.name === 'data') return { path: [], owner: inner(node.object)?.name ?? '' };
    const base = dataPath(node.object);
    return base && { path: [...base.path, nameOf(node)], owner: base.owner };
  }
  const read = (found, node) => { if (page && found?.path[0]) out.reads.push({ field: found.path[0], sub: found.path[1], at: at(node) }); };
  const write = (found, node) => {
    if (page || !found?.path[0]) return;
    if (RECEIVER.test(file)) { if (found.path.length === 1) out.received.add(found.path[0]); }
    else if (!RECIPE.test(found.owner) && !isBirth()) out.writes.push({ field: found.path[0], sub: found.path[1], at: at(node) });
  };
  function visit(node, scope, left, called = '') {
    const isFunction = /Function/.test(node.type);
    if (isFunction) {
      functions.push({ node, name: node.id?.name ?? called });
      for (const param of node.params) if ((param.left ?? param).name === 'data') learn('data', { path: [], owner: '', from: node.start, to: node.end });
    }
    const inside = isFunction || node.type === 'BlockStatement' ? node : scope;
    if (node.type === 'VariableDeclarator' && node.init) {
      const found = dataPath(node.init);
      if (node.id.type === 'Identifier' && found) learn(node.id.name, { ...found, from: node.start, to: inside.end });
      if (node.id.type === 'ObjectPattern') for (const part of node.id.properties) {
        const name = part.key?.name, bound = part.value?.left ?? part.value;
        if (!name) continue;
        const path = found ? [...found.path, name] : name === 'data' ? [] : null;
        if (!path) continue;
        read({ path }, part);
        if (bound.type === 'Identifier') learn(bound.name, { path, owner: found?.owner ?? inner(node.init)?.name ?? '', from: node.end, to: inside.end });
      }
    }
    if (node.type === 'AssignmentExpression' || node.type === 'UpdateExpression' || (node.type === 'UnaryExpression' && node.operator === 'delete')) {
      const target = inner(node.left ?? node.argument);
      if (target?.type === 'MemberExpression') write(dataPath(target), node);
    }
    if (node.type === 'CallExpression' && node.callee.object?.name === 'Object' && node.callee.property?.name === 'assign') {
      const base = dataPath(node.arguments[0]);
      if (base) for (const arg of node.arguments.slice(1)) for (const part of arg.properties ?? []) {
        if (part.key) write({ path: [...base.path, part.key.name ?? part.key.value], owner: base.owner }, part);
      }
    }
    if (node.type === 'MemberExpression' && !left) {
      read(dataPath(node), node);
      const owner = inner(node.object);
      if (page && owner?.type === 'Identifier' && BODY.test(owner.name) && !node.computed) out.own.push({ field: node.property.name, at: at(node) });
    }
    for (const key in node) {
      if (key === 'loc') continue;
      const child = node[key], goesLeft = node.type === 'AssignmentExpression' && key === 'left' && node.operator === '=';
      if (Array.isArray(child)) for (const c of child) { if (c?.type) visit(c, inside, false); }
      else if (child?.type) visit(child, inside, goesLeft, node.key?.name ?? node.id?.name ?? '');
    }
    if (isFunction) functions.pop();
  }
  const tree = parse(source, { ecmaVersion: 'latest', sourceType: 'module', loc: true });
  visit(tree, tree, false);
}

/** { reads, writes: [{ field, at }] of `data`; received: fields the page's receiver sets whole; own: fields of the body itself } */
export function scanPageReads(extra = {}, { only = false } = {}) {
  const out = { reads: [], writes: [], received: new Set(), own: [] };
  for (const name of only ? [] : readdirSync(SRC, { recursive: true })) {
    const file = name.replaceAll('\\', '/');
    if (!file.endsWith('.js') || SKIP.test(file)) continue;
    const source = readFileSync(SRC + file, 'utf8');
    if (PAGE.test(file) || /\bdata\b/.test(source)) scanFile(file, source, out);
  }
  for (const [file, source] of Object.entries(extra)) scanFile(file, source, out);
  return out;
}

// Fields that do change, are read on the page, and rightly are not in liveEntityData.js.
export const COMES_ANOTHER_WAY = [
  [/^(bracket|morrow|ravel|rubric|ruud|solstice|vesper)Pose$/, 'characterPoseMirror.js sends the controls'],
  [/^lanternWard/, 'npcJobsMirror.js'],
  [/^(derived|fittings|weapons)$/, "the player's are sent by writePlayerFit; nobody reads another ship's after it is built"],
  [/^swarmRide$/, 'swarmRideTell'],
  [/^swarmSpecialist$/, 'swarmSpecialistFrame'],
  [/^goldThread$/, 'a flag on the bolt, projectileDrawFrames.js'],
  [/^cloak$/, 'the CLOAKED flag of the render table, and state.massline2'],
  [/^driveState$/, 'inside data.ecology: ecologyVisualDriveState'],
  [/^ceresWorkfleetCutTick$/, 'cutWork on the public receipt'],
  [/^ai\.(spawnContext|encounterRole)$/, 'read as the ship appears'],
  [/^swarmFortify\.(aimHeading|ammo)$/, 'each shot of the turret carries them, simLaneMain.js'],
];
export const NOTHING_TO_SEE = [
  [/^propulsionRuntime$/, 'the last of four sources; the render table fills an earlier one'],
  [/^(tumbledAt|tumbleRecover|recoveringUntil)$/, 'state.combat.tumble is mirrored and asked first'],
  [/^frame(Ready|Velocity)$/, 'a combat status, not a body; state.combat is mirrored'],
  [/^collisionProxy$/, 'given to a body before its first step, never changed'],
  [/^rigWorkshop$/, 'the page asks only whether it is there'],
  [/^plants$/, "the page reads only the run mascot's painted number, set before the body appears"],
  [/^lock(Progress|Target)$/, 'the same fields as combat.lockProgress and combat.lockTarget'],
];
const LIVE = new Set(LIVE_DATA_PATHS);
// Objects of which only some fields are sent: there each field that is read counts by itself.
const IN_PARTS = new Set(LIVE_DATA_PATHS.filter(path => path.includes('.')).map(path => path.split('.')[0]));

/** One line for each field that the page would go on reading at its old value. */
export function unsent({ reads, writes, received }) {
  const lines = [];
  const readers = new Map();
  const called = ({ field, sub }) => (IN_PARTS.has(field) && !LIVE.has(field) ? `${field}.${sub ?? '*'}` : field);
  for (const read of reads) if (!readers.has(called(read))) readers.set(called(read), read.at);
  for (const write of writes) {
    const field = called(write), at = write.at;
    if (!readers.has(field) || field.endsWith('.*') || LIVE.has(field) || received.has(field)) continue;
    if ([...COMES_ANOTHER_WAY, ...NOTHING_TO_SEE].some(([name]) => name.test(field))) continue;
    if (!lines.some(line => line.startsWith(`data.${field} `))) lines.push(`data.${field} is written at ${at} and read at ${readers.get(field)}`);
  }
  return lines;
}
export const ADVICE = '\nNobody sends it to the page after birth. Name it in src/sim/runtime/liveEntityData.js, or in scripts/check-page-reads.mjs with the reason.';

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const lines = unsent(scanPageReads());
  if (lines.length) {
    console.error(lines.join('\n') + ADVICE);
    process.exit(1);
  }
  console.log('check-page-reads: every field that changes and is read on the page is sent to it.');
}
