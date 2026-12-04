// Opt-in markup support for the fakeDom stub. Views that build markup with `innerHTML` and then
// query it back by class (the visor readouts do: `condition.querySelector('.sf-integrity__compact-readouts')`)
// need the stub to materialise children and walk them. Existing fakeDom users are untouched unless
// they call enableHtmlMarkup(doc).

const VOID_TAGS = new Set(['br', 'hr', 'img', 'input', 'meta', 'link', 'path', 'circle', 'rect', 'line', 'polygon', 'use', 'stop']);
const TOKEN = /<(\/?)([a-zA-Z][\w-]*)((?:\s+[^\s=>/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*(\/?)>|([^<]+)/g;
const ATTR = /([^\s=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;

/** Parse markup into fake nodes: tag, class, id, other attributes; text lands on the leaf. */
function parseMarkup(doc, markup) {
  const root = doc.createElement('div');
  const stack = [root];
  for (const m of markup.matchAll(TOKEN)) {
    const top = stack[stack.length - 1];
    if (m[5] !== undefined) { if (!top.children.length) top.textContent += m[5]; continue; }
    const [, closing, tag, attrs, selfClose] = m;
    if (closing) { if (stack.length > 1) stack.pop(); continue; }
    const node = doc.createElement(tag.toLowerCase());
    for (const a of attrs.matchAll(ATTR)) {
      const value = a[2] ?? a[3] ?? a[4] ?? '';
      if (a[1] === 'class') node.className = value;
      else if (a[1] === 'id') node.id = value;
      else node.setAttribute(a[1], value);
    }
    top.appendChild(node);
    if (!selfClose && !VOID_TAGS.has(tag.toLowerCase())) stack.push(node);
  }
  return root.children.slice();
}

/** Simple selectors only: `tag`, `.a.b`, `tag.a`, `#id`, comma lists. No combinators. */
function matchesSimple(node, selector) {
  const names = String(node.className || '').split(/\s+/);
  return selector.split(',').some((part) => {
    const sel = part.trim();
    const m = /^([a-zA-Z][\w-]*)?((?:\.[\w-]+)*)(?:#([\w-]+))?$/.exec(sel);
    if (!m || !sel) return false;
    if (m[1] && String(node.tagName).toLowerCase() !== m[1].toLowerCase()) return false;
    if (m[3] && node.id !== m[3]) return false;
    return m[2].split('.').filter(Boolean).every((c) => names.includes(c));
  });
}

export function enableHtmlMarkup(doc) {
  const create = doc.createElement;
  const walk = (node, selector, out, first) => {
    for (const child of node.children) {
      if (matchesSimple(child, selector)) { out.push(child); if (first) return true; }
      if (walk(child, selector, out, first)) return true;
    }
    return false;
  };
  doc.createElement = (tag) => {
    const node = create(tag);
    let html = '';
    Object.defineProperty(node, 'innerHTML', {
      get() { return html; },
      set(value) {
        html = String(value ?? '');
        node.children = [];
        for (const child of parseMarkup(doc, html)) node.appendChild(child);
      },
    });
    node.querySelector = (selector) => { const out = []; walk(node, selector, out, true); return out[0] || null; };
    node.querySelectorAll = (selector) => { const out = []; walk(node, selector, out, false); return out; };
    return node;
  };
  return doc;
}
