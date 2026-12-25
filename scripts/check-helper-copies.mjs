// Fails when a source file defines its own copy of a shared helper.
//   node scripts/check-helper-copies.mjs
// A copy counts only when its code tree matches a shared helper exactly (names of parameters and
// locals aside), so a variant that behaves differently is left alone.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const req = createRequire(createRequire(import.meta.url).resolve('eslint/package.json'));
const espree = req('espree');
const eslintScope = req('eslint-scope');
const VisitorKeys = req('eslint-visitor-keys').KEYS;

// Where shared helpers live. To share a new one, export it from one of these files.
export const HOMES = [
  'src/core/math.js', 'src/core/rng.js', 'src/core/jsonTree.js', 'src/core/entityIndexRead.js',
  'src/core/eventBus.js', 'src/data/encounters/squad.js',
];

// The same answers, written another way. `arity`: a copy only if every call passes that many
// arguments. `truthy`: the local returns an operand, so a copy only if every caller just tests it.
const SPELLINGS = [
  ['numberOr', '(value, fallback = 0) => Number.isFinite(Number(value)) ? Number(value) : fallback'],
  ['numberOr', '(value, fallback = 0) => { const n = Number(value); return Number.isFinite(n) ? n : fallback; }'],
  ['numberOr', '(value) => Number.isFinite(Number(value)) ? Number(value) : 0', { arity: 1 }],
  ['numberOr', '(value) => { const n = Number(value); return Number.isFinite(n) ? n : 0; }', { arity: 1 }],
  ['finite', '(value) => Number.isFinite(value) ? value : 0', { arity: 1 }],
  ['finiteXZ', '(v) => Number.isFinite(v && v.x) && Number.isFinite(v && v.z)'],
  ['finiteXZ', '(p) => Number.isFinite(p?.x) && Number.isFinite(p?.z)'],
  ['finiteXZ', '(p) => p && Number.isFinite(p.x) && Number.isFinite(p.z)', { truthy: true }],
  ['finiteXZ', '(p) => Boolean(p) && Number.isFinite(p.x) && Number.isFinite(p.z)'],
  ['isPlainObject', '(value) => Boolean(value) && typeof value === "object" && !Array.isArray(value)'],
  ['isPlainObject', '(value) => value && typeof value === "object" && !Array.isArray(value)', { truthy: true }],
  ['isAlive', '(e) => e && e.alive !== false', { truthy: true }],
  ['isAlive', '(e) => Boolean(e) && e.alive !== false'],
];

const GLOBALS = new Set(['Math', 'Number', 'String', 'Array', 'Object', 'Boolean', 'JSON', 'Infinity', 'NaN', 'undefined', 'isFinite', 'parseInt', 'parseFloat', 'Set', 'Map']);
const PARSE = { ecmaVersion: 'latest', sourceType: 'module', range: true, loc: true };

function parse(file) {
  const ast = espree.parse(readFileSync(path.join(root, file), 'utf8'), PARSE);
  const scopes = eslintScope.analyze(ast, { ecmaVersion: 2022, sourceType: 'module', childVisitorKeys: VisitorKeys, fallback: 'iteration' });
  return { ast, scopes };
}

function walk(node, visit, parent = null) {
  if (!node || typeof node.type !== 'string') return;
  visit(node, parent);
  for (const key of VisitorKeys[node.type] || []) for (const child of [].concat(node[key])) walk(child, visit, node);
}

// A function as text: parameters and locals numbered, globals by name. Null when it leans on
// anything else in its file.
function fingerprint(fn, known) {
  if (fn.async || fn.generator) return null;
  const locals = new Map();
  let bad = false;
  const declare = (pattern) => {
    if (!pattern) return;
    if (pattern.type === 'Identifier') { if (!locals.has(pattern.name)) locals.set(pattern.name, `$${locals.size}`); }
    else if (pattern.type === 'AssignmentPattern') declare(pattern.left);
    else if (pattern.type === 'RestElement') declare(pattern.argument);
    else if (pattern.type === 'ArrayPattern') pattern.elements.forEach(declare);
    else if (pattern.type === 'ObjectPattern') pattern.properties.forEach((p) => declare(p.value || p.argument));
  };
  fn.params.forEach(declare);
  walk(fn, (n) => {
    if (n.type === 'VariableDeclarator') declare(n.id);
    if (n !== fn && n.type === 'FunctionDeclaration' && n.id) declare(n.id);
    if (n !== fn && /Function/.test(n.type)) n.params.forEach(declare);
    if (n.type === 'CatchClause') declare(n.param);
  });
  const ser = (n, noDefault) => {
    if (n === null || n === undefined) return '~';
    if (Array.isArray(n)) return `[${n.map((x) => ser(x)).join(',')}]`;
    switch (n.type) {
      case 'Identifier':
        if (locals.has(n.name)) return locals.get(n.name);
        if (GLOBALS.has(n.name)) return `G:${n.name}`;
        if (known.has(n.name)) return `H:${known.get(n.name)}`;
        bad = true; return '?';
      case 'Literal': return `L:${n.regex ? n.raw : `${typeof n.value}:${String(n.value)}`}`;
      case 'ThisExpression': case 'Super': case 'AwaitExpression': case 'YieldExpression': case 'MetaProperty': bad = true; return 'X';
      case 'MemberExpression': return `M(${ser(n.object)},${n.computed ? ser(n.property) : `.${n.property.name}`},${n.optional ? '?' : ''})`;
      case 'Property': return `P(${n.computed ? ser(n.key) : (n.key.name ?? n.key.value)},${ser(n.value)},${n.kind})`;
      case 'AssignmentPattern': return noDefault ? ser(n.left) : `D(${ser(n.left)},${ser(n.right)})`;
      case 'TemplateElement': return `T:${n.value.cooked}`;
      default: {
        const extra = [n.operator, n.kind, n.prefix, n.optional].filter((x) => x !== undefined && x !== false).join('');
        return `${n.type}${extra}(${(VisitorKeys[n.type] || []).map((k) => ser(n[k])).join(',')})`;
      }
    }
  };
  // `x => expr` and `function (x) { return expr; }` are the same function.
  const only = fn.body.type === 'BlockStatement' && fn.body.body.length === 1 && fn.body.body[0];
  const body = ser(only && only.type === 'ReturnStatement' && only.argument ? only.argument : fn.body);
  const result = {
    key: `(${fn.params.map((p) => ser(p)).join(',')})=>${body}`,
    loose: `(${fn.params.map((p) => ser(p, true)).join(',')})=>${body}`,
    defaults: fn.params.map((p) => (p.type === 'AssignmentPattern' ? ser(p.right) : null)),
  };
  return bad ? null : result;
}

// Top-level named helpers: function declarations and single `const name = arrow`.
function helpersOf(ast) {
  const out = [];
  for (const top of ast.body) {
    const exported = top.type === 'ExportNamedDeclaration';
    const node = exported ? top.declaration : top;
    if (node?.type === 'FunctionDeclaration') out.push({ name: node.id.name, fn: node, exported });
    else if (node?.type === 'VariableDeclaration' && node.kind === 'const' && node.declarations.length === 1) {
      const d = node.declarations[0];
      if (d.id.type === 'Identifier' && /FunctionExpression$/.test(d.init?.type || '')) out.push({ name: d.id.name, fn: d.init, exported });
    }
  }
  return out;
}

const shared = new Map();
const sharedLoose = new Map();
for (const home of HOMES) {
  const { ast } = parse(home);
  const known = new Map();
  for (let pass = 0; pass < 2; pass++) {
    for (const h of helpersOf(ast).filter((x) => x.exported)) {
      const info = fingerprint(h.fn, known);
      if (!info) continue;
      known.set(h.name, h.name);
      const entry = { name: h.name, home, info };
      if (!shared.has(info.key)) shared.set(info.key, entry);
      if (!sharedLoose.has(info.loose)) sharedLoose.set(info.loose, entry);
    }
  }
}
const spelled = new Map();
for (const [name, source, rule = {}] of SPELLINGS) {
  const to = [...shared.values()].find((c) => c.name === name);
  if (!to) throw new Error(`no shared helper called ${name}`);
  const fn = espree.parse(`const _ = ${source};`, PARSE).body[0].declarations[0].init;
  spelled.set(fingerprint(fn, new Map()).key, { to, rule });
}

const literal = (a) => a && (a.type === 'Literal' || (a.type === 'UnaryExpression' && a.argument.type === 'Literal')
  || (a.type === 'Identifier' && (a.name === 'Infinity' || a.name === 'NaN')));

function onlyTested(node, parents) {
  for (let n = node, p = parents.get(n); p; n = p, p = parents.get(p)) {
    if (/^(IfStatement|WhileStatement|ConditionalExpression|ForStatement)$/.test(p.type) && p.test === n) return true;
    if (p.type === 'UnaryExpression' && p.operator === '!') return true;
    if (p.type !== 'LogicalExpression' || p.operator === '??') return false;
  }
  return false;
}

export function findCopies(file) {
  const { ast, scopes } = parse(file);
  if (!ast.body.some((n) => /^(Import|Export)/.test(n.type))) return [];
  const moduleScope = scopes.globalScope.childScopes[0] || scopes.globalScope;
  const parents = new Map();
  walk(ast, (n, p) => parents.set(n, p));
  const known = new Map();
  for (const n of ast.body) {
    if (n.type !== 'ImportDeclaration') continue;
    const target = path.posix.normalize(path.posix.join(path.posix.dirname(file), n.source.value));
    if (!HOMES.includes(target)) continue;
    for (const s of n.specifiers) if (s.type === 'ImportSpecifier') known.set(s.local.name, s.imported.name);
  }
  const copies = new Map();
  for (let pass = 0; pass < 3; pass++) {
    for (const h of helpersOf(ast)) {
      if (copies.has(h.name) || h.exported) continue;
      const info = fingerprint(h.fn, known);
      const variable = info && moduleScope.set.get(h.name);
      if (!variable || variable.defs.length !== 1) continue;
      const refs = variable.references.filter((r) => !r.init && r.identifier.range[0] !== h.fn.id?.range[0]);
      if (refs.some((r) => r.isWrite())) continue;
      const calls = refs.map((r) => ({ id: r.identifier, call: parents.get(r.identifier) }));
      const called = calls.every(({ id, call }) => call?.type === 'CallExpression' && call.callee === id && !call.arguments.some((a) => a.type === 'SpreadElement'));
      let to = shared.get(info.key);
      if (!to && spelled.has(info.key)) {
        const { to: target, rule } = spelled.get(info.key);
        if ((rule.arity === undefined || (called && calls.every(({ call }) => call.arguments.length === rule.arity)))
          && (!rule.truthy || (called && calls.every(({ call }) => onlyTested(call, parents))))) to = target;
      }
      if (!to) {
        // Same body, different default: a copy when every call spells the argument out.
        const near = sharedLoose.get(info.loose);
        if (near && near.info.defaults.length === info.defaults.length && called) {
          const differ = info.defaults.map((d, i) => (d === near.info.defaults[i] ? -1 : i)).filter((i) => i >= 0);
          if (calls.every(({ call }) => differ.every((i) => literal(call.arguments[i])))) to = near;
        }
      }
      if (!to) continue;
      copies.set(h.name, { file, line: h.fn.loc.start.line, name: h.name, use: to.name, home: to.home });
      known.set(h.name, to.name);
    }
  }
  return [...copies.values()];
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const files = execFileSync('git', ['ls-files', '-z', '--', 'src'], { cwd: root, maxBuffer: 1 << 28 }).toString('utf8')
    .split('\0').filter((f) => /\.m?js$/.test(f) && !/\.generated\.js$|vendor\//.test(f) && !HOMES.includes(f));
  const found = [];
  for (const file of files) {
    try { found.push(...findCopies(file)); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  for (const c of found) console.log(`${c.file}:${c.line} ${c.name}() is a copy of ${c.use}() — import it from ${c.home}`);
  if (found.length) { console.log(`${found.length} copied helper(s).`); process.exit(1); }
  console.log(`check-helper-copies: ${files.length} files, no copies of shared helpers.`);
}
