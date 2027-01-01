// Pure source scanning for the event-surface census, split out of
// eventSurfaceCensus.mjs so unit tests can import these helpers without booting
// the production worker or scanning the whole tree at module load (that boot
// needs multiple GB and OOMs under the test job cap). The census imports and
// re-exports these, passing its const-resolved classifier where it needs one.

import { readFileSync, statSync } from 'node:fs';
import { posix, dirname, resolve, extname } from 'node:path';
import { parse } from '@babel/parser';
import traverseModule from '@babel/traverse';
import { PRODUCTION_INIT_ORDER, getSystemCapability, isNodeSafeSystemId } from '../../src/runtime/authoritativeSystemManifest.js';

const traverse = traverseModule.default || traverseModule;

function visit(node, fn, scope) {
  if (!node?.type) return;
  const inner = fn(node, scope) ?? scope;
  for (const key in node) {
    const value = node[key];
    if (Array.isArray(value)) { for (const child of value) visit(child, fn, inner); }
    else if (value?.type) visit(value, fn, inner);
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

// Only names passed through a local bus parameter are relays. Record their lexical
// owners in one syntax walk. A full Babel scope crawl also binds every unrelated
// mesh, callback and expression in the renderer on every 'where' query.
export function scanLocalEventHelpers(src, classify = classifyLiteralArg, { subscriptions = false } = {}) {
  const functions = new Map(), calls = [], writes = [];
  const ast = parse(src, { sourceType: 'module', attachComment: false });
  visit(ast, (node, frame) => {
    const { locals, owner, object, receiver } = frame;
    if (subscriptions && node.type === 'ForOfStatement') return { ...frame, locals: Object.create(locals), loop: node };
    if (node.type === 'VariableDeclarator' && node.id.name) {
      const list = frame.loop?.left.declarations?.[0] === node && frame.loop.right.elements;
      locals[node.id.name] = { value: node.init, list };
    }
    if (node.type === 'FunctionDeclaration' && node.id) locals[node.id.name] = { value: node };
    if (node.type === 'AssignmentExpression' || node.type === 'UpdateExpression') {
      const target = node.left ?? node.argument;
      if (target.type === 'Identifier') writes.push([locals, target.name]);
    }
    // The lookup includes class receipt methods. The worker census tracks the
    // established object/function routes, not every class's public receipts.
    if (node.type === 'ObjectExpression' || (subscriptions && node.type === 'ClassBody')) return { ...frame, object: node };
    if (node.params) {
      const nested = Object.create(locals);
      const fn = { roles: new Map() };
      functions.set(node, fn);
      node.params.forEach((param, index) => {
        const name = param.name ?? param.left?.name;
        if (name) nested[name] = { owner: fn, index };
        // E.g. worldClock._popup({ event, payload }). Follow the event field
        // alone; other strings in the same object are not message names.
        for (const prop of param.properties || []) {
          const local = prop.value?.name ?? prop.value?.left?.name;
          if (local && !prop.computed) nested[local] = { owner: fn, index, key: prop.key.name ?? prop.key.value };
        }
      });
      const self = node.type === 'ArrowFunctionExpression' ? receiver
        : node.type === 'ObjectMethod' || node.type === 'ClassMethod' || frame.property === node ? object : null;
      return { locals: nested, owner: fn, receiver: self };
    }
    if (node.type === 'ObjectProperty') return { ...frame, property: node.value };
    if (node.type === 'BlockStatement') return { ...frame, locals: Object.create(locals) };
    if (subscriptions && node.type === 'ReturnStatement' && node.argument?.type === 'ObjectExpression' && owner) {
      owner.returned = { object: node.argument, locals };
    }
    if (node.type === 'CallExpression' || node.type === 'OptionalCallExpression') {
      calls.push({ node, locals, receiver });
    }
  }, { locals: Object.create(null) });
  for (const [locals, name] of writes) if (locals[name]) locals[name].changed = true;

  const binding = (locals, name) => locals[name]?.changed ? null : locals[name];
  const memberName = node => !node.computed && node.property?.name;
  function target({ node: { callee }, locals, receiver }) {
    if (callee.type === 'Identifier') return binding(locals, callee.name)?.value;
    if (!memberName(callee)) return;
    let object = callee.object.type === 'ThisExpression' ? receiver : binding(locals, callee.object.name)?.value;
    // A local factory can return a named method, e.g. the renderer lifecycle's onBus.
    if (subscriptions && object?.type === 'CallExpression') {
      const factory = binding(locals, object.callee.name)?.value;
      const returned = functions.get(factory)?.returned;
      if (!returned) return;
      ({ object, locals } = returned);
    }
    const members = object?.type === 'ObjectExpression' ? object.properties : object?.type === 'ClassBody' ? object.body : [];
    const prop = members.find(p => !p.computed && p.key?.name === memberName(callee));
    if (prop?.type === 'ObjectMethod' || prop?.type === 'ClassMethod') return prop;
    return subscriptions && prop?.value?.type === 'Identifier' ? binding(locals, prop.value.name)?.value : prop?.value;
  }
  function argument(node, param) {
    const arg = node.arguments[param.index];
    if (param.key == null) return arg;
    return arg?.properties?.find(p => !p.computed && (p.key?.name ?? p.key?.value) === param.key)?.value;
  }
  const addRole = (param, verbs) => {
    const { roles } = param.owner;
    if (!roles.has(param)) roles.set(param, new Set());
    const role = roles.get(param), before = role.size;
    for (const verb of verbs) role.add(verb);
    return role.size !== before;
  };
  const relays = [], hits = [];
  function record(node, arg, verbs) {
    if (!arg) return;
    const typed = classify(src.slice(arg.start, arg.end));
    if (typed.kind !== 'literal') return;
    for (const verb of verbs) for (const type of typed.types) hits.push({
      recv: 'bus', verb, type, kind: 'literal', line: node.loc.start.line, offset: node.start,
    });
  }
  for (const call of calls) {
    const { node, locals } = call, { callee, arguments: args } = node;
    if (!args.length) continue;
    const verb = memberName(callee);
    if ((verb === 'emit' || verb === 'queue' || (subscriptions && (verb === 'on' || verb === 'once')))
        && busReceiver(src.slice(callee.object.start, callee.object.end))) {
      const param = args[0].type === 'Identifier' && binding(locals, args[0].name);
      if (param?.owner) addRole(param, [verb]);
      else if (param?.list) for (const entry of param.list) record(node, entry, [verb]);
    } else {
      const fn = target(call);
      const targets = subscriptions && fn?.type === 'ConditionalExpression' ? [fn.consequent, fn.alternate] : [fn];
      for (const candidate of targets) if (functions.has(candidate)) relays.push({ ...call, fn: functions.get(candidate) });
    }
  }
  let changed;
  do {
    changed = false;
    for (const { fn, node, locals } of relays) {
      for (const [slot, verbs] of fn.roles) {
        const arg = argument(node, slot);
        const param = arg?.type === 'Identifier' && binding(locals, arg.name);
        if (param?.owner) changed = addRole(param, verbs) || changed;
      }
    }
  } while (changed);
  for (const { fn, node, locals } of relays) for (const [slot, verbs] of fn.roles) {
    const arg = argument(node, slot);
    const value = arg?.type === 'Identifier' && binding(locals, arg.name);
    if (value?.list) for (const entry of value.list) record(node, entry, verbs);
    else if (!value?.owner) record(node, arg, verbs);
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

// call sites: receiver.bus.(on|once|emit|queue)('type' | `tpl` | expr)
const CALL_RE = /(?<![\w$])([A-Za-z_$][\w$.[\]]*)\s*\??\.\s*(on|once|emit|queue)\s*(?:\?\.)?\s*\(\s*([^,)\n]+)/g;
export function eventCalls(src) {
  // Only try to read a receiver in files with a call, and only at the start
  // of an identifier. Retrying every suffix of a generated key is quadratic.
  return /\.\s*(?:on|once|emit|queue)\s*(?:\?\.)?\s*\(/.test(src) ? src.matchAll(CALL_RE) : [];
}
// per-system wrapper subscriptions: receiver._listen('type' | IDENT.PROP | expr).
// Stage-9 remediation: systems subscribe through a `this._listen(event, fn)`
// helper that delegates to this.bus.on — the literal scan above sees the
// wrapper, never the subscription. A `._listen(` call counts as a subscription
// only when the file either defines a `_listen` whose body window references
// the bus, or does not define `_listen` at all (inherited helper — same bus
// convention across the codebase).
const LISTEN_RE = /([A-Za-z_$][\w$.[\]]*)\s*\.\s*_listen\s*\(\s*([^,)\n]+)/g;
const LISTEN_DEF_RE = /_listen\s*\(\s*[^)]*\)\s*\{/;
// bare alias calls: on('type' / emit('type' — counted only when the file
// defines a local alias for that verb whose body touches a bus
// (`const on = (e,f) => bus.on(e,f)` / `function on(e,f){ ...bus.on... }`).
const ALIAS_RE = /(?:const|let|var)\s+(on|once|emit|queue)\s*=|function\s+(on|once|emit|queue)\s*\([^)]*\)\s*\{/g;
const BARE_CALL_RE = /(^|[^\w$.])(on|once|emit|queue)\s*\(\s*([^,)\n]+)/g;

// ---------------------------------------------------------------------------
// Const-resolution prepass. Enum-argged call sites
// (`_listen(CAREER_LADDER_EVENTS.ACCEPT, ...)`,
// `emit(bus, SOME_EVENT, ...)`) carry `IDENT.PROP` or `IDENT` expressions whose
// literal lives in a const declaration anywhere under src/. Two maps:
//   const NAME = 'type'                       → constString(NAME)
//   const NAME = { KEY: 'type', ... }         → constObject(NAME.KEY)
//   const NAME = Object.freeze({ KEY: ... })  → same
// Prepass runs over every src file before any call-site scan so import edges
// are not needed (enum maps are resolved globally by name).
// ---------------------------------------------------------------------------
const CONST_STR_RE = /(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*['"]([^'"]+)['"]\s*;/g;
const CONST_OBJ_RE = /(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:Object\.freeze\s*\(\s*)?\{/g;
const OBJ_ENTRY_RE = /([A-Za-z_$][\w$]*)\s*:\s*['"]([^'"]+)['"]/g;

export function createEventScanner() {
  const constStrings = new Map(); // NAME -> 'type'
  const constObjects = new Map(); // NAME -> Map(KEY -> 'type')

  function collectConsts(src) {
    CONST_STR_RE.lastIndex = 0;
    let m;
    while ((m = CONST_STR_RE.exec(src))) {
      if (!constStrings.has(m[1])) constStrings.set(m[1], m[2]);
    }
    CONST_OBJ_RE.lastIndex = 0;
    while ((m = CONST_OBJ_RE.exec(src))) {
      // The object body runs to the first closing brace at column-start-ish
      // depth 0 — enum maps are flat KEY:'value' tables, so a nested '{' or '}'
      // inside the slice marks a non-enum decl and the whole decl is skipped.
      const open = CONST_OBJ_RE.lastIndex;
      const close = src.indexOf('}', open);
      if (close < 0) continue;
      const body = src.slice(open, close);
      if (/[{}]/.test(body)) continue;
      let table = constObjects.get(m[1]);
      if (!table) { table = new Map(); constObjects.set(m[1], table); }
      OBJ_ENTRY_RE.lastIndex = 0;
      let e;
      while ((e = OBJ_ENTRY_RE.exec(body))) {
        if (!table.has(e[1])) table.set(e[1], e[2]);
      }
    }
  }

  function resolveExprArg(a) {
    // IDENT.PROP — enum map member access.
    let m = /^([A-Za-z_$][\w$]*)\.([A-Za-z_$][\w$]*)$/.exec(a);
    if (m) {
      const table = constObjects.get(m[1]);
      const v = table && table.get(m[2]);
      if (typeof v === 'string' && v.length) return { kind: 'literal', types: [v] };
    }
    // IDENT — whole-const string. Only counts when the resolved value is
    // event-shaped (contains ':'): a bare identifier arg is usually a runtime
    // variable, not an event-name const (`emit(name)` must not bind to
    // `let name = 'UNKNOWN STRATA'`). Enum-member access above stays liberal —
    // `IDENT.PROP` reads are deliberate enum lookups and may hold colon-less
    // event names.
    m = /^([A-Za-z_$][\w$]*)$/.exec(a);
    if (m) {
      const v = constStrings.get(m[1]);
      if (typeof v === 'string' && v.includes(':')) return { kind: 'literal', types: [v] };
    }
    // Multi-literal expr — ternary/switch emits:
    //   emit(act === 'x' ? 'a:b' : 'a:c')  →  both literals are emit candidates.
    // Require >=2 event-shaped (colon-containing) literals so a lone string
    // fragment inside an expression is never promoted to a type.
    const lits = [];
    const litRe = /'([^'\n]{2,})'|"([^"\n]{2,})"/g;
    while ((m = litRe.exec(a))) {
      const v = m[1] !== undefined ? m[1] : m[2];
      if (v.includes(':')) lits.push(v);
    }
    if (lits.length >= 2) return { kind: 'literal', types: [...new Set(lits)] };
    return { kind: 'expr', types: [a] };
  }

  function classifyArg(arg) {
    const a = arg.trim();
    if (/^['"][A-Za-z0-9_:.*-]+['"]$/.test(a)) return { kind: 'literal', types: [a.slice(1, -1)] };
    if (/^`[^`]*`$/.test(a)) return { kind: 'template', types: [a] };
    return resolveExprArg(a);
  }

  function scanFile(src, scanSubscriptions, forwardOnly = false) {
    const hits = [];
    const pushArgHits = (recv, verb, argSrc, line, offset) => {
      const arg = classifyArg(argSrc);
      for (const type of arg.types) {
        hits.push({ recv, verb, kind: arg.kind === 'template' ? 'template' : (arg.kind === 'expr' ? 'expr' : 'literal'), type, line, offset });
      }
    };
    let m;
    for (const m of eventCalls(src)) {
      const recv = m[1];
      const verb = m[2];
      if (!scanSubscriptions && (verb === 'on' || verb === 'once')) continue;
      const line = forwardOnly ? 0 : src.slice(0, m.index).split('\n').length;
      pushArgHits(recv, verb, m[3], line, m.index);
    }
    // `X._listen('type' | IDENT.PROP, fn)` — the per-system bus.on wrapper.
    LISTEN_DEF_RE.lastIndex = 0;
    const listens = scanSubscriptions && src.includes('_listen');
    const defMatch = listens && LISTEN_DEF_RE.exec(src);
    if (listens && (!defMatch || /\bbus\b/.test(src.slice(defMatch.index, defMatch.index + 320)))) {
      LISTEN_RE.lastIndex = 0;
      while ((m = LISTEN_RE.exec(src))) {
        const line = forwardOnly ? 0 : src.slice(0, m.index).split('\n').length;
        pushArgHits(`${m[1]}._listen`, 'on', m[2], line, m.index);
      }
    }
    // Bus-alias verbs defined in this file. An arrow assignment counts when its
    // rhs slice references `.bus` / `bus.`; a function declaration counts when a
    // window after the opening brace does.
    const aliases = new Set();
    ALIAS_RE.lastIndex = 0;
    while ((m = ALIAS_RE.exec(src))) {
      const verb = m[1] || m[2];
      if (!scanSubscriptions && (verb === 'on' || verb === 'once')) continue;
      const window = src.slice(m.index, m.index + 320);
      if (/\bbus\b/.test(window)) aliases.add(verb);
    }
    if (aliases.size) {
      BARE_CALL_RE.lastIndex = 0;
      while ((m = BARE_CALL_RE.exec(src))) {
        const verb = m[2];
        if (!aliases.has(verb)) continue;
        const line = forwardOnly ? 0 : src.slice(0, m.index).split('\n').length;
        pushArgHits(`alias:${verb}`, verb, m[3], line, m.index);
      }
    }
    if (hits.some(hit => hit.kind === 'expr' && ['emit', 'queue'].includes(hit.verb) && busReceiver(hit.recv))) {
      hits.push(...scanLocalEventHelpers(src, classifyArg));
    }
    return hits;
  }

  return { collectConsts, scanFile, classifyArg };
}

// Some subscriptions loop over a table, so no literal reaches bus.on. Those ids count as heard
// for whatever is sent; a table row alone never makes an unsent one.
function tableDispatched(source) {
  const verbs = /\bverbCueDispatchIds\(\)/.test(source) && /\.on\(id\b/.test(source);
  const specs = /\.on\(spec\.sourceEvent\b/.test(source);
  // `for (const [a, b] of Object.entries(TABLE))` subscribing either the key or the value.
  const loops = [...source.matchAll(/for\s*\(\s*const\s*\[\s*(\w+)\s*,\s*(\w+)\s*\]\s*of\s+Object\.entries\(\s*(\w+)\s*\)\s*\)[^;]{0,120}?(?:\.on|_listen)\(\s*(\w+)\s*,/g)];
  const ids = [];
  if (!verbs && !specs && !loops.length) return ids;
  const tables = new Map();
  visit(parse(source, { sourceType: 'module' }).program, node => {
    if (node.type === 'VariableDeclarator') {
      const object = node.init?.type === 'CallExpression' ? node.init.arguments[0] : node.init;
      if (object?.type === 'ObjectExpression') tables.set(node.id.name, object);
    }
    if (specs && node.type === 'ObjectExpression') {
      const value = name => node.properties.find(p => p.key?.name === name)?.value;
      const event = value('sourceEvent')?.value;
      if (value('bind')?.value === true && typeof event === 'string') ids.push(event);
    }
  });
  const owned = new Set((tables.get('VERB_CUE_OWNED_BY')?.properties || []).map(propName));
  const rows = name => {
    for (const prop of tables.get(name)?.properties || []) {
      if (prop.type === 'SpreadElement') { rows(prop.argument.name); continue; }
      const silent = prop.value?.callee?.name === 'SILENT' || prop.value?.value === 'SILENT';
      if (!owned.has(propName(prop)) && !silent) ids.push(propName(prop));
    }
  };
  if (verbs) rows('PLAYER_ACTION_CUES');
  for (const [, key, value, table, bound] of loops) {
    if (bound !== key && bound !== value) continue;
    for (const prop of tables.get(table)?.properties || []) {
      ids.push(bound === key ? propName(prop) : prop.value?.value);
    }
  }
  return ids;
}

// A system can also subscribe to whatever its line tables answer: `[TABLE].map((row) => row.on)`. The rows live in
// the files it imports, as `on: 'id'` or through a helper whose first argument is `on`.
function rowEvents(source = '') {
  const ids = [...source.matchAll(/\bon:\s*'([\w.-]+:[\w:.-]+)'/g)].map(hit => hit[1]);
  for (const [, helper] of source.matchAll(/const\s+(\w+)\s*=\s*\(on\b/g)) {
    for (const [, id] of source.matchAll(new RegExp(`\\b${helper}\\(\\s*'([^']+)'`, 'g'))) ids.push(id);
  }
  return ids;
}

// The system manifest owns realm membership. The page also exposes worker systems
// through createLaneSystemFacade. Helpers have no such proxy.
export function deadConnections(sources, declarations) {
  const registry = { page: new Set(), worker: new Set() };
  const helpers = { page: new Set(), worker: new Set() };
  const bindings = new Map();
  for (const { id, registryName, aliases, lane, binding } of declarations) {
    const realm = lane === 'worker' ? 'worker' : 'page';
    for (const name of [id, registryName, ...aliases || []]) {
      registry.page.add(name);
      registry[realm].add(name);
    }
    if (binding?.module) bindings.set(posix.join('src/sim', binding.module), realm);
  }
  const scanner = createEventScanner();
  const files = new Map();
  const imports = new Map();
  const dispatched = new Map();
  const direct = new Set();
  const built = new Map();
  for (const [file, source] of sources) {
    if (/^src\/(?:testing\/|sim\/runtime\/simRehearsal\.js)/.test(file)) continue;
    const src = source.replace(/\/\*[\s\S]*?\*\/|(?:^|\s)\/\/[^\n]*/gm, '');
    files.set(file, src);
    scanner.collectConsts(src);
    for (const id of tableDispatched(source)) if (id) record(dispatched, id, file);
    const edges = [];
    for (const [, spec] of src.matchAll(/(?:import|export)\s*(?:\(\s*|[^'";]*?\s+from\s+)?['"](\.[^'"]+)['"]/g)) {
      edges.push(posix.join(posix.dirname(file), spec));
    }
    imports.set(file, edges);
  }
  for (const [file, src] of files) {
    if (!/\.map\(\(?(\w+)\)?\s*=>\s*\1\.on\)/.test(src)) continue;
    for (const dep of imports.get(file)) for (const id of rowEvents(files.get(dep))) record(dispatched, id, file);
  }
  const worker = new Set();
  function follow(file) {
    if (worker.has(file) || bindings.get(file) === 'page') return;
    worker.add(file);
    for (const dep of imports.get(file) || []) follow(dep);
  }
  follow('src/runtime/laneSimulationService.js');
  for (const [file, realm] of bindings) if (realm === 'worker') follow(file);

  const sent = new Map(), heard = new Map(), reads = new Map(), prefixes = new Map();
  const realmOf = file => {
    const page = /^src\/(?:ui|render|audio|presentation)\/|^src\/main\.js$/.test(file);
    return bindings.get(file) || (!page && (worker.has(file) || /^src\/(?:systems|sim|ai|combat)\//.test(file)) ? 'worker' : 'page');
  };
  function record(map, key, file) {
    if (!map.has(key)) map.set(key, new Set());
    map.get(key).add(file);
  }
  for (const [file, src] of files) {
    const realm = realmOf(file);
    for (const hit of scanner.scanFile(src, true, true)) {
      if (!(busReceiver(hit.recv) || /(^alias:|\._listen$)/.test(hit.recv))) continue;
      if (hit.kind !== 'literal' || !/^[\w:.*-]+$/.test(hit.type)) continue;
      record(['on', 'once'].includes(hit.verb) ? heard : sent, hit.type, file);
    }
    // A named wrapper may relay its event parameter to the bus under any name.
    for (const [, wrapper] of src.matchAll(/function\s+(\w+)\s*\(\s*(\w+)\s*,[^)]*\)\s*\{[^{}]{0,180}?\bbus\.(?:on|once)\(\2\s*,/g)) {
      for (const [, type] of src.matchAll(new RegExp('\\b' + wrapper + '\\s*\\(\\s*[\\x22\\x27]([\\w:.-]+)[\\x22\\x27]', 'g'))) record(heard, type, file);
    }
    // Local subscription wrappers also take the event after a binding or bus.
    for (const [, type] of src.matchAll(/(?:^|[^\w$])(?:onBus|_?subscribe|listen|on|once|_on)\s*\(\s*(?:[\w$.]+\s*,\s*)?['"\x60]([\w.-]+:[\w:.-]+)['"\x60]/g)) {
      record(heard, type, file);
    }
    for (const [, type] of src.matchAll(/\b(?:safeEmit|emit|queue|laneBusEmit)\s*\(\s*(?:[\w$.]+\s*,\s*)?['"]([\w.-]+:[\w:.-]+)['"]/g)) {
      record(sent, type, file);
    }
    for (const [, type] of src.matchAll(/\blaneBusEmit\s*\(\s*['"]([\w.-]+:[\w:.-]+)['"]/g)) direct.add(type);
    for (const [, prefix] of src.matchAll(/\b(?:emit|queue)\s*\(\s*\x60([\w:.-]+:)\$\{[^}]+\}\x60/g)) record(prefixes, prefix, file);
    // `emit(def.key + ':resolved')` sends one name for each `key:` the same file declares.
    for (const [, suffix] of src.matchAll(/\bemit\s*\(\s*\w+\.key\s*\+\s*['"](:[\w.-]+)['"]/g)) {
      for (const [, key] of src.matchAll(/\bkey\s*:\s*['"]([\w.-]+)['"]/g)) record(built, key + suffix, file);
    }
    // Tuple tables and loops feed a variable into bus.on.
    if (/\b(?:on|once)\s*\(\s*\w+\s*,/.test(src)) {
      for (const [, type] of src.matchAll(/\[\s*['"]([\w.-]+:[\w:.-]+)['"]\s*,\s*(?:this\.|\(?\w*\)?\s*=>)/g)) record(heard, type, file);
      for (const [, , list] of src.matchAll(/for\s*\(\s*const\s+(\w+)\s+of\s+\[([^\]]+)\]\s*\)\s*\{?\s*[^;]{0,100}?\bon\(\1\s*,/g)) {
        for (const [, type] of list.matchAll(/['"]([\w.-]+:[\w:.-]+)['"]/g)) record(heard, type, file);
      }
    }
    // Receipt triggers, achievements, mission conditions and audio specs bind
    // indirectly. Action payloads and dispatch fields travel the opposite way.
    for (const [, field, type] of src.matchAll(/\b(event|sourceEvent|receiptEvent|uiEvent|emitEvent|emit)\s*:\s*['"]([\w.-]+:[\w:.-]+)['"]/g)) {
      if (field === 'event' && !file.startsWith('src/data/')) continue;
      if (field === 'sourceEvent' && (!file.startsWith('src/data/') || file.startsWith('src/data/encounters/'))) continue;
      record(field === 'event' || field === 'sourceEvent' ? heard : sent, type, file);
    }
    for (const [, member] of src.matchAll(/\bevent\s*:\s*([A-Z_]+_EVENTS\.\w+)/g)) {
      for (const type of scanner.classifyArg(member).types) if (type.includes(':')) record(sent, type, file);
    }
    for (const [, name] of src.matchAll(/\bregistry\s*\??\.\s*get\s*(?:\?\.)?\(\s*['"]([^'"]+)['"]/g)) {
      if (!registry[realm].has(name)) record(reads, realm + ' registry.' + name, file);
    }
    for (const [, name, write] of src.matchAll(/\bhelpers\s*\??\.\s*(\w+)\s*(=(?!=|>))?/g)) {
      if (write) helpers[realm].add(name);
      else record(reads, realm + ' helpers.' + name, file);
    }
    if (!/(?:Object\.assign\([^,]*\bhelpers\s*,|(?:const|let)\s+helpers\s*=\s*\{)/.test(src)) continue;
    const objects = new Map();
    function provide(obj) {
      for (const prop of obj?.properties || []) {
        if (!prop.computed && prop.key) helpers[realm].add(prop.key.name ?? prop.key.value);
      }
    }
    visit(parse(src, { sourceType: 'module' }).program, node => {
      if (node.type === 'VariableDeclarator' && node.init?.type === 'ObjectExpression') {
        objects.set(node.id.name, node.init);
        if (node.id.name === 'helpers') provide(node.init);
      }
      if (node.type === 'CallExpression' && node.callee.property?.name === 'assign'
          && (node.arguments[0]?.property?.name ?? node.arguments[0]?.name) === 'helpers') {
        for (const arg of node.arguments.slice(1)) provide(objects.get(arg.name) || arg);
      }
    });
  }
  const rows = [];
  function add(key, sites, loss) {
    rows.push({ key, files: [...sites].sort(), loss });
  }
  for (const [key, sites] of reads) {
    const [realm, name] = key.split(' helpers.');
    if (helpers[realm]?.has(name)) continue;
    for (const file of sites) add(key, [file], '1 missing provider');
  }
  for (const [type, sites] of sent) if (!heard.has(type) && !dispatched.has(type)) {
    const action = [...sites].some(f => f.startsWith('src/ui/'));
    add('unheard ' + type, sites, action ? '2 unanswered UI action' : '4 unused signal');
  }
  for (const [type, sites] of heard) {
    if (sent.has(type) || built.has(type) || prefixes.has(type.slice(0, type.lastIndexOf(':') + 1))) continue;
    const player = [...sites].some(f => /^src\/(?:ui|audio|data)\//.test(f));
    add('unsent ' + type, sites, player ? '3 missing cue or content' : '3 unreachable response');
  }
  // Table subscriptions only matter for messages actually sent. Include their locations
  // for routing without requiring every optional sound or action to have a sender.
  for (const [type, sites] of dispatched) for (const file of sites) record(heard, type, file);
  // The worker imports some presentation utilities (e.g. sandboxSetup) without installing
  // their UI hooks. Use the same owner as helpers, and require a reachable worker module.
  const inWorker = file => worker.has(file) && realmOf(file) === 'worker';
  const list = /MAIN_TO_SIM_BUS_EVENTS\s*=\s*new Set\(\[([^\]]*)\]/.exec(files.get('src/core/mainToSimEventSurface.js') || '');
  const forwarded = new Set(Array.from((list?.[1] || '').matchAll(/['"]([^'"\n]+)['"]/g), hit => hit[1]));
  for (const [type, sites] of heard) {
    if (forwarded.has(type) || direct.has(type)) continue;
    const senders = [...sent.get(type) || [], ...built.get(type) || [],
      ...prefixes.get(type.slice(0, type.lastIndexOf(':') + 1)) || []];
    if (!senders.length || senders.some(inWorker)) continue;
    for (const file of sites) {
      if (!inWorker(file)) continue;
      add('page-only ' + type, [file], '1 never reaches the worker (sent only by ' + [...new Set(senders)].sort().join(', ')
        + '; not in the forward list, see eventSurfaceCensus.mjs --forward-set), heard');
    }
  }
  return rows.sort((a, b) => a.loss.localeCompare(b.loss) || a.key.localeCompare(b.key) || a.files[0].localeCompare(b.files[0]));
}
