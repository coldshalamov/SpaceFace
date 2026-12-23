// Minimal document stub for mounting kit screens headlessly — the same shape the
// crucible-results test builds inline. `el` in src/ui/kit only needs createElement,
// appendChild/append, classList, dataset, attributes, and listeners.

export function fakeDom() {
  const make = (tagName) => {
    const node = {
      tagName,
      id: '',
      className: '',
      innerHTML: '',
      children: [],
      parentNode: null,
      style: { setProperty(name, value) { this[name] = value; } },
      dataset: {},
      attributes: {},
      listeners: {},
      get childNodes() { return this.children; },
      get firstChild() { return this.children[0] || null; },
      appendChild(child) { child.parentNode = this; this.children.push(child); return child; },
      insertBefore(child, ref) {
        child.parentNode = this;
        const i = ref ? this.children.indexOf(ref) : -1;
        if (i < 0) this.children.push(child); else this.children.splice(i, 0, child);
        return child;
      },
      replaceChildren(...kids) { this.textContent = ''; this.append(...kids); },
      append(...kids) { for (const k of kids) this.appendChild(k); },
      // real-Element API the scroll-extent cue uses (a foot marker inserted after the scroller)
      get parentElement() { return this.parentNode; },
      get nextElementSibling() {
        const sibs = this.parentNode?.children ?? [];
        const i = sibs.indexOf(this);
        return i >= 0 ? (sibs[i + 1] ?? null) : null;
      },
      insertAdjacentElement(position, node) {
        if (position === 'beforeend' || position === 'afterbegin') this.appendChild(node);
        else if (position === 'afterend' && this.parentNode) {
          const sibs = this.parentNode.children;
          this.parentNode.insertBefore(node, sibs[sibs.indexOf(this) + 1] ?? null);
        }
        return node;
      },
      setAttribute(name, value) { this.attributes[name] = String(value); },
      removeAttribute(name) { delete this.attributes[name]; },
      getAttribute(name) { return this.attributes[name] ?? null; },
      addEventListener(name, fn) { (this.listeners[name] = this.listeners[name] || []).push(fn); },
      querySelector() { return null; },
      querySelectorAll() { return []; },
      closest() { return null; },
      focus() {},
      click() { for (const fn of this.listeners.click || []) fn({ target: this, preventDefault() {}, stopPropagation() {} }); },
    };
    // DOM textContent is the concatenation of descendant text. The stub keeps leaves as text nodes
    // in all but tag name, so model that aggregation instead of making every button look empty.
    let ownText = '';
    Object.defineProperty(node, 'textContent', {
      configurable: true,
      get() { return ownText + this.children.map((child) => child.textContent).join(''); },
      set(value) { this.children.length = 0; ownText = String(value ?? ''); },
    });
    node.classList = {
      add(...names) { node.className = [...node.className.split(/\s+/), ...names].filter(Boolean).join(' '); },
      remove(...names) {
        node.className = node.className.split(/\s+/).filter((n) => n && !names.includes(n)).join(' ');
      },
      toggle(name, force) {
        const has = node.className.split(/\s+/).includes(name);
        const want = force === undefined ? !has : !!force;
        if (want && !has) node.classList.add(name);
        if (!want && has) node.classList.remove(name);
      },
      contains(name) { return node.className.split(/\s+/).includes(name); },
    };
    return node;
  };
  const head = make('head');
  head.id = 'head';
  const roots = [head];
  return {
    head,
    createElement: make,
    getElementById(id) {
      const visit = (node) => {
        if (node.id === id) return node;
        for (const child of node.children) { const found = visit(child); if (found) return found; }
        return null;
      };
      for (const root of roots) { const found = visit(root); if (found) return found; }
      return null;
    },
    _make: make,
  };
}

export function findButtons(node, out = []) {
  if (node.tagName === 'button') out.push(node);
  for (const child of node.children) findButtons(child, out);
  return out;
}

export function findAll(node, pred, out = []) {
  if (pred(node)) out.push(node);
  for (const child of node.children) findAll(child, pred, out);
  return out;
}

/** Every string the plate puts on screen, in reading order. */
export function textLines(node, out = []) {
  if (node.children && node.children.length) {
    for (const child of node.children) textLines(child, out);
  } else if (node.textContent) {
    out.push(node.textContent);
  }
  return out;
}

/** Mount a screen def against the stub and capture its bus emits. `registryGet` answers the one
 *  registry name the screen reads (e.g. survivalResults' lastResult). */
export function mountScreen(screen, { registryGet = () => null, ctx = {} } = {}) {
  const previousDocument = globalThis.document;
  const doc = fakeDom();
  globalThis.document = doc;
  const emitted = [];
  const bus = {
    emit(event, payload) { emitted.push({ event, payload }); },
    on() { return () => {}; },
    off() {},
    once() {},
  };
  const registry = { get: registryGet };
  const root = doc._make('div');
  try {
    screen.mount(root, { bus, registry, ...ctx });
  } finally {
    globalThis.document = previousDocument;
  }
  return { root, emitted, buttons: findButtons(root), doc };
}
