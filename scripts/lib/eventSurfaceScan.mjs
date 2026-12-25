// Pure source scanning for the event-surface census, split out of
// eventSurfaceCensus.mjs so unit tests can import these helpers without booting
// the production worker or scanning the whole tree at module load (that boot
// needs multiple GB and OOMs under the test job cap). The census imports and
// re-exports these, passing its const-resolved classifier where it needs one.

import { readFileSync, statSync } from 'node:fs';
import { dirname, resolve, extname } from 'node:path';
import { parse } from '@babel/parser';
import traverseModule from '@babel/traverse';
import { PRODUCTION_INIT_ORDER, getSystemCapability, isNodeSafeSystemId } from '../../src/runtime/authoritativeSystemManifest.js';

const traverse = traverseModule.default || traverseModule;

function visit(node, fn) {
  if (!node || typeof node !== 'object') return;
  if (node.type) fn(node);
  for (const [key, value] of Object.entries(node)) {
    if (key === 'loc' || key === 'comments' || key === 'tokens') continue;
    if (Array.isArray(value)) { for (const child of value) visit(child, fn); }
    else if (value && typeof value === 'object') visit(value, fn);
  }
}

export function resolveSpecifier(spec, fromFile) {
  if (!spec.startsWith('.')) return null;
  let base = resolve(dirname(fromFile), spec);
  const candidates = extname(base) ? [base] : [`${base}.js`, `${base}.mjs`, `${base}/index.js`, `${base}/index.mjs`];
  for (const c of candidates) {
    try { if (statSync(c).isFile()) return c; } catch (_) {}
  }
  return null;
}

// Read the registration owner, not a feature-directory/name convention. Follow
// the registered export through factory/local-object indirection, retaining
// ranges so a module may still contain a separate simulation factory.
export function registeredPresentationRanges(registryFile, {
  readSource = (file) => readFileSync(file, 'utf8'), resolveModule = resolveSpecifier,
  needsRanges = () => true,
  isPresentationId = id => PRODUCTION_INIT_ORDER.includes(id) && (!isNodeSafeSystemId(id)
    || getSystemCapability(id).phase === 'platform' || getSystemCapability(id).domGuarded === true),
} = {}) {
  const modules = new Map(), ranges = new Map(), seen = new Set();
  function moduleOf(file) {
    if (modules.has(file)) return modules.get(file);
    const ast = parse(readSource(file), { sourceType: 'module' });
    const imports = new Map(), defs = new Map();
    for (const statement of ast.program.body) {
      if (statement.type === 'ImportDeclaration') {
        const target = resolveModule(statement.source.value, file);
        for (const spec of statement.specifiers) {
          if (spec.type === 'ImportSpecifier') imports.set(spec.local.name,
            { file: target, name: spec.imported.name });
        }
      }
      const node = statement.type === 'ExportNamedDeclaration' ? statement.declaration : statement;
      if (node?.type === 'FunctionDeclaration') defs.set(node.id.name, node);
      if (node?.type === 'VariableDeclaration') {
        for (const decl of node.declarations) if (decl.id.type === 'Identifier') defs.set(decl.id.name, decl.init);
      }
    }
    // A page-only factory already belongs to the page in its entirety.
    // Preserve its import links, but don't scope-walk or retain its syntax tree.
    if (file !== registryFile && !needsRanges(file)) {
      const result = { imports, defs: new Map() };
      modules.set(file, result);
      return result;
    }
    const references = new Map();
    traverse(ast, { ReferencedIdentifier(path) {
      const binding = path.scope.getBinding(path.node.name);
      if (binding?.scope.path.isProgram() && defs.has(path.node.name)) references.set(path.node, path.node.name);
    } });
    const result = { ast, imports, defs, references };
    modules.set(file, result);
    return result;
  }
  function include(file, name, followImport = false) {
    const key = `${file}:${name}`;
    if (seen.has(key)) return;
    seen.add(key);
    const mod = moduleOf(file), imported = mod.imports.get(name), node = mod.defs.get(name);
    if (followImport && imported?.file) return include(imported.file, imported.name, true);
    if (!node) return;
    if (!ranges.has(file)) ranges.set(file, []);
    ranges.get(file).push([node.start, node.end]);
    // Local helper functions/objects share this registered owner. Imported
    // utilities remain shared; their entire module is never reclassified.
    visit(node, child => { if (mod.references.has(child)) include(file, mod.references.get(child)); });
  }
  const registry = moduleOf(registryFile);
  visit(registry.ast.program, node => {
    if (node.type !== 'ArrayExpression' || node.elements.length !== 2) return;
    const [id, value] = node.elements;
    if (id?.type !== 'StringLiteral' || !isPresentationId(id.value)) return;
    visit(value, child => { if (child.type === 'Identifier') include(registryFile, child.name, true); });
  });
  return ranges;
}

export const busReceiver = recv => /(^|[._])bus$/i.test(recv) || /(^|\.)(eventBus|events)$/i.test(recv);

// Literal-only argument classification: quoted strings and expression-free
// templates. The census passes its const-resolving classifier instead.
export function classifyLiteralArg(arg) {
  const quoted = arg.match(/^(['"])(.*?)\1$/s);
  if (quoted) return { kind: 'literal', types: [quoted[2]] };
  if (arg.startsWith('`') && arg.endsWith('`') && !arg.includes('${')) {
    return { kind: 'literal', types: [arg.slice(1, -1)] };
  }
  return { kind: 'expr', types: [] };
}

// Bind only local, lexically resolved parameter relays into a bus emit/queue.
// This covers renamed/nested UI helpers without declaring every string passed
// to an arbitrary method to be a transport interface.
export function scanLocalEventHelpers(src, classify = classifyLiteralArg) {
  const ast = parse(src, { sourceType: 'module' });
  const calls = [], functions = new Map();
  traverse(ast, {
    Function(path) { functions.set(path.node, { path, roles: new Map() }); },
    'CallExpression|OptionalCallExpression'(path) { calls.push(path); },
  });
  const memberName = node => !node.computed && node.property?.name;
  function target(path) {
    const callee = path.node.callee;
    let binding;
    if (callee.type === 'Identifier') {
      const resolved = path.scope.getBinding(callee.name);
      if (!resolved?.constant) return null;
      binding = resolved.path;
    }
    else if (callee.type === 'MemberExpression' || callee.type === 'OptionalMemberExpression') {
      let object;
      if (callee.object.type === 'ThisExpression') {
        // A normal nested function has its own `this`; arrows inherit it.
        const owner = path.findParent(p => p.isFunction() && !p.isArrowFunctionExpression());
        if (owner?.isObjectMethod() || owner?.parentPath?.isObjectProperty()) object = owner.parentPath;
        if (object?.isObjectProperty()) object = object.parentPath;
      } else if (callee.object.type === 'Identifier') {
        const decl = path.scope.getBinding(callee.object.name)?.path;
        if (decl?.isVariableDeclarator()) object = decl.get('init');
      }
      if (!object?.isObjectExpression()) return null;
      const prop = object.get('properties').find(p => !p.node.computed && p.node.key?.name === memberName(callee));
      if (prop?.isObjectMethod()) return functions.get(prop.node);
      if (prop?.isObjectProperty()) return functions.get(prop.node.value);
      return null;
    }
    if (binding?.isVariableDeclarator()) binding = binding.get('init');
    return binding && functions.get(binding.node);
  }
  function parameter(path, arg) {
    if (arg?.type !== 'Identifier') return null;
    const binding = path.scope.getBinding(arg.name);
    if (binding?.kind !== 'param' || !binding.constant) return null;
    const owner = binding.path.findParent(p => p.isFunction());
    const index = owner?.node.params.indexOf(binding.path.node);
    return index >= 0 ? { owner: functions.get(owner.node), index } : null;
  }
  const addRole = (fn, index, verbs) => {
    if (!fn.roles.has(index)) fn.roles.set(index, new Set());
    const role = fn.roles.get(index), before = role.size;
    for (const verb of verbs) role.add(verb);
    return role.size !== before;
  };
  for (const path of calls) {
    const callee = path.node.callee, verb = memberName(callee);
    if (!['emit', 'queue'].includes(verb) || !busReceiver(src.slice(callee.object.start, callee.object.end))) continue;
    const param = parameter(path, path.node.arguments[0]);
    if (param) addRole(param.owner, param.index, [verb]);
  }
  let changed;
  do {
    changed = false;
    for (const path of calls) {
      const fn = target(path);
      for (const [index, verbs] of fn?.roles || []) {
        const param = parameter(path, path.node.arguments[index]);
        if (param) changed = addRole(param.owner, param.index, verbs) || changed;
      }
    }
  } while (changed);
  const hits = [];
  for (const path of calls) {
    const fn = target(path);
    for (const [index, verbs] of fn?.roles || []) {
      const node = path.node.arguments[index];
      if (!node) continue;
      if (node.type === 'Identifier' && path.scope.getBinding(node.name)?.kind === 'param') continue;
      const arg = classify(src.slice(node.start, node.end));
      if (arg.kind !== 'literal') continue;
      for (const verb of verbs) for (const type of arg.types) hits.push({
        recv: 'bus', verb, type, kind: 'literal', line: path.node.loc.start.line, offset: path.node.start,
      });
    }
  }
  return hits;
}

// ---- payloads that cannot survive the worker lane ---------------------------------------------
// The simulation gets a flattened COPY of a page emit. It can never write a reply onto the page's
// object, and a function anywhere in the payload rejects the whole emit. Both work on one shared
// bus, which is why tests alone never see them.
const REPLY_NAMES = /^(result|quote|reply|response|answer|handled|accepted|refused|ok)$/;

function objectLiterals(node) {
  if (node?.type === 'ObjectExpression') return [node];
  if (node?.type === 'ConditionalExpression') return [...objectLiterals(node.consequent), ...objectLiterals(node.alternate)];
  if (node?.type === 'LogicalExpression') return [...objectLiterals(node.left), ...objectLiterals(node.right)];
  if (node?.type === 'CallExpression' && node.callee.object?.name === 'Object') return objectLiterals(node.arguments[0]);
  return [];
}

const placeholder = node => node?.type === 'NullLiteral' || (node?.type === 'BooleanLiteral' && !node.value)
  || (node?.type === 'Identifier' && node.name === 'undefined')
  || (node?.type === 'ArrayExpression' && !node.elements.length)
  || (node?.type === 'ObjectExpression' && !node.properties.length);

const propName = node => (node.computed ? null : node.key?.name ?? node.key?.value ?? null);
const isFunctionProp = node => node.type === 'ObjectMethod' || /FunctionExpression$/.test(node.value?.type || '');

// Each hit: the emit, the properties read back off its payload that only a listener could have
// written, and the payload members that are functions.
export function scanEventPayloads(src, classify = classifyLiteralArg) {
  const ast = parse(src, { sourceType: 'module' });
  const hits = [];
  traverse(ast, {
    'CallExpression|OptionalCallExpression'(path) {
      const { callee, arguments: args } = path.node;
      if (!/MemberExpression$/.test(callee.type) || !['emit', 'queue'].includes(callee.property?.name)) return;
      if (!busReceiver(src.slice(callee.object.start, callee.object.end)) || !args[1]) return;
      const fnScope = path.getFunctionParent()?.node || ast.program;
      const readLater = ref => ref.node.start >= path.node.end && ref.node.end <= fnScope.end;
      const replies = new Set(), functions = new Set();
      const literals = [];
      if (args[1].type === 'Identifier') {
        const binding = path.scope.getBinding(args[1].name);
        if (binding?.path.isVariableDeclarator()) literals.push(...objectLiterals(binding.path.node.init));
        const initial = new Map();   // name -> still a placeholder
        let open = false;
        for (const prop of literals.flatMap(node => node.properties)) {
          if (prop.type === 'SpreadElement') open = true;
          else if (propName(prop) != null) initial.set(propName(prop), placeholder(prop.value));
        }
        const read = [];
        for (const ref of binding?.referencePaths || []) {
          const parent = ref.parentPath;
          if (parent.isMemberExpression?.() || parent.isOptionalMemberExpression?.()) {
            if (parent.node.object !== ref.node || parent.node.computed) continue;
            const name = parent.node.property.name;
            const written = parent.parentPath.isAssignmentExpression() && parent.parentPath.node.left === parent.node;
            if (written && ref.node.start < path.node.start) initial.set(name, placeholder(parent.parentPath.node.right));
            else if (!written && readLater(ref)) read.push(name);
          } else if (parent.isVariableDeclarator() && parent.node.id.type === 'ObjectPattern' && readLater(ref)) {
            read.push(...parent.node.id.properties.map(propName).filter(Boolean));
          }
        }
        for (const name of read) {
          // Without a literal to compare against, only reply-shaped names count.
          const answer = literals.length ? initial.get(name) ?? !open : REPLY_NAMES.test(name);
          if (answer) replies.add(name);
        }
      } else {
        literals.push(...objectLiterals(args[1]));
        // `emit(type, { out })` followed by reading `out`: the same reply through a container.
        // Only an empty container can be filled; a primitive or null is simply copied.
        for (const prop of literals.flatMap(node => node.properties)) {
          if (prop.type !== 'ObjectProperty' || prop.value.type !== 'Identifier') continue;
          const binding = path.scope.getBinding(prop.value.name);
          const init = binding?.path.isVariableDeclarator() ? binding.path.node.init : null;
          if (init && /^(Array|Object)Expression$/.test(init.type) && placeholder(init)
              && binding.referencePaths.some(readLater)) replies.add(propName(prop));
        }
      }
      for (const prop of literals.flatMap(node => node.properties)) {
        if (prop.type !== 'SpreadElement' && isFunctionProp(prop)) functions.add(propName(prop));
      }
      if (!replies.size && !functions.size) return;
      const top = path.find(p => p.parentPath?.isProgram() || p.parentPath?.isExportNamedDeclaration());
      const owner = top?.node.id?.name || top?.node.declarations?.[0]?.id?.name || null;
      const arg = src.slice(args[0].start, args[0].end);
      const type = classify(arg);
      hits.push({ arg, types: type.kind === 'literal' ? type.types : null, owner,
        line: path.node.loc.start.line, offset: path.node.start,
        replies: [...replies], functions: [...functions] });
    },
  });
  return hits;
}
