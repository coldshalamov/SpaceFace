// Fake document for HUD tests: just enough DOM for the flight HUD and the cargo bag to mount.
//
// Opt-in write counting (installDom({ countWrites: true })): every DOM write — style (incl.
// setProperty/removeProperty), attribute, dataset, class, className, text (element textContent,
// text-node .data/.nodeValue/textContent), hidden, innerHTML and structure (append/insert/remove)
// — is appended to dom.writes as { kind, detail, el }, even when the value written equals the
// value already there, so a rewrite of the same value is caught (the ui-kit-bind dep-test
// semantics). The counter is off by default and changes nothing for existing consumers.
// installDom({ advanceClock: true }) lets callers advance the fake performance.now() by dt per
// frame (dom.advanceTime(ms)) so time-based writers cannot look falsely quiet.

const styleOwners = new WeakMap();
const classOwners = new WeakMap();

function counterFor(node) {
  for (let n = node; n; n = n.parentNode) {
    const counter = n._writeCounter || (n.ownerDocument && n.ownerDocument._writeCounter);
    if (counter) return counter;
  }
  return null;
}

function recordWrite(node, kind, detail) {
  const counter = counterFor(node);
  if (!counter || !counter.enabled || counter.suspended > 0) return;
  counter.entries.push({ kind, detail: detail == null ? '' : String(detail), el: node });
}

function quietly(node, fn) {
  const counter = counterFor(node);
  if (!counter) return fn();
  counter.suspended += 1;
  try { return fn(); } finally { counter.suspended -= 1; }
}

class HudClassList {
  constructor(owner) { this.values = new Set(); classOwners.set(this, owner || null); }
  reset(value) { this.values = new Set(String(value || '').split(/\s+/).filter(Boolean)); }
  add(...values) { recordWrite(classOwners.get(this), 'class', values.join(' ')); values.forEach((value) => this.values.add(value)); }
  remove(...values) { recordWrite(classOwners.get(this), 'class', values.join(' ')); values.forEach((value) => this.values.delete(value)); }
  contains(value) { return this.values.has(value); }
  toggle(value, force) {
    recordWrite(classOwners.get(this), 'class', value);
    const active = force === undefined ? !this.values.has(value) : !!force;
    if (active) this.values.add(value); else this.values.delete(value);
    return active;
  }
}

class HudStyle {
  constructor(owner) {
    styleOwners.set(this, owner || null);
    const proxy = new Proxy(this, {
      set(target, prop, value) {
        recordWrite(styleOwners.get(target), 'style', String(prop));
        target[prop] = value;
        return true;
      },
      deleteProperty(target, prop) {
        recordWrite(styleOwners.get(target), 'style:delete', String(prop));
        return Reflect.deleteProperty(target, prop);
      },
    });
    // Methods called on the proxy see this=proxy, so the proxy itself must resolve to the owner
    // or removeProperty() would look up the target-keyed WeakMap entry and miss (uncounted).
    styleOwners.set(proxy, owner || null);
    return proxy;
  }
  setProperty(name, value) { this[name] = String(value); }
  removeProperty(name) {
    recordWrite(styleOwners.get(this), 'style:removeProperty', String(name));
    delete this[name];
  }
}

class HudText {
  constructor(text) { this.nodeType = 3; this._text = text; this.parentNode = null; }
  cloneNode() { return new HudText(this._text); }
  get textContent() { return this._text; }
  set textContent(value) { recordWrite(this, 'text.textContent', String(value)); this._text = String(value); }
  get data() { return this._text; }
  set data(value) { recordWrite(this, 'text.data', String(value)); this._text = String(value); }
  get nodeValue() { return this._text; }
  set nodeValue(value) { recordWrite(this, 'text.nodeValue', String(value)); this._text = String(value); }
}

class HudElement {
  constructor(document, tagName) {
    this.ownerDocument = document;
    this.tagName = String(tagName).toUpperCase();
    this.nodeType = 1;
    this.children = [];
    this.childNodes = this.children;
    this.parentNode = null;
    this.style = new HudStyle(this);
    this.dataset = new Proxy({}, {
      set: (target, prop, value) => {
        recordWrite(this, 'dataset', String(prop));
        this.attributes.set(datasetAttr(prop), String(value));
        target[prop] = String(value);
        return true;
      },
      deleteProperty: (target, prop) => {
        recordWrite(this, 'dataset:delete', String(prop));
        this.attributes.delete(datasetAttr(prop));
        return Reflect.deleteProperty(target, prop);
      },
    });
    this.attributes = new Map();
    this.classList = new HudClassList(this);
    this._className = '';
    this._innerHTML = '';
    this._listeners = new Map();
    this.id = '';
    this._hidden = false;
    this.disabled = false;
    this.isConnected = true;
    this.offsetWidth = document.offset;
    if (document.offset !== 1) this.offsetHeight = document.offset;
    this.namespaceURI = 'http://www.w3.org/1999/xhtml';
    this.rebuildCount = 0;
    this.type = '';
  }
  get hidden() { return this._hidden; }
  set hidden(value) { recordWrite(this, 'hidden', String(!!value)); this._hidden = !!value; }
  get className() { return this._className; }
  set className(value) {
    recordWrite(this, 'className', String(value || ''));
    this._className = String(value || ''); this.classList.reset(this._className);
  }
  get innerHTML() { return this._innerHTML; }
  set innerHTML(value) {
    recordWrite(this, 'innerHTML', String(value || ''));
    this._innerHTML = String(value || '');
    if (!this._innerHTML && this.classList.contains('sf-overview')) this.rebuildCount++;
    this.children.length = 0;
    quietly(this, () => parseMarkup(this, this._innerHTML));
  }
  get textContent() { return this.children.map((child) => child.textContent || '').join(''); }
  set textContent(value) {
    const spy = this.ownerDocument.writeSpy;
    if (spy?.root?.contains(this)) spy.count++;
    recordWrite(this, 'textContent', String(value ?? ''));
    this._innerHTML = '';
    this.children.length = 0;
    if (value != null && String(value) !== '') quietly(this, () => this.appendChild(new HudText(String(value))));
  }
  get childElementCount() { return this.children.filter(child => child.nodeType === 1).length; }
  get firstElementChild() { return this.children.find(child => child.nodeType === 1) || null; }
  get parentElement() { return this.parentNode?.nodeType === 1 ? this.parentNode : null; }
  get nextElementSibling() {
    const siblings = this.parentNode?.children;
    if (siblings) for (let i = siblings.indexOf(this) + 1; i < siblings.length; i++) {
      if (siblings[i].nodeType === 1) return siblings[i];
    }
    return null;
  }
  cloneNode(deep = false) {
    const other = this.nodeType === 11 ? this.ownerDocument.createDocumentFragment()
      : this.ownerDocument.createElementNS(this.namespaceURI, this.tagName);
    for (const [k,v] of this.attributes) other.setAttribute(k,v);
    other.id = this.id;
    other.className = [...this.classList.values].join(' ');
    other.hidden = this.hidden;
    Object.assign(other.style, this.style);
    Object.assign(other.dataset, this.dataset);
    if (deep) {
      other._innerHTML = this._innerHTML;
      for (const child of this.children) other.appendChild(child.cloneNode(true));
    }
    return other;
  }
  get firstChild() { return this.childNodes[0] || null; }
  insertBefore(child, reference) {
    if (reference == null) return this.appendChild(child);
    recordWrite(this, 'structure:insertBefore', child && child.tagName || '');
    if (!this.childNodes.includes(reference)) throw new DOMException('Reference is not a child', 'NotFoundError');
    if (child === reference) return child;
    if (child.nodeType === 11) {
      for (const node of [...child.children]) this.insertBefore(node, reference);
      return child;
    }
    child.parentNode?.removeChild(child);
    this.childNodes.splice(this.childNodes.indexOf(reference), 0, child);
    child.parentNode = this;
    return child;
  }
  appendChild(child) {
    if (!child) return null;
    if (child.nodeType === 11) {
      for (const node of [...child.children]) this.appendChild(node);
      return child;
    }
    recordWrite(this, 'structure:appendChild', child.tagName || (child.nodeType === 3 ? '#text' : ''));
    if (child.parentNode && child.parentNode.removeChild) child.parentNode.removeChild(child);
    child.parentNode = this;
    child.isConnected = this.isConnected;
    this.children.push(child);
    return child;
  }
  append(...children) { children.forEach((child) => this.appendChild(typeof child === 'string' ? new HudText(child) : child)); }
  prepend(child) {
    if (!child) return null;
    recordWrite(this, 'structure:prepend', child.tagName || (child.nodeType === 3 ? '#text' : ''));
    child.parentNode = this; this.children.unshift(child); return child;
  }
  removeChild(child) {
    recordWrite(this, 'structure:removeChild', child && (child.tagName || (child.nodeType === 3 ? '#text' : '')) || '');
    const i = this.children.indexOf(child);
    if (i >= 0) this.children.splice(i, 1);
    if (child && child.parentNode === this) child.parentNode = null;
    return child;
  }
  remove() { if (this.parentNode) this.parentNode.removeChild(this); this.isConnected = false; }
  replaceChildren(...nodes) {
    recordWrite(this, 'structure:replaceChildren', '');
    for (const child of this.children) child.parentNode = null;
    this.children.length = 0;
    this.append(...nodes);
  }
  setAttribute(name, value) {
    const text = String(value);
    recordWrite(this, 'attribute', String(name));
    this.attributes.set(name, text);
    quietly(this, () => {
      if (name === 'id') this.id = text;
      if (name === 'class') this.className = text;
      if (name === 'style') parseStyle(this.style, text);
      if (name.startsWith('data-')) this.dataset[dataKey(name.slice(5))] = text;
    });
  }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  toggleAttribute(name, force) {
    const enabled = force === undefined ? !this.attributes.has(name) : Boolean(force);
    if (!enabled) this.removeAttribute(name);
    else if (!this.attributes.has(name)) this.setAttribute(name, '');
    return enabled;
  }
  removeAttribute(name) {
    recordWrite(this, 'attribute:remove', String(name));
    this.attributes.delete(name);
    quietly(this, () => {
      if (name.startsWith('data-')) delete this.dataset[dataKey(name.slice(5))];
    });
  }
  addEventListener(type, fn) {
    if (!this._listeners.has(type)) this._listeners.set(type, []);
    this._listeners.get(type).push(fn);
  }
  removeEventListener(type, fn) {
    const list = this._listeners.get(type) || [];
    const i = list.indexOf(fn);
    if (i >= 0) list.splice(i, 1);
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
  querySelectorAll(selector) {
    const result = [];
    const token = String(selector).trim().split(/\s+/).at(-1);
    const visit = (node) => {
      for (const child of node.children || []) {
        if (child.nodeType === 1 && matchesSelector(child, token)) result.push(child);
        if (child.nodeType === 1) visit(child);
      }
    };
    visit(this);
    return result;
  }
  getBoundingClientRect() {
    if (this.ownerDocument.layout === 'flight') {
      return { x: 0, y: 0, top: 0, left: 0, right: 220, bottom: 180, width: 220, height: 180 };
    }
    if (this.ownerDocument.layout === 'plates') {
      if (this.classList.contains('sf-leftstack')) {
        return { x: 0, y: 0, top: 0, left: 0, right: 300, bottom: 1020, width: 300, height: 1020 };
      }
      if (this.classList.contains('sf-rightdock')) {
        return { x: 1620, y: 560, top: 560, left: 1620, right: 1920, bottom: 1080, width: 300, height: 520 };
      }
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 };
  }
  getTotalLength() { return this.ownerDocument.layout === 'none' ? 1 : 2 * Math.PI * 44; }
  focus() { this.ownerDocument.activeElement = this; }
  blur() {
    if (this.ownerDocument.activeElement === this) this.ownerDocument.activeElement = this.ownerDocument.body;
    this.blurred = true;
  }
  dispatch(type, fields = {}) {
    const event = { type, target: this, currentTarget: this, detail: 0, defaultPrevented: false,
      preventDefault() { this.defaultPrevented = true; }, ...fields };
    for (const fn of this._listeners.get(type) || []) fn(event);
    return event;
  }
  click(detail = 1) {
    if (!this.disabled && !this.closest('[inert]')) this.dispatch('click', typeof detail === 'object' ? detail : { detail });
  }
  contains(node) { for (let p = node; p; p = p.parentNode) if (p === this) return true; return false; }
  closest(selector) {
    for (let node = this; node && node.nodeType === 1; node = node.parentNode) {
      if (matchesSelector(node, selector)) return node;
    }
    return null;
  }
  getContext() { return canvasContext(); }
}

// new HudDocument() models a visible HUD. installDom keeps its zero-layout
// baseline. Arrow tests opt into just the two measured HUD plates.
export class HudDocument {
  constructor({ layout = 'flight', writeSpy = null, offset = 1 } = {}) {
    this.layout = layout;
    this.writeSpy = writeSpy;
    this.offset = offset;
    this._writeCounter = { enabled: false, suspended: 0, entries: [] };
    this.head = new HudElement(this, 'head');
    this.body = new HudElement(this, 'body');
    this.documentElement = this.body;
    this.activeElement = this.body;
  }
  createElement(tagName) { return new HudElement(this, tagName); }
  createElementNS(namespaceURI, tagName) { return Object.assign(this.createElement(tagName), { namespaceURI }); }
  createTextNode(text) { return new HudText(String(text)); }
  createDocumentFragment() {
    return Object.assign(this.createElement('#document-fragment'), { nodeType: 11, namespaceURI: null });
  }
  getElementById(id) { return findElement([this.head, this.body], (node) => node.id === id); }
  querySelector(selector) { return this.head.querySelector(selector) || this.body.querySelector(selector); }
  querySelectorAll(selector) { return [...this.head.querySelectorAll(selector), ...this.body.querySelectorAll(selector)]; }
  addEventListener() {}
  removeEventListener() {}
}

function parseMarkup(parent, markup) {
  if (!markup) return;
  const stack = [parent];
  for (const token of markup.match(/<[^>]+>|[^<]+/g) || []) {
    if (token.startsWith('</')) { if (stack.length > 1) stack.pop(); continue; }
    if (!token.startsWith('<')) {
      if (token.trim()) stack.at(-1).appendChild(new HudText(token));
      continue;
    }
    if (token.startsWith('<!--') || token.startsWith('<!')) continue;
    const match = token.match(/^<\s*([\w:-]+)/);
    if (!match) continue;
    const element = parent.ownerDocument.createElement(match[1]);
    const attrs = token.slice(match[0].length, token.length - (token.endsWith('/>') ? 2 : 1));
    for (const attr of attrs.matchAll(/([\w:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) {
      element.setAttribute(attr[1], attr[2] ?? attr[3] ?? attr[4] ?? '');
    }
    stack.at(-1).appendChild(element);
    if (!token.endsWith('/>') && !['BR', 'HR', 'IMG', 'INPUT'].includes(element.tagName)) stack.push(element);
  }
}

function parseStyle(style, value) {
  for (const entry of String(value || '').split(';')) {
    const i = entry.indexOf(':');
    if (i > 0) style[entry.slice(0, i).trim()] = entry.slice(i + 1).trim();
  }
}

function datasetAttr(key) { return 'data-' + String(key).replace(/[A-Z]/g, c => '-' + c.toLowerCase()); }
function dataKey(value) { return value.replace(/-([a-z])/g, (_m, c) => c.toUpperCase()); }

function matchesSelector(element, selector) {
  const raw = String(selector || '').trim();
  if (!raw) return false;
  if (raw.includes(',')) return raw.split(',').some(part => matchesSelector(element, part));
  let rest = raw;
  let saw = false;
  while (rest) {
    if (rest.startsWith('.')) {
      const match = rest.match(/^\.([\w-]+)/);
      if (!match || !element.classList.contains(match[1])) return false;
      rest = rest.slice(match[0].length);
    } else if (rest.startsWith('#')) {
      const match = rest.match(/^#([\w-]+)/);
      if (!match || element.id !== match[1]) return false;
      rest = rest.slice(match[0].length);
    } else if (rest.startsWith('[')) {
      const match = rest.match(/^\[([^=\]]+)(?:=["']?([^"'\]]+)["']?)?\]/);
      if (!match) return false;
      const actual = match[1].startsWith('data-')
        ? element.dataset[dataKey(match[1].slice(5))]
        : element.getAttribute(match[1]);
      if (match[2] === undefined ? actual == null : String(actual) !== match[2]) return false;
      rest = rest.slice(match[0].length);
    } else {
      const match = rest.match(/^[\w:-]+/);
      if (!match || element.tagName.toLowerCase() !== match[0].toLowerCase()) return false;
      rest = rest.slice(match[0].length);
    }
    saw = true;
  }
  return saw;
}

function findElement(roots, predicate) {
  const stack = [...roots];
  while (stack.length) {
    const node = stack.shift();
    if (predicate(node)) return node;
    stack.unshift(...(node.children || []).filter((child) => child.nodeType === 1));
  }
  return null;
}

function canvasContext() {
  const gradient = () => ({ addColorStop() {} });
  const target = {
    measureText: (text) => ({ width: String(text).length * 5 }),
    createLinearGradient: gradient,
    createRadialGradient: gradient,
    clearRect() {}, fillRect() {}, strokeRect() {}, beginPath() {}, arc() {},
    fill() {}, stroke() {}, moveTo() {}, lineTo() {}, closePath() {},
  };
  return new Proxy(target, {
    get(obj, key) { return key in obj ? obj[key] : () => {}; },
    set(obj, key, value) { obj[key] = value; return true; },
  });
}

export function installDom(options = {}) {
  const countWrites = !!(options && options.countWrites);
  const advanceClock = !!(options && options.advanceClock);
  let nowMs = options && Number.isFinite(options.clockStartMs) ? options.clockStartMs : 1000;
  const prev = {
    document: globalThis.document,
    window: globalThis.window,
    raf: globalThis.requestAnimationFrame,
    caf: globalThis.cancelAnimationFrame,
    perf: globalThis.performance,
    style: globalThis.getComputedStyle,
    resize: globalThis.ResizeObserver,
  };
  const doc = new HudDocument({ layout: 'none' });
  doc._writeCounter.enabled = countWrites;
  const hudRoot = doc.createElement('div');
  hudRoot.id = 'hud';
  doc.body.appendChild(hudRoot);
  globalThis.document = doc;
  globalThis.window = {
    innerWidth: 1280,
    innerHeight: 720,
    devicePixelRatio: 1,
    addEventListener() {},
    removeEventListener() {},
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  };
  globalThis.performance = { now: () => nowMs };
  globalThis.getComputedStyle = () => ({ display: 'block', getPropertyValue: () => '' });
  globalThis.requestAnimationFrame = () => 1;
  globalThis.cancelAnimationFrame = () => {};
  // Inert, except for the HUD geometry owner's observer: that one reports a plate the moment it is observed
  // (a real observer does so after the next layout), so fake plates are measured through the same cache.
  globalThis.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) { if (this.callback && this.callback.measuresPlates) this.callback([{ target }]); }
    disconnect() {}
    unobserve() {}
  };
  const counter = doc._writeCounter;
  return {
    doc,
    hudRoot,
    writes: counter.entries,
    countWrites,
    advanceClock,
    now: () => nowMs,
    advanceTime(ms) { nowMs += Number(ms) || 0; return nowMs; },
    resetWrites() { counter.entries.length = 0; },
    restore() {
      const put = (key, value) => {
        if (value === undefined) delete globalThis[key];
        else globalThis[key] = value;
      };
      put('document', prev.document);
      put('window', prev.window);
      put('requestAnimationFrame', prev.raf);
      put('cancelAnimationFrame', prev.caf);
      put('performance', prev.perf);
      put('getComputedStyle', prev.style);
      put('ResizeObserver', prev.resize);
    },
  };
}
