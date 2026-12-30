// Minimal HTML-parsing document for mounting real station screens under node --test.
// Extracted from test/next-wave-nxi-098.test.mjs: innerHTML parses into queryable nodes,
// class/attribute selectors match, and click()/dispatch() bubble through parentNode.
// installDom() swaps globalThis.document (+raf/getComputedStyle stubs); call restore() after.

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);

function decode(text) {
  return text
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&nbsp;/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

export function installDom() {
  const saved = {
    document: globalThis.document,
    raf: globalThis.requestAnimationFrame,
    caf: globalThis.cancelAnimationFrame,
    style: globalThis.getComputedStyle,
  };
  let rafId = 0;
  const doc = makeDocument();
  doc.documentElement.classList.add('sf-reduce-motion');
  globalThis.document = doc;
  globalThis.requestAnimationFrame = (fn) => {
    rafId += 1;
    return rafId;
  };
  globalThis.cancelAnimationFrame = () => {};
  globalThis.getComputedStyle = () => ({
    display: 'block',
    position: 'static',
    getPropertyValue() { return ''; },
  });
  return {
    document: doc,
    restore() {
      globalThis.document = saved.document;
      globalThis.requestAnimationFrame = saved.raf;
      globalThis.cancelAnimationFrame = saved.caf;
      globalThis.getComputedStyle = saved.style;
    },
  };
}

export function makeDocument() {
  const nodes = new Set();
  function make(tagName) {
    const node = {
      nodeType: 1,
      tagName: String(tagName || 'div').toUpperCase(),
      id: '',
      childNodes: [],
      parentNode: null,
      ownerDocument: null,
      attributes: {},
      dataset: {},
      listeners: {},
      style: {
        setProperty(name, value) { this[name] = value; },
        getPropertyValue(name) { return this[name] || ''; },
        removeProperty(name) { const was = this[name] || ''; delete this[name]; return was; },
      },
      _className: '',
      _value: '',
      get className() { return this._className; },
      set className(value) {
        this._className = String(value || '');
        this.attributes.class = this._className;
      },
      get value() { return this._value; },
      set value(v) { this._value = String(v ?? ''); this.attributes.value = this._value; },
      get disabled() { return this.hasAttribute('disabled'); },
      set disabled(v) { if (v) this.setAttribute('disabled', ''); else this.removeAttribute('disabled'); },
      get hidden() { return this.hasAttribute('hidden'); },
      set hidden(v) { if (v) this.setAttribute('hidden', ''); else this.removeAttribute('hidden'); },
      get children() { return this.childNodes.filter((child) => child.nodeType === 1); },
      get firstChild() { return this.childNodes[0] || null; },
      get firstElementChild() { return this.children[0] || null; },
      get parentElement() {
        const parent = this.parentNode;
        return parent && parent.nodeType === 1 ? parent : null;
      },
      get nextSibling() { return sibling(this, 1, false); },
      get nextElementSibling() { return sibling(this, 1, true); },
      get textContent() { return textOf(this); },
      set textContent(value) {
        this.childNodes = [];
        if (value != null && String(value) !== '') this.childNodes.push(makeText(String(value), this));
      },
      get innerHTML() { return this.childNodes.map(serialize).join(''); },
      set innerHTML(value) {
        const held = this.ownerDocument?.activeElement;
        if (held && held !== this && this.contains(held)) this.ownerDocument.activeElement = this.ownerDocument.body;
        for (const child of this.childNodes) child.parentNode = null;
        this.childNodes = [];
        parseInto(String(value ?? ''), this, 0);
      },
      get outerHTML() { return serialize(this); },
      set outerHTML(value) { replaceNode(this, String(value ?? '')); },
      classList: null,
      setAttribute(name, value) {
        const key = String(name);
        const text = String(value);
        this.attributes[key] = text;
        if (key === 'class') this._className = text;
        if (key === 'id') this.id = text;
        if (key === 'value') this._value = text;
        if (key.startsWith('data-')) {
          const prop = key.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
          this.dataset[prop] = text;
        }
      },
      getAttribute(name) { return Object.prototype.hasOwnProperty.call(this.attributes, name) ? this.attributes[name] : null; },
      hasAttribute(name) { return Object.prototype.hasOwnProperty.call(this.attributes, name); },
      removeAttribute(name) {
        delete this.attributes[name];
        if (name === 'class') this._className = '';
        if (name === 'id') this.id = '';
      },
      addEventListener(type, fn) {
        (this.listeners[type] = this.listeners[type] || []).push(fn);
      },
      removeEventListener() {},
      appendChild(child) { return this.insertBefore(child, null); },
      append(...kids) { for (const kid of kids) this.appendChild(kid); },
      prepend(...kids) { for (const kid of kids.reverse()) this.insertBefore(kid, this.childNodes[0] || null); },
      replaceChildren(...kids) {
        for (const child of [...this.childNodes]) this.removeChild(child);
        for (const kid of kids) this.appendChild(kid);
      },
      getElementsByClassName(name) { return this.querySelectorAll('.' + name); },
      insertBefore(child, ref) {
        if (child.isFragment) {
          for (const kid of [...child.childNodes]) this.insertBefore(kid, ref);
          return child;
        }
        detach(child);
        child.parentNode = this;
        child.ownerDocument = this.ownerDocument;
        const at = ref ? this.childNodes.indexOf(ref) : -1;
        if (at >= 0) this.childNodes.splice(at, 0, child);
        else this.childNodes.push(child);
        return child;
      },
      remove() { detach(this); },
      replaceWith(...kids) { replaceWithNodes(this, kids); },
      replaceChild(next, old) { if (old && old.parentNode === this) replaceWithNodes(old, [next]); return old; },
      removeChild(child) { if (child && child.parentNode === this) detach(child); return child; },
      insertAdjacentElement(where, child) {
        if (where === 'beforebegin') return this.parentNode ? this.parentNode.insertBefore(child, this) : null;
        if (where === 'afterbegin') return this.insertBefore(child, this.childNodes[0] || null);
        if (where === 'beforeend') return this.appendChild(child);
        if (where === 'afterend') return this.parentNode ? this.parentNode.insertBefore(child, this.nextSibling) : null;
        return null;
      },
      insertAdjacentHTML(where, html) {
        const holder = this.ownerDocument.createElement('div');
        holder.innerHTML = String(html ?? '');
        for (const kid of [...holder.childNodes]) this.insertAdjacentElement(where, kid);
      },
      contains(other) {
        let cursor = other;
        while (cursor) {
          if (cursor === this) return true;
          cursor = cursor.parentNode;
        }
        return false;
      },
      focus() { if (this.ownerDocument) this.ownerDocument.activeElement = this; },
      blur() { if (this.ownerDocument?.activeElement === this) this.ownerDocument.activeElement = this.ownerDocument.body; },
      scrollIntoView() {},
      getBoundingClientRect() { return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 }; },
      setPointerCapture() {},
      releasePointerCapture() {},
      click() { dispatch(this, 'click'); },
      querySelector(selector) { return this.querySelectorAll(selector)[0] || null; },
      querySelectorAll(selector) { return queryAll(this, selector, false); },
      closest(selector) {
        let cursor = this;
        while (cursor && cursor.nodeType === 1) {
          if (matchesChain(cursor, tokenize(selector), cursor)) return cursor;
          cursor = cursor.parentElement;
        }
        return null;
      },
      matches(selector) { return matchesChain(this, tokenize(selector), this); },
    };
    node.ownerDocument = null;
    node.classList = classListFor(node);
    nodes.add(node);
    return node;
  }

  function makeText(value, parent) {
    return {
      nodeType: 3,
      parentNode: parent,
      ownerDocument: parent ? parent.ownerDocument : null,
      textContent: value,
      data: value,
    };
  }

  function classListFor(node) {
    const names = () => node._className.split(/\s+/).filter(Boolean);
    return {
      add(...list) {
        const have = new Set(names());
        for (const name of list) if (name) have.add(name);
        node.className = [...have].join(' ');
      },
      remove(...list) {
        const drop = new Set(list);
        node.className = names().filter((name) => !drop.has(name)).join(' ');
      },
      toggle(name, force) {
        const has = names().includes(name);
        const want = force == null ? !has : !!force;
        if (want) this.add(name);
        else this.remove(name);
        return want;
      },
      contains(name) { return names().includes(name); },
    };
  }

  const doc = {
    nodeType: 9,
    activeElement: null,
    createElement: (tag) => {
      const el = make(tag);
      el.ownerDocument = doc;
      return el;
    },
    createElementNS: (_ns, tag) => doc.createElement(tag),
    createDocumentFragment: () => Object.assign(doc.createElement('#fragment'), { isFragment: true }),
    createTextNode: (value) => makeText(String(value), null),
    getElementById(id) {
      const visit = (node) => {
        if (!node || node.nodeType !== 1) return null;
        if (node.id === id) return node;
        for (const child of node.childNodes) {
          const found = visit(child);
          if (found) return found;
        }
        return null;
      };
      return visit(doc.documentElement);
    },
    querySelector(selector) { return doc.documentElement.querySelector(selector); },
    querySelectorAll(selector) { return doc.documentElement.querySelectorAll(selector); },
  };
  const root = make('html');
  const head = make('head');
  const body = make('body');
  root.ownerDocument = doc;
  head.ownerDocument = doc;
  body.ownerDocument = doc;
  root.appendChild(head);
  root.appendChild(body);
  doc.documentElement = root;
  doc.head = head;
  doc.body = body;
  root.parentNode = doc;

  function parseInto(html, parent, start) {
    let i = start;
    while (i < html.length) {
      if (html.startsWith('<!--', i)) {
        const end = html.indexOf('-->', i + 4);
        i = end < 0 ? html.length : end + 3;
        continue;
      }
      if (html[i] === '<') {
        if (html[i + 1] === '/') {
          const end = findTagEnd(html, i);
          return end < 0 ? html.length : end + 1;
        }
        const end = findTagEnd(html, i);
        if (end < 0) return html.length;
        let raw = html.slice(i + 1, end).trim();
        const selfClose = raw.endsWith('/');
        if (selfClose) raw = raw.slice(0, -1).trim();
        const splitAt = raw.search(/\s/);
        const tag = (splitAt < 0 ? raw : raw.slice(0, splitAt)).toLowerCase();
        const el = make(tag);
        el.ownerDocument = parent.ownerDocument;
        readAttrs(el, splitAt < 0 ? '' : raw.slice(splitAt));
        parent.childNodes.push(el);
        el.parentNode = parent;
        i = end + 1;
        if (!selfClose && !VOID.has(tag)) i = parseInto(html, el, i);
        continue;
      }
      const next = html.indexOf('<', i);
      const text = html.slice(i, next < 0 ? html.length : next);
      if (text) parent.childNodes.push(makeText(decode(text), parent));
      i = next < 0 ? html.length : next;
    }
    return i;
  }

  function readAttrs(el, text) {
    const re = /([^\s=/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
    let match;
    while ((match = re.exec(text))) {
      const value = match[2] ?? match[3] ?? match[4] ?? '';
      el.setAttribute(match[1], decode(value));
    }
  }

  doc._parse = parseInto;
  return doc;
}

function findTagEnd(html, i) {
  let quote = '';
  for (let j = i; j < html.length; j++) {
    const ch = html[j];
    if (quote) {
      if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") { quote = ch; continue; }
    if (ch === '>') return j;
  }
  return -1;
}

function sibling(node, dir, elementsOnly) {
  const parent = node.parentNode;
  if (!parent || !parent.childNodes) return null;
  const index = parent.childNodes.indexOf(node);
  for (let i = index + dir; i >= 0 && i < parent.childNodes.length; i += dir) {
    const candidate = parent.childNodes[i];
    if (!elementsOnly || candidate.nodeType === 1) return candidate;
  }
  return null;
}

function textOf(node) {
  if (!node) return '';
  if (node.nodeType === 3) return node.textContent;
  return node.childNodes.map(textOf).join('');
}

function serialize(node) {
  if (!node || node.nodeType === 3) return node ? node.textContent : '';
  const attrs = Object.entries(node.attributes).map(([key, value]) => value === '' ? key : `${key}="${value}"`).join(' ');
  const open = attrs ? `<${node.tagName.toLowerCase()} ${attrs}>` : `<${node.tagName.toLowerCase()}>`;
  if (VOID.has(node.tagName.toLowerCase())) return open;
  return `${open}${node.childNodes.map(serialize).join('')}</${node.tagName.toLowerCase()}>`;
}

function detach(node) {
  const parent = node && node.parentNode;
  if (!parent || !parent.childNodes) return;
  const index = parent.childNodes.indexOf(node);
  if (index >= 0) parent.childNodes.splice(index, 1);
  node.parentNode = null;
}

function replaceNode(node, html) {
  const parent = node.parentNode;
  if (!parent) return;
  const holder = node.ownerDocument.createElement('div');
  holder.innerHTML = html;
  const kids = holder.childNodes.splice(0);
  const index = parent.childNodes.indexOf(node);
  node.parentNode = null;
  for (const kid of kids) {
    kid.parentNode = parent;
    kid.ownerDocument = node.ownerDocument;
  }
  parent.childNodes.splice(index, 1, ...kids);
}

function replaceWithNodes(node, kids) {
  const parent = node.parentNode;
  if (!parent) return;
  const index = parent.childNodes.indexOf(node);
  detach(node);
  const fresh = [];
  for (const kid of kids) {
    if (kid == null) continue;
    const el = typeof kid === 'string' ? node.ownerDocument.createTextNode(kid) : kid;
    detach(el);
    el.parentNode = parent;
    fresh.push(el);
  }
  parent.childNodes.splice(index, 0, ...fresh);
}

export function dispatch(target, type) {
  const event = {
    target,
    currentTarget: target,
    button: 0,
    clientX: 0,
    clientY: 0,
    key: '',
    defaultPrevented: false,
    preventDefault() { this.defaultPrevented = true; },
    stopPropagation() { this.stopped = true; },
  };
  const chain = [];
  let cursor = target;
  while (cursor) {
    chain.push(cursor);
    cursor = cursor.parentNode;
  }
  for (const node of chain) {
    event.currentTarget = node;
    for (const fn of [...(node.listeners && node.listeners[type] || [])]) fn(event);
    if (event.stopped) break;
  }
}

function tokenize(selector) {
  const tokens = [];
  const source = String(selector || '').trim();
  let i = 0;
  while (i < source.length) {
    if ('>+~'.includes(source[i])) {
      tokens.push({ type: 'comb', value: source[i] });
      i += 1;
      continue;
    }
    if (/\s/.test(source[i])) {
      let j = i;
      while (j < source.length && /\s/.test(source[j])) j += 1;
      if (j < source.length && !'>+~'.includes(source[j])) tokens.push({ type: 'comb', value: ' ' });
      i = j;
      continue;
    }
    let j = i;
    while (j < source.length && !/\s/.test(source[j]) && !'>+~'.includes(source[j])) {
      if (source[j] === '[') {
        const end = source.indexOf(']', j);
        j = end < 0 ? source.length : end + 1;
      } else if (source[j] === '(') {
        const end = source.indexOf(')', j);
        j = end < 0 ? source.length : end + 1;
      } else j += 1;
    }
    tokens.push({ type: 'comp', value: source.slice(i, j) });
    i = j;
  }
  return tokens;
}

function matchCompound(el, compound, scope) {
  if (!el || el.nodeType !== 1) return false;
  const source = compound.trim();
  if (!source) return false;
  let i = 0;
  if (source[i] === '*') i += 1;
  else if (/[a-z]/i.test(source[i])) {
    let j = i;
    while (j < source.length && /[a-z0-9-]/i.test(source[j])) j += 1;
    if (el.tagName.toLowerCase() !== source.slice(i, j).toLowerCase()) return false;
    i = j;
  }
  if (i >= source.length && source[0] !== '*' && !/[a-z]/i.test(source[0])) return false;
  while (i < source.length) {
    if (source[i] === '.') {
      let j = i + 1;
      while (j < source.length && /[a-z0-9_-]/i.test(source[j])) j += 1;
      if (!el.classList.contains(source.slice(i + 1, j))) return false;
      i = j;
    } else if (source[i] === '#') {
      let j = i + 1;
      while (j < source.length && /[a-z0-9_-]/i.test(source[j])) j += 1;
      if (el.id !== source.slice(i + 1, j)) return false;
      i = j;
    } else if (source[i] === '[') {
      const end = source.indexOf(']', i);
      const body = source.slice(i + 1, end < 0 ? source.length : end);
      const parsed = /^([^\s=~|^$*\]]+)(?:([~|^$*]?=)\s*(.*))?$/.exec(body.trim());
      if (!parsed) return false;
      const name = parsed[1];
      if (!parsed[2]) {
        if (!el.hasAttribute(name)) return false;
      } else {
        const raw = parsed[3].trim().replace(/^['"]|['"]$/g, '');
        const have = el.getAttribute(name) ?? '';
        const op = parsed[2];
        if (op === '=' && have !== raw) return false;
        if (op === '*=' && !have.includes(raw)) return false;
        if (op === '^=' && !have.startsWith(raw)) return false;
        if (op === '$=' && !have.endsWith(raw)) return false;
        if (op === '~=' && !have.split(/\s+/).includes(raw)) return false;
      }
      i = (end < 0 ? source.length : end) + 1;
    } else if (source.startsWith(':scope', i)) {
      if (el !== scope) return false;
      i += 6;
    } else if (source.startsWith(':not(', i)) {
      const end = source.indexOf(')', i);
      if (matchCompound(el, source.slice(i + 5, end), scope)) return false;
      i = end + 1;
    } else return false;
  }
  return true;
}

function matchesChain(el, tokens, scope) {
  if (!tokens.length || tokens[tokens.length - 1].type !== 'comp') return false;
  let cursor = el;
  let index = tokens.length - 1;
  if (!matchCompound(cursor, tokens[index].value, scope)) return false;
  index -= 1;
  while (index >= 0) {
    const comb = tokens[index];
    const comp = tokens[index - 1];
    if (!comb || comb.type !== 'comb' || !comp || comp.type !== 'comp') return false;
    if (comb.value === '>') {
      cursor = cursor.parentElement;
      if (!cursor || !matchCompound(cursor, comp.value, scope)) return false;
    } else if (comb.value === ' ') {
      let parent = cursor.parentElement;
      let found = null;
      while (parent) {
        if (matchCompound(parent, comp.value, scope)) { found = parent; break; }
        parent = parent.parentElement;
      }
      if (!found) return false;
      cursor = found;
    } else return false;
    index -= 2;
  }
  return true;
}

function queryAll(root, selector, includeSelf) {
  const groups = String(selector || '').split(',').map((part) => part.trim()).filter(Boolean);
  const found = [];
  const seen = new Set();
  const descendants = [];
  const walk = (node, skip) => {
    if (!node || !node.childNodes) return;
    for (const child of node.childNodes) {
      if (child.nodeType !== 1) continue;
      if (!skip) descendants.push(child);
      walk(child, false);
    }
  };
  if (includeSelf && root.nodeType === 1) descendants.push(root);
  walk(root, false);
  for (const group of groups) {
    const tokens = tokenize(group);
    for (const el of descendants) {
      if (seen.has(el)) continue;
      if (matchesChain(el, tokens, root)) {
        seen.add(el);
        found.push(el);
      }
    }
  }
  return found;
}