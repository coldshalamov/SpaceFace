// Primary actions must work on arrival, even when the text audit finds nothing wrong.
const PRIMARY_CONTROLS = {
  station: [
    ['.sx-dock__group--nav [role="tab"]', 'Station tab'],
    ['.sx-mkt [data-mode="buy"]', 'Market BUY'],
    ['.sx-mkt [data-mode="sell"]', 'Market SELL'],
    ['.sx-mkt .sx-qty', 'Market quantity dial'],
    ['.sx-mkt .sx-qty__in', 'Market quantity input'],
    ['.sx-mkt .sx-qty__b, .sx-mkt .sx-qty__max', 'Market quantity step'],
    ['.sxb-launch', 'UNDOCK'],
    ['.sx-comms__toggle', 'COMMS'],
    ['.sxb-help', 'HELP'],
    ['.sx-receipt', 'TRADE CLEARED'],
  ],
  pause: [['.orr-pause [data-action], .orr-pause--phone [data-action]', 'Pause menu']],
  mainMenu: [['.orr-title [data-action], .orr-title--phone [data-action]', 'Title menu']],
};

/** Snapshot visible controls with a semantic identity that survives screen remounts. */
export function snapshotBenchControls(elements) {
  const controls = [...(elements || [])];
  const totals = new Map();
  for (const element of controls) {
    const base = controlIdentityBase(element);
    totals.set(base, (totals.get(base) || 0) + 1);
  }
  const duplicateCounts = new Map();
  return controls.map((element, index) => {
    const base = controlIdentityBase(element);
    const duplicate = duplicateCounts.get(base) || 0;
    duplicateCounts.set(base, duplicate + 1);
    return {
      element,
      index,
      label: controlLabel(element),
      identity: `${base}#${duplicate}/${totals.get(base)}`,
      ambiguous: totals.get(base) > 1,
    };
  });
}

/** Resolve the recorded identity against the current DOM; numeric indices remain for manual probes. */
export function resolveBenchControl(elements, reference) {
  const rows = snapshotBenchControls(elements);
  return typeof reference === 'number'
    ? (rows[reference] || null)
    : (rows.find((row) => row.identity === reference && !row.ambiguous) || null);
}

function controlIdentityBase(element) {
  const attr = (name) => element?.getAttribute?.(name) || '';
  const ancestors = [];
  for (let node = element?.parentElement; node && ancestors.length < 4; node = node.parentElement) {
    const identity = [
      node.id || '',
      node.getAttribute?.('data-section') || '',
      node.getAttribute?.('data-testid') || '',
      node.getAttribute?.('aria-label') || '',
      node.getAttribute?.('role') || '',
    ];
    if (identity.some(Boolean)) ancestors.push(identity);
  }
  return JSON.stringify({
    tag: String(element?.tagName || '').toLowerCase(),
    id: element?.id || '',
    action: element?.dataset?.action || '',
    testid: attr('data-testid'),
    name: attr('name'),
    type: attr('type'),
    role: attr('role'),
    ariaLabel: attr('aria-label'),
    title: attr('title'),
    href: attr('href'),
    label: controlLabel(element),
    ancestors,
  });
}

export function controlLabel(element) {
  return (element?.getAttribute?.('aria-label') || element?.innerText
    || element?.dataset?.action || element?.textContent || '')
    .trim().replace(/\s+/g, ' ').slice(0, 48);
}

export function measureControlReachability(doc, surface) {
  const view = doc.defaultView, findings = [];
  const viewport = `${view.innerWidth}×${view.innerHeight}`;
  const modal = activeModal(doc, view);
  const covering = coveringPresentation(doc);
  const controls = (PRIMARY_CONTROLS[surface] || []).flatMap(([selector, name]) =>
    [...doc.querySelectorAll(selector)].map(el => ({ el, name })));
  // A modal owns pointer input while it is open. Check its own actions, but do not report the
  // otherwise-valid screen controls behind it as blocked by the dialog that intentionally covers
  // them. The regular screen primaries continue to be checked when no nested modal is active.
  if (modal && !isScreenRoot(modal)) {
    for (const el of modal.querySelectorAll?.('button, [role="button"], [role="option"], input, select, textarea') || []) {
      if (!el.disabled && el.getAttribute?.('aria-disabled') !== 'true') controls.push({ el, name: 'Active dialog action' });
    }
  }
  for (const { el, name } of controls) {
      // Continue's load veil and photo/replay/clips hide the menu on purpose. Remaining keys behind
      // those presentations are not a walk defect (the product is covering them).
      if (covering === 'continue-veil' && name === 'Title menu') continue;
      if (covering === 'photo' && name === 'Pause menu') continue;
      // The top modal is the active interaction surface. Underlying controls are deferred until it
      // closes; their hit points cannot establish a product defect while the modal owns input.
      if (modal && !modal.contains?.(el)) continue;
      // The status region exists before a trade, but is deliberately absent from the picture.
      if (name === 'TRADE CLEARED' && el.hidden) continue;
      // The product removed this action on purpose (Quit in a browser, Continue with no save): the
      // `hidden` property on it or a containing row is intent. CSS that hides an applicable action
      // is still a finding below.
      let omitted = false;
      for (let node = el; node && node.nodeType !== 9; node = node.parentElement || node.parentNode) if (node.hidden === true) { omitted = true; break; }
      if (omitted) continue;
      const label = (el.getAttribute('aria-label') || el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 48);
      const prefix = `"${name}${label ? ` ${label}` : ''}" at ${viewport}`;
      const style = view.getComputedStyle(el);
      // Visibility can be restored by a child; display and opacity cannot.
      let hidden = /hidden|collapse/.test(style.visibility) ? `visibility:${style.visibility}` : '';
      for (let node = el; node; node = node.parentElement || node.parentNode) {
        if (node.nodeType === 9) break;
        const s = view.getComputedStyle(node);
        if (s.display === 'none' || Number(s.opacity) === 0) {
          hidden = `display:${s.display}, visibility:${s.visibility}, opacity:${s.opacity}`;
          break;
        }
      }
      if (hidden || style.pointerEvents === 'none') {
        findings.push(`${prefix}: style prevents reachability (${hidden || 'pointer-events:none'})`);
        continue;
      }
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) {
        findings.push(`${prefix}: rect has no visible area`);
        continue;
      }
      const { visibility, canScrollIntoView, outside } = frameVerdict(doc, el, r, view);
      if (outside) {
        findings.push(`${prefix}: rect is not fully inside the viewport (${Math.round(r.left)},${Math.round(r.top)}–${Math.round(r.right)},${Math.round(r.bottom)})`);
      }
      // Test a point the user can currently see. A center outside a scrollport is not a pointer
      // interception; if that scrollport can bring the control into view, defer the hit test until
      // the route scrolls it there. A non-scrollable clipping ancestor remains a real failure.
      if (!visibility.rect && canScrollIntoView) continue;
      if (!visibility.rect) {
        findings.push(`${prefix}: fully clipped by a non-scrollable ancestor`);
        continue;
      }
      const hitX = (visibility.rect.left + visibility.rect.right) / 2;
      const hitY = (visibility.rect.top + visibility.rect.bottom) / 2;
      const top = doc.elementFromPoint(hitX, hitY);
      if (!top || (top !== el && !el.contains(top))) {
        const blocker = top ? `${top.tagName.toLowerCase()}${top.className ? `.${String(top.className).trim().replace(/\s+/g, '.')}` : ''}` : 'nothing';
        findings.push(`${prefix}: centre hit reaches ${blocker}`);
      }
  }
  return findings;
}

/** Is the rect outside the viewport with no scroll ancestor able to bring it in? One rule for the reachability and focus walks. */
function frameVerdict(doc, el, r, view) {
  const visibility = visibleControlRect(doc, el, r, view);
  const offscreenX = r.left < 0 || r.right > view.innerWidth;
  const offscreenY = r.top < 0 || r.bottom > view.innerHeight;
  const canScrollIntoView = visibility.clippedByScrollableAncestor && !visibility.blockedByClip
    && (!offscreenX || visibility.scrollableX) && (!offscreenY || visibility.scrollableY);
  return { visibility, canScrollIntoView, outside: !canScrollIntoView && (offscreenX || offscreenY) };
}

function coveringPresentation(doc) {
  // Continue's veil is the cover only while it is the picture: `.open`, or still fading
  // (opacity > 0). A lifted node that lingers 1100 ms for the CSS fade must not silence
  // every title key — the screen itself sets pointer-events:none unless `.open`.
  const fade = queryFirst(doc, '.sf-continue-fade');
  if (fade && continueVeilCovers(fade, doc)) return 'continue-veil';
  if (doc.body?.classList?.contains('k-photo')) return 'photo';
  return null;
}

function continueVeilCovers(fade, doc) {
  if (fade.classList?.contains?.('open')) return true;
  const opacity = Number(doc.defaultView?.getComputedStyle?.(fade)?.opacity);
  return Number.isFinite(opacity) && opacity > 0;
}

function queryFirst(doc, selector) {
  try {
    const one = doc.querySelector?.(selector);
    if (one) return one;
  } catch { /* selector support */ }
  try {
    return [...(doc.querySelectorAll?.(selector) || [])][0] || null;
  } catch {
    return null;
  }
}

export function activeModal(doc, view) {
  let modals = [];
  // Prefer the browser's actual top-layer modal query (which distinguishes showModal() from a
  // merely open dialog). Fall back to the app's explicit aria-modal owners for custom dialogs.
  try { modals = [...doc.querySelectorAll('dialog:modal')]; } catch { /* older DOM implementation */ }
  if (!modals.length) {
    try { modals = [...doc.querySelectorAll('[aria-modal="true"]')]; } catch { return null; }
  }
  return modals.filter(el => isVisibleElement(el, view)).at(-1) || null;
}

export function isScreenRoot(el) {
  return !!(el.matches?.('.screen[data-screen], [data-screen][role="dialog"]'));
}

/**
 * True when a closed <details> folds the element away: the browser draws and focuses only the fold's <summary>
 * until it opens, yet its folded content keeps a computed display and a layout box, so the style and rect checks
 * below read it as shown (the New Game Options fold read as four unreachable fields). The same rule as the
 * game's pad focus list (src/ui/input.js). Nested folds are judged per ancestor.
 */
export function foldedAway(el) {
  for (let a = el?.parentElement || el?.parentNode; a && a.nodeType !== 9; a = a.parentElement || a.parentNode) {
    if (String(a.tagName || '').toUpperCase() !== 'DETAILS' || a.open) continue;
    // shown only inside the fold's OWN summary (a summary of a fold nested in it is folded away with it)
    let inSummary = false;
    for (let n = el; n && n !== a; n = n.parentElement || n.parentNode) {
      if (String(n.tagName || '').toUpperCase() === 'SUMMARY' && (n.parentElement || n.parentNode) === a) { inSummary = true; break; }
    }
    if (!inSummary) return true;
  }
  return false;
}

export function isVisibleElement(el, view) {
  if (!el || el.hidden) return false;
  if (foldedAway(el)) return false;
  for (let node = el; node && node.nodeType !== 9; node = node.parentElement || node.parentNode) {
    if (node.hidden) return false;
    const style = view.getComputedStyle(node);
    if (style.display === 'none' || /hidden|collapse/.test(style.visibility) || Number(style.opacity) === 0) return false;
  }
  const rect = el.getBoundingClientRect?.();
  return !!rect && rect.width > 0 && rect.height > 0;
}

export function visibleControlRect(doc, el, rect, view) {
  const visible = { left: Math.max(0, rect.left), top: Math.max(0, rect.top),
    right: Math.min(view.innerWidth, rect.right), bottom: Math.min(view.innerHeight, rect.bottom) };
  const clipRegion = { left: 0, top: 0, right: view.innerWidth, bottom: view.innerHeight };
  let scrollableX = false, scrollableY = false, blockedX = false, blockedY = false;
  for (let node = el.parentElement || el.parentNode; node && node.nodeType !== 9; node = node.parentElement || node.parentNode) {
    const style = view.getComputedStyle(node);
    // A display:contents wrapper draws no box, so its computed overflow clips nothing; its zero
    // rect read as a clip called the phone station's pinned tab bar "fully clipped" while it sat on screen.
    if (style.display === 'contents') continue;
    const clipX = /^(hidden|clip|auto|scroll)$/.test(style.overflowX || style.overflow || 'visible');
    const clipY = /^(hidden|clip|auto|scroll)$/.test(style.overflowY || style.overflow || 'visible');
    if (!clipX && !clipY) continue;
    const bounds = node.getBoundingClientRect?.();
    if (!bounds) continue;
    const left = bounds.left + (node.clientLeft || 0), top = bounds.top + (node.clientTop || 0);
    const right = left + (node.clientWidth || bounds.width), bottom = top + (node.clientHeight || bounds.height);
    const outsideX = clipX && (rect.left < left || rect.right > right);
    const outsideY = clipY && (rect.top < top || rect.bottom > bottom);
    const scrollX = clipX && /^(auto|scroll)$/.test(style.overflowX || style.overflow || '')
      && (node.scrollWidth || 0) > (node.clientWidth || bounds.width) + 1 && rect.width <= (node.clientWidth || bounds.width) + 1;
    const scrollY = clipY && /^(auto|scroll)$/.test(style.overflowY || style.overflow || '')
      && (node.scrollHeight || 0) > (node.clientHeight || bounds.height) + 1 && rect.height <= (node.clientHeight || bounds.height) + 1;
    // Walk from the control outward: a deeper scroller can move its child through a fixed outer
    // clip, but an outer scroller cannot undo a child already clipped by an inner hidden frame.
    if (outsideX && !scrollX && !scrollableX) blockedX = true;
    if (outsideY && !scrollY && !scrollableY) blockedY = true;
    if (scrollX) scrollableX = true;
    if (scrollY) scrollableY = true;
    if (clipX) { visible.left = Math.max(visible.left, left); visible.right = Math.min(visible.right, right); }
    if (clipY) { visible.top = Math.max(visible.top, top); visible.bottom = Math.min(visible.bottom, bottom); }
    if (clipX) { clipRegion.left = Math.max(clipRegion.left, left); clipRegion.right = Math.min(clipRegion.right, right); }
    if (clipY) { clipRegion.top = Math.max(clipRegion.top, top); clipRegion.bottom = Math.min(clipRegion.bottom, bottom); }
  }
  // A nested scroll can resolve multiple outer clipping bounds only when their shared visible
  // aperture is large enough to contain the control. A tiny overlap is still genuinely blocked.
  scrollableX = scrollableX && clipRegion.right - clipRegion.left >= rect.width;
  scrollableY = scrollableY && clipRegion.bottom - clipRegion.top >= rect.height;
  const outsideClipX = rect.left < clipRegion.left || rect.right > clipRegion.right;
  const outsideClipY = rect.top < clipRegion.top || rect.bottom > clipRegion.bottom;
  return {
    rect: visible.right > visible.left && visible.bottom > visible.top ? visible : null,
    clippedByScrollableAncestor: (outsideClipX && scrollableX) || (outsideClipY && scrollableY),
    blockedByClip: (outsideClipX && !scrollableX) || (outsideClipY && !scrollableY) || blockedX || blockedY,
    scrollableX, scrollableY,
  };
}

// ---------------------------------------------------------------------------------------------
// The focus walk (scripts/ui-bench.mjs `--walk` / `--focus`). Pure judges first: they take plain data
// so `node --test` runs them with no browser. `readFocus*` and the in-page helpers after them are the
// only functions that read computed style; they hand plain data back to node.
// ---------------------------------------------------------------------------------------------

/** Screens the bench cannot open from their opener (the bench page has no input router). Back is Escape, then the screen's own Back or Close control. */
export const BENCH_OPENERS = { settings: 'pause' };

export const FOCUS_LIMIT_DESKTOP = 24;
export const FOCUS_LIMIT_PHONE = 44;
export const RING_MIN_CONTRAST = 3;

/** rgb(), rgba(), color(srgb ...) and #hex to {r,g,b,a}; `transparent` and anything else to null. */
export function parseCssColor(text) {
  const t = String(text ?? '').trim().toLowerCase();
  if (!t || t === 'transparent') return null;
  let m = /^#([0-9a-f]{3,8})$/.exec(t);
  if (m) {
    let h = m[1];
    if (h.length === 3 || h.length === 4) h = [...h].map(c => c + c).join('');
    if (h.length !== 6 && h.length !== 8) return null;
    return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16),
      a: h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1 };
  }
  m = /^rgba?\(([^)]+)\)$/.exec(t);
  if (m) {
    const parts = m[1].split(/[\s,/]+/).filter(Boolean).map(v => (v.endsWith('%') ? Number.parseFloat(v) / 100 : Number(v)));
    if (parts.length < 3 || parts.slice(0, 3).some(v => !Number.isFinite(v))) return null;
    const channel = (v, raw) => Math.max(0, Math.min(255, /%$/.test(raw) ? v * 255 : v));
    const raws = m[1].split(/[\s,/]+/).filter(Boolean);
    return { r: channel(parts[0], raws[0]), g: channel(parts[1], raws[1]), b: channel(parts[2], raws[2]),
      a: parts.length > 3 && Number.isFinite(parts[3]) ? Math.max(0, Math.min(1, parts[3])) : 1 };
  }
  m = /^color\(srgb\s+([^)]+)\)$/.exec(t);
  if (m) {
    const parts = m[1].split(/[\s/]+/).filter(Boolean).map(Number);
    if (parts.length < 3 || parts.slice(0, 3).some(v => !Number.isFinite(v))) return null;
    return { r: parts[0] * 255, g: parts[1] * 255, b: parts[2] * 255, a: parts.length > 3 && Number.isFinite(parts[3]) ? parts[3] : 1 };
  }
  return null;
}

function relativeLuminance({ r, g, b }) {
  const lin = (v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/** WCAG contrast of `fg` over `bg` (fg's alpha is composited on bg; bg is taken as opaque). Null when a colour is missing or fg is fully transparent. */
export function contrastRatio(fg, bg) {
  if (!fg || !bg || !(fg.a > 0)) return null;
  const a = fg.a ?? 1;
  const top = { r: fg.r * a + bg.r * (1 - a), g: fg.g * a + bg.g * (1 - a), b: fg.b * a + bg.b * (1 - a) };
  const l1 = relativeLuminance(top), l2 = relativeLuminance(bg);
  const hi = Math.max(l1, l2), lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}

/** Split a computed box-shadow on its top-level commas. */
function splitShadows(text) {
  const out = []; let depth = 0, start = 0;
  const s = String(text || '');
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '(') depth++;
    else if (s[i] === ')') depth--;
    else if (s[i] === ',' && depth === 0) { out.push(s.slice(start, i).trim()); start = i + 1; }
  }
  out.push(s.slice(start).trim());
  return out.filter(Boolean);
}

function parseShadow(text) {
  if (/\binset\b/.test(text)) return null;
  const color = /(rgba?\([^)]*\)|color\([^)]*\)|#[0-9a-f]{3,8})/i.exec(text)?.[1] || '';
  const nums = [...text.replace(color, '').matchAll(/(-?\d*\.?\d+)px/g)].map(m => Number(m[1]));
  const [x = 0, y = 0, blur = 0, spread = 0] = nums;
  return { color: parseCssColor(color), x, y, blur, spread };
}

/**
 * What the player sees on focus, from the focused and the unfocused computed style of one control:
 * `{kind: 'outline'|'shadow'|'fill'|'none', color, width, expand}`. `expand` is how far the ring reaches
 * past the border box, which is where the screenshot band is read.
 */
export function classifyRing(focused, unfocused) {
  const f = focused || {}, u = unfocused || null;
  const outlineOn = f.outlineStyle && f.outlineStyle !== 'none' && f.outlineWidth > 0;
  const outlineSame = u && u.outlineStyle === f.outlineStyle && u.outlineWidth === f.outlineWidth
    && u.outlineColor === f.outlineColor && u.outlineOffset === f.outlineOffset;
  if (outlineOn && !outlineSame) {
    return { kind: 'outline', color: f.outlineStyle === 'auto' ? null : parseCssColor(f.outlineColor), auto: f.outlineStyle === 'auto',
      width: f.outlineWidth, expand: (f.outlineOffset || 0) + f.outlineWidth };
  }
  if (f.boxShadow && f.boxShadow !== 'none' && f.boxShadow !== (u && u.boxShadow)) {
    const before = new Set(splitShadows(u && u.boxShadow));
    // A ring is a crisp spread (0 0 0 3px) or a centred glow. A drop shadow (offset, no spread) is depth, not focus.
    const fresh = splitShadows(f.boxShadow).filter(item => !before.has(item)).map(parseShadow)
      .filter(item => item && item.color && item.color.a > 0 && (item.spread > 0 || (item.x === 0 && item.y === 0 && item.blur > 0)));
    const crisp = (item) => (item.spread > 0 && item.blur <= 1 ? 1000 + item.spread : item.spread * 2 + item.blur);
    fresh.sort((a, b) => crisp(b) - crisp(a));
    const best = fresh[0];
    if (best) {
      const width = best.spread > 0 ? best.spread : best.blur / 2;
      return { kind: 'shadow', color: best.color, width, expand: best.spread > 0 ? best.spread : width };
    }
  }
  if (u && (u.borderColor !== f.borderColor || u.backgroundColor !== f.backgroundColor)) {
    return { kind: 'fill', color: null, width: 0, expand: 0 };
  }
  return { kind: 'none', color: null, width: 0, expand: 0 };
}

/**
 * Contrast of the ring against what the player sees: the 2 px band just outside the ring in the
 * screenshot, ring colour composited on each pixel, the weakest tenth of the band. `image` is
 * `{width, height, data}` (RGBA); `origin` is the page position of its top-left pixel; `outer` is the
 * ring's outer rect `{left, top, right, bottom}` in page pixels.
 */
export function ringBandContrast(image, origin, outer, color, scale = 1) {
  if (!image || !color) return null;
  const x0 = Math.floor(outer.left) - 2, x1 = Math.ceil(outer.right) + 2, y0 = Math.floor(outer.top) - 2, y1 = Math.ceil(outer.bottom) + 2;
  const ratios = [];
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const inside = x >= Math.floor(outer.left) && x < Math.ceil(outer.right) && y >= Math.floor(outer.top) && y < Math.ceil(outer.bottom);
      if (inside) continue;
      const px = Math.round((x - origin.x) * scale), py = Math.round((y - origin.y) * scale);
      if (px < 0 || py < 0 || px >= image.width || py >= image.height) continue;
      const i = (py * image.width + px) * 4;
      const ratio = contrastRatio(color, { r: image.data[i], g: image.data[i + 1], b: image.data[i + 2], a: 1 });
      if (ratio !== null) ratios.push(ratio);
    }
  }
  if (!ratios.length) return null;
  ratios.sort((a, b) => a - b);
  return { ratio: ratios[Math.floor((ratios.length - 1) * 0.1)], samples: ratios.length };
}

/** How many pixels differ (any channel by more than `tolerance`) between two same-size RGBA images; -1 when the sizes differ. */
export function imageDiffPixels(a, b, tolerance = 12) {
  if (!a || !b || a.width !== b.width || a.height !== b.height) return -1;
  let count = 0;
  for (let i = 0; i < a.data.length; i += 4) {
    if (Math.abs(a.data[i] - b.data[i]) > tolerance || Math.abs(a.data[i + 1] - b.data[i + 1]) > tolerance
      || Math.abs(a.data[i + 2] - b.data[i + 2]) > tolerance) count++;
  }
  return count;
}

export function focusLimit({ phone, viewport } = {}) {
  return phone || (viewport && viewport.width < 700) ? FOCUS_LIMIT_PHONE : FOCUS_LIMIT_DESKTOP;
}

const trap = (kind, label, detail) => ({ kind, label, detail });

/**
 * One focused stop (plain data from readFocusStop plus the ring read) to its findings:
 * `{traps, notes}`. Stop: `{label, tag, rect, hiddenBy, offFrame, hitParentMin, ring: {kind, auto}, ringContrast}`.
 */
export function judgeFocusStop(stop, { phone = false, viewport = null } = {}) {
  const traps = [], notes = [], label = stop.label || '(unlabeled)';
  if (stop.hiddenBy) { traps.push(trap('HIDDEN', label, `focus lands on something hidden (${stop.hiddenBy})`)); return { traps, notes }; }
  const w = Math.round(stop.rect?.width || 0), h = Math.round(stop.rect?.height || 0);
  if (!(stop.rect?.width > 0) || !(stop.rect?.height > 0)) { traps.push(trap('ZERO-SIZE', label, `focus lands on a ${w}x${h} box`)); return { traps, notes }; }
  const at = viewport ? ` at ${viewport.width}x${viewport.height}` : '';
  if (stop.offFrame) traps.push(trap('OFF-FRAME', label, `focus lands outside the screen${at} and nothing scrolls it in`));
  const kind = stop.ring?.kind || 'none';
  if (kind === 'none') traps.push(trap('NO RING', label, 'focused, no outline and no shadow change'));
  else if (typeof stop.ringContrast === 'number') {
    if (stop.ringContrast < RING_MIN_CONTRAST) traps.push(trap('NO RING', label, `ring ${stop.ringContrast.toFixed(1)}:1 against what is behind it, needs ${RING_MIN_CONTRAST}:1`));
  } else if (kind === 'fill') notes.push(`ring on "${label}" is a fill change, not measured`);
  else if (stop.ring?.auto) notes.push(`ring on "${label}" is the browser default, not measured`);
  else notes.push(`ring on "${label}" not measured (no screenshot)`);
  const limit = focusLimit({ phone, viewport });
  const smallest = Math.min(w, h);
  if (smallest < limit && !(stop.hitParentMin >= limit)) traps.push(trap('TOO SMALL', label, `${w}x${h}${at}, limit ${limit}`));
  return { traps, notes };
}

/**
 * Tab and Shift+Tab to findings. `forward` / `reverse`: `[{key, label}]` (reverse starts at the first stop);
 * `closed`: the cycle came back to its first stop or left the page; `inventory`: `[{key, label, keyboardStop}]`;
 * `arrowReached`: keys an arrow walk landed on.
 */
export function judgeTabOrder({ forward = [], reverse = [], closed = true, inventory = [], arrowReached = [] } = {}) {
  const traps = [];
  if (!closed) traps.push(trap('KEYBOARD-TRAP', forward[0]?.label || '', `Tab never came back to the first stop in ${forward.length} presses`));
  const fwdKeys = forward.map(s => s.key), revKeys = reverse.map(s => s.key);
  if (closed && forward.length) {
    const setsDiffer = new Set(fwdKeys).size !== new Set(revKeys).size || fwdKeys.some(k => !revKeys.includes(k));
    if (setsDiffer) traps.push(trap('KEYBOARD-TRAP', forward[0].label, 'Tab and Shift+Tab visit different controls'));
    else {
      const expected = [fwdKeys[0], ...fwdKeys.slice(1).reverse()];
      if (expected.some((k, i) => k !== revKeys[i])) traps.push(trap('REVERSE ORDER', forward[0].label, 'Shift+Tab is not the exact reverse of Tab'));
    }
  }
  const seen = new Set([...fwdKeys, ...arrowReached]);
  for (const item of inventory) {
    if (item.keyboardStop && !seen.has(item.key)) traps.push(trap('UNREACHABLE (tab)', item.label, `"${item.label}" is shown but no Tab or arrow reaches it`));
  }
  return traps;
}

/** The pad graph (`[{id, label, edges: {up, down, left, right}}]`, edge = id or null) to UNREACHABLE (pad) and DEAD END (pad). */
export function judgePadGraph(nodes = []) {
  const traps = [];
  if (!nodes.length) return { traps, reached: 0, deadEnds: 0 };
  const byId = new Map(nodes.map(n => [n.id, n]));
  const reached = new Set([nodes[0].id]);
  for (const queue = [nodes[0].id]; queue.length;) {
    const node = byId.get(queue.shift());
    for (const to of Object.values(node.edges || {})) {
      if (to !== null && to !== undefined && byId.has(to) && !reached.has(to)) { reached.add(to); queue.push(to); }
    }
  }
  let deadEnds = 0;
  for (const node of nodes) {
    if (!reached.has(node.id)) traps.push(trap('UNREACHABLE (pad)', node.label, `"${node.label}" is shown but no d-pad direction reaches it`));
    const out = Object.values(node.edges || {}).some(to => to !== null && to !== undefined && to !== node.id);
    if (nodes.length > 1 && !out) { deadEnds++; traps.push(trap('DEAD END (pad)', node.label, `"${node.label}" has no d-pad way out`)); }
  }
  return { traps, reached: reached.size, deadEnds };
}

/** Arrow moves `[{from, key, to, toState, hiddenBy}]` (toState 'body' | 'stop' | 'same') to LOST and HIDDEN. */
export function judgeArrowMoves(moves = []) {
  const traps = [];
  for (const move of moves) {
    if (move.toState === 'body') traps.push(trap('LOST', move.from, `${move.key} drops focus to the page`));
    else if (move.hiddenBy) traps.push(trap('HIDDEN', move.from, `${move.key} lands on "${move.to}", which is hidden (${move.hiddenBy})`));
  }
  return traps;
}

/** The printed block. Strings are the contract: the lead reads the last line, then the TRAP lines. */
export function formatFocusVerdict(report) {
  const r = report, vp = r.viewport ? ` ${r.viewport.width}x${r.viewport.height}` : '';
  const row = (name, text) => `    ${name.padEnd(9)}${text}`;
  const list = (r.tab?.labels || []).join(' > ');
  const lines = [`  FOCUS ${r.id}${vp}`];
  lines.push(row('tab', `${String(r.tab?.labels?.length ?? 0)} stops   ${list}`.trimEnd()));
  lines.push(row('reverse', `${r.reverse?.count ?? 0} stops   ${r.reverse?.matches ? 'matches' : 'does not match'}`));
  lines.push(row('arrows', `${r.arrows?.moves ?? 0} moves  ${r.arrows?.lost ?? 0} lost`));
  lines.push(row('pad', r.pad?.error ? `unavailable  ${r.pad.error}` : `${r.pad?.items ?? 0} items   ${r.pad?.reached ?? 0} reached  ${r.pad?.deadEnds ?? 0} dead ends`));
  lines.push(row('accept', `${r.accept?.acted ?? 0} of ${r.accept?.tried ?? 0} act   back ${r.back || 'none (root screen)'}`));
  const b = r.boxes || {};
  lines.push(row('boxes', b.smallest
    ? `smallest ${b.smallest.width}x${b.smallest.height} (${b.smallest.label})  limit ${b.limit}  phone-limit ${FOCUS_LIMIT_PHONE} ${b.limit === FOCUS_LIMIT_PHONE ? 'applied' : 'not applied'}`
    : `no stops  limit ${b.limit}`));
  const g = r.ring || {};
  lines.push(row('ring', `${g.visible ?? 0} of ${g.total ?? 0} visible${g.weakest ? `  weakest ${g.weakest.ratio.toFixed(1)}:1 (${g.weakest.label})` : ''}${g.unmeasured ? `  ${g.unmeasured} unmeasured (${g.unmeasuredWhy || 'no screenshot'})` : ''}`));
  for (const note of r.notes || []) lines.push(`    note  ${note}`);
  for (const t of r.traps || []) lines.push(`    TRAP  ${t.kind.padEnd(19)}${t.detail.startsWith('"') || !t.label ? '' : `"${t.label}" `}${t.detail}`);
  lines.push((r.traps || []).length ? `  FOCUS FAIL ${r.id}  ${r.traps.length} trap${r.traps.length === 1 ? '' : 's'}` : `  FOCUS ok  ${r.id}`);
  return lines.join('\n');
}

// ---- in-page readers (browser only; they return plain data) ------------------------------------

const FOCUS_ROOTS = ['#screens', '#hud', '#ui-root'];
const FOCUS_SELECTOR = 'button, a, [role="tab"], [role="button"], input, select, summary, textarea, [data-action], [data-why], [tabindex]';

/** Why the node is not on screen for a player: the same rule as isVisibleElement, with the cause named. Empty when shown. */
export function hiddenReason(el, view) {
  if (foldedAway(el)) return 'folded in a closed details';
  for (let node = el; node && node.nodeType !== 9; node = node.parentElement || node.parentNode) {
    if (node.hidden) return 'hidden';
    if (node.inert || node.getAttribute?.('inert') != null) return 'inert';
    if (node.getAttribute?.('aria-hidden') === 'true') return 'aria-hidden';
    const style = view.getComputedStyle(node);
    if (style.display === 'none') return 'display:none';
    if (/hidden|collapse/.test(style.visibility)) return `visibility:${style.visibility}`;
    if (Number(style.opacity) === 0) return 'opacity:0';
  }
  return '';
}

/** Every control the bench would list, in document order, as elements (the focus walk's inventory). While a modal owns input, only its controls. */
export function focusInventoryElements(doc) {
  const view = doc.defaultView, seen = new Set(), found = [];
  const modal = activeModal(doc, view);
  const scoped = modal && !isScreenRoot(modal) ? modal : null;
  for (const selector of FOCUS_ROOTS) {
    const root = doc.querySelector(selector);
    if (!root) continue;
    for (const el of root.querySelectorAll(FOCUS_SELECTOR)) {
      if (seen.has(el) || el.closest('#bench-bar, #bench-broken, #bench-intent, [inert]')) continue;
      if (scoped && !scoped.contains(el)) continue;
      if (!isVisibleElement(el, view)) continue;
      seen.add(el); found.push(el);
    }
  }
  return found;
}

function keyboardStopOf(el) {
  if (el.matches?.(':disabled') || el.tabIndex < 0) return false;
  if (el.tagName === 'INPUT' && el.type === 'radio') return false; // a radio group is one Tab stop and arrow stops by design
  return true;
}

function stopLabel(el) {
  const direct = controlLabel(el);
  if (direct) return direct;
  const labelled = el.labels?.[0]?.innerText || el.getAttribute?.('title') || el.getAttribute?.('name') || el.id || el.getAttribute?.('placeholder');
  return String(labelled || el.tagName || '').trim().replace(/\s+/g, ' ').slice(0, 48).toLowerCase();
}

/**
 * A control's key: its words plus how many controls before it carry the same words. It holds when a
 * control that appears and disappears by itself (a scroll cue, a More row) shifts the indices around it.
 */
function inventoryKeys(elements) {
  const seen = new Map();
  return elements.map((el) => {
    const label = stopLabel(el);
    const n = seen.get(label) || 0;
    seen.set(label, n + 1);
    return `${label}#${n}`;
  });
}

/** Plain inventory rows: `{key, label, keyboardStop}` in document order. */
export function readFocusInventory(doc) {
  const els = focusInventoryElements(doc), keys = inventoryKeys(els);
  return els.map((el, i) => ({ key: keys[i], label: stopLabel(el), keyboardStop: keyboardStopOf(el) }));
}

function numberPx(text) { const n = Number.parseFloat(text); return Number.isFinite(n) ? n : 0; }

/** The computed pieces a focus ring is made of (outline, shadow, border and fill colour). */
export function readFocusStyle(el, view) {
  const s = view.getComputedStyle(el);
  return { outlineStyle: s.outlineStyle, outlineWidth: numberPx(s.outlineWidth), outlineOffset: numberPx(s.outlineOffset),
    outlineColor: s.outlineColor, boxShadow: s.boxShadow, borderColor: s.borderColor, backgroundColor: s.backgroundColor };
}

/** One control as plain data for judgeFocusStop (the only place a stop's computed style and rect are read). */
export function readFocusStop(el, view = el.ownerDocument.defaultView) {
  const doc = el.ownerDocument, r = el.getBoundingClientRect();
  const rect = { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
  const hiddenBy = hiddenReason(el, view);
  const offFrame = !hiddenBy && r.width > 0 && r.height > 0 ? frameVerdict(doc, el, r, view).outside : false;
  const hit = el.parentElement?.closest?.('button, [role="button"], a[href]') || null;
  const hr = hit ? hit.getBoundingClientRect() : null;
  return { label: stopLabel(el), tag: String(el.tagName || '').toLowerCase(), role: el.getAttribute?.('role') || '',
    rect, hiddenBy, offFrame, hitParentMin: hr ? Math.min(hr.width, hr.height) : null, style: readFocusStyle(el, view) };
}

/** Where the starting point of sequential focus navigation sits: before everything, nothing focused. */
export function resetFocusStart(doc) {
  const probe = doc.createElement('span');
  probe.tabIndex = -1;
  doc.body.prepend(probe);
  probe.focus();
  probe.remove();
  doc.__sfFocusPrev = null;
}

function finishTransitions(doc) {
  for (const a of doc.getAnimations?.() || []) {
    if (a.constructor?.name === 'CSSTransition') { try { a.finish(); } catch { /* gone */ } }
  }
}

/** What has focus now. `body` when nothing; else the stop, plus the unfocused style of the stop focus just left. */
export function readActiveStop(doc) {
  const view = doc.defaultView;
  finishTransitions(doc);
  const el = doc.activeElement, inventory = focusInventoryElements(doc);
  const prev = doc.__sfFocusPrev && doc.__sfFocusPrev !== el && doc.__sfFocusPrev.isConnected ? doc.__sfFocusPrev : null;
  const prevStyle = prev ? readFocusStyle(prev, view) : null;
  const keys = inventoryKeys(inventory);
  const keyOf = (node) => { const i = inventory.indexOf(node); return i >= 0 ? keys[i] : `?${stopLabel(node)}`; };
  const prevKey = prev ? keyOf(prev) : null;
  if (!el || el === doc.body || el === doc.documentElement) { doc.__sfFocusPrev = null; return { state: 'body', prevKey, prevStyle }; }
  doc.__sfFocusPrev = el;
  return { state: 'stop', key: keyOf(el), stop: readFocusStop(el, view), prevKey, prevStyle };
}

/** Focus the inventory control with this key (see inventoryKeys). False when it is not there or refuses focus. */
export function focusInventoryKey(doc, key) {
  const els = focusInventoryElements(doc);
  const el = els[inventoryKeys(els).indexOf(key)];
  if (!el) return false;
  el.focus({ preventScroll: true });
  doc.__sfFocusPrev = el;
  return doc.activeElement === el;
}

// ---------------------------------------------------------------------------------------------
// The screen audit (scripts/ui-bench.mjs --audit). A second, independent collector so the inset,
// covered-by-the-bar, fill-hue and composited-contrast rules do not depend on the 3,459-line
// tools/ui-bench.js: brief ui-screens.ds-bench-audit §2 step 2. The skips mirror its textRuns()
// (bench chrome, SVG paint servers, faded or offstage type, alpha under 0.06, rects under 4px) so
// the two collectors agree on what is on screen. Pure DOM read, runs in the bench page, returns
// plain data; the judging lives in scripts/lib/uiBenchAudit.mjs.
// ---------------------------------------------------------------------------------------------

const AUDIT_ROOTS = ['#screens', '#hud'];
const AUDIT_CHROME = '#bench-bar, #bench-broken, #bench-intent';
const SVG_PAINT_SERVERS = 'defs, mask, clipPath, pattern, marker, symbol';
const AUDIT_SKIP_MEDIA = 'style, script, template, noscript';

/** The screen's visible words for the dev-string pass: innerText of #screens and #hud. */
export function screenTextForAudit(doc) {
  return AUDIT_ROOTS.map(sel => doc.querySelector(sel)?.innerText || '').join('\n');
}

/** One record per visible text run: `{text, selector, color, fontSize, fontWeight, textScale, rects,
 * box, fill, inset, insetExempt, inBar, clipped, coveredBy}` plus the screen's colour tally
 * (`usedColors`) and the resolved `--dp-*` token colours (`tokenColors`) to judge them against. */
export function collectAuditText(doc, { barSelectors = ['#action-bar', '.sx-dock'] } = {}) {
  const view = doc.defaultView;
  const styles = new Map();
  const styleOf = (el) => {
    let style = styles.get(el);
    if (!style) { style = view.getComputedStyle(el); styles.set(el, style); }
    return style;
  };
  const records = [], used = new Map();
  const shim = doc.createElement('style');
  // Hit-testing has to follow paint order, and `#ui-root` is `pointer-events:none` by design
  // (ARCHITECTURE §1.2): the same shim as tools/ui-bench.js pictureAudit, removed afterwards.
  shim.textContent = '#ui-root, #ui-root *, #screens, #screens *, #hud, #hud * { pointer-events: auto !important; }';
  doc.head.appendChild(shim);
  try {
    const textScale = Number.parseFloat(styleOf(doc.documentElement).getPropertyValue('--sf-text-scale')) || 1;
    for (const rootSelector of AUDIT_ROOTS) {
      const root = doc.querySelector(rootSelector);
      if (!root) continue;
      const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const text = (node.nodeValue || '').replace(/\s+/g, ' ').trim();
        if (text.length < 2) continue;
        const host = node.parentElement;
        if (!host || host.closest(AUDIT_CHROME) || host.closest(SVG_PAINT_SERVERS) || host.closest(AUDIT_SKIP_MEDIA)) continue;
        // The same chain of "not on screen" causes textRuns uses, plus [inert].
        if (hiddenReason(host, view) || hiddenInClosedDetails(host)) continue;
        const style = styleOf(host);
        const color = parseCssColor(style.color);
        if (!color || color.a < 0.06) continue; // spacing tricks and sr-only labels
        const range = doc.createRange();
        range.selectNodeContents(node);
        const rects = [...range.getClientRects()].filter(r => r.width >= 4 && r.height >= 4).map(rectOf);
        if (!rects.length) continue;
        const box = unionOf(rects);
        // A run scrolled out of the panel that holds it is not on screen, so it cannot be judged.
        if (scrolledOutOfView(host, box, styleOf)) continue;
        const fill = nearestFill(host, view, styleOf);
        const inBar = barOf(host, barSelectors);
        const clipped = inBar ? null : clipVerdict(doc, host, box, view, styleOf, fill);
        const coveredBy = inBar ? null : coveredByBar(doc, box, barSelectors);
        const record = {
          text: text.slice(0, 60), selector: auditSelector(host),
          color: style.color, fontSize: Number.parseFloat(style.fontSize) || 0, fontWeight: style.fontWeight, textScale,
          rects, box, fill, inBar, clipped, coveredBy,
        };
        if (fill) {
          const shortSide = Math.min(fill.rect.width, fill.rect.height);
          // Exempt from the inset rule: keycaps (kbd, .dp-kbd, .sf-key); a pill or circle (a fill
          // ancestor whose radius is at least half its shorter side); a chip or icon badge (a fill
          // ancestor shorter than 28px, or a label of 3 characters or fewer).
          record.inset = round10(Math.min(box.left - fill.rect.left, fill.rect.right - box.right,
            box.top - fill.rect.top, fill.rect.bottom - box.bottom));
          record.insetExempt = !!host.closest('kbd, .dp-kbd, .sf-key')
            || (shortSide > 0 && fill.radius >= shortSide / 2) || shortSide < 28 || text.length <= 3;
        }
        records.push(record);
        tally(used, color);
        if (fill) tally(used, fill.color && parseCssColor(fill.color));
      }
    }
    return { records, usedColors: [...used].map(([color, uses]) => ({ color, uses })), tokenColors: tokenColours(doc, view) };
  } finally {
    shim.remove();
  }
}

function rectOf({ left, top, right, bottom, width, height }) {
  return { left, top, right, bottom, width, height };
}

function unionOf(rects) {
  const out = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
  for (const r of rects) {
    out.left = Math.min(out.left, r.left); out.top = Math.min(out.top, r.top);
    out.right = Math.max(out.right, r.right); out.bottom = Math.max(out.bottom, r.bottom);
  }
  out.width = out.right - out.left; out.height = out.bottom - out.top;
  return out;
}

function round10(value) { return Math.round(value * 10) / 10; }

function pxOf(text) { const n = Number.parseFloat(text); return Number.isFinite(n) ? n : 0; }

/** The causes tools/ui-bench.js fadedOut covers that hiddenReason does not: a closed <details>
 * hides everything but its summary, and sr-only type is drawn for nobody. */
function hiddenInClosedDetails(host) {
  for (let node = host; node && node.nodeType === 1; node = node.parentElement) {
    const parent = node.parentElement;
    if (parent && parent.tagName === 'DETAILS' && !parent.open && node.tagName !== 'SUMMARY') return true;
    const style = node.ownerDocument.defaultView.getComputedStyle(node);
    if (/inset\(\s*50%/.test(style.clipPath || '') || /rect\(0(px)?[,\s]/.test(style.clip || '')) return true;
  }
  return false;
}

/** The nearest ancestor that paints something a text run can sit too close to or fall out of:
 * a background of alpha >= 0.08, an image or gradient, or a non-zero border. */
function nearestFill(host, view, styleOf) {
  for (let node = host; node && node.nodeType === 1 && node.tagName !== 'BODY'; node = node.parentElement) {
    const style = styleOf(node);
    const bg = parseCssColor(style.backgroundColor);
    const image = style.backgroundImage && style.backgroundImage !== 'none' && /url\(|gradient\(/i.test(style.backgroundImage);
    const border = Math.max(pxOf(style.borderTopWidth), pxOf(style.borderLeftWidth)) > 0
      && (parseCssColor(style.borderColor)?.a || 0) > 0;
    if (!(bg && bg.a >= 0.08) && !image && !border) continue;
    const rect = node.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) continue; // a boxless wrapper paints nothing
    return { rect: rectOf(rect), color: bg ? style.backgroundColor : null, alpha: bg ? bg.a : 0, image,
      radius: Math.max(pxOf(style.borderTopLeftRadius), pxOf(style.borderBottomRightRadius)) };
  }
  return null;
}

/** A cut, in the sense of tools/ui-bench.js scrollHold: outside an ancestor that clips and cannot
 * scroll it back into view, or past its painted card by more than the 1px tolerance. */
function clipVerdict(doc, host, box, view, styleOf, fill) {
  for (let node = host.parentElement; node && node.nodeType === 1 && node.tagName !== 'BODY'; node = node.parentElement) {
    const style = styleOf(node);
    if (style.display === 'contents') continue;
    const scrolls = /auto|scroll/.test(`${style.overflowY} ${style.overflowX}`);
    const clips = /hidden|clip/.test(`${style.overflowY} ${style.overflowX} ${style.overflow}`);
    if (!scrolls && !clips) continue;
    const rect = node.getBoundingClientRect();
    const outside = box.bottom > rect.bottom + 4 || box.top < rect.top - 4
      || box.right > rect.right + 4 || box.left < rect.left - 4;
    if (!outside) continue;
    if (scrolls && (node.scrollHeight > node.clientHeight + 8 || node.scrollWidth > node.clientWidth + 8)) return null;
    if (clips) return { kind: 'overflow', px: round10(overshoot(box, rect)) };
  }
  if (fill) {
    const out = overshoot(box, fill.rect);
    if (out > 1) return { kind: 'card', px: round10(out) };
  }
  return null;
}

function overshoot(box, rect) {
  return Math.max(rect.left - box.left, box.right - rect.right, rect.top - box.top, box.bottom - rect.bottom);
}

function scrolledOutOfView(host, box, styleOf) {
  for (let node = host.parentElement; node && node.nodeType === 1 && node.tagName !== 'BODY'; node = node.parentElement) {
    const style = styleOf(node);
    if (!/auto|scroll|hidden|clip/.test(`${style.overflow} ${style.overflowX} ${style.overflowY}`)) continue;
    const rect = node.getBoundingClientRect();
    if (box.top >= rect.bottom - 2 || box.bottom <= rect.top + 2) return true;
    if (box.left >= rect.right - 2 || box.right <= rect.left + 2) return true;
  }
  return false;
}

function barOf(host, barSelectors) {
  for (const selector of barSelectors) {
    try { if (host.closest(selector)) return selector; } catch { /* bad selector */ }
  }
  return null;
}

/** Covered means the run's centre and at least two of its four corners land in a bar (elementFromPoint). */
function coveredByBar(doc, box, barSelectors) {
  const points = [
    [box.left + box.width / 2, box.top + box.height / 2],
    [box.left, box.top], [box.right, box.top], [box.left, box.bottom], [box.right, box.bottom],
  ];
  let centre = false, corners = 0, hit = null;
  for (let i = 0; i < points.length; i++) {
    const element = doc.elementFromPoint(points[i][0], points[i][1]);
    const selector = element ? barOf(element, barSelectors) : null;
    if (!selector) continue;
    hit = selector;
    if (i === 0) centre = true; else corners++;
  }
  return centre && corners >= 2 ? hit : null;
}

function auditSelector(el) {
  const tag = String(el.tagName || '?').toLowerCase();
  const id = el.id ? `#${el.id}` : '';
  const cls = typeof el.className === 'string' && el.className.trim()
    ? '.' + el.className.trim().split(/[ \t]+/).slice(0, 2).join('.') : '';
  const screen = el.closest?.('[data-screen]')?.getAttribute?.('data-screen');
  return `${tag}${id}${cls}${screen ? ` in [data-screen=${screen}]` : ''}`;
}

function tally(used, color) {
  if (!color || !(color.a > 0)) return;
  const key = `rgb(${Math.round(color.r)}, ${Math.round(color.g)}, ${Math.round(color.b)})`;
  used.set(key, (used.get(key) || 0) + 1);
}

/** The palette the screen is judged against: every `--dp-*` custom property declared in the
 * stylesheets, resolved through a probe element so var() chains compute, kept when it parses as a colour. */
function tokenColours(doc, view) {
  const names = new Set();
  const read = (rules) => {
    for (const rule of rules) {
      if (rule.cssRules) read(rule.cssRules);
      if (rule.style) for (const name of rule.style) if (name.startsWith('--dp-')) names.add(name);
    }
  };
  for (const sheet of doc.styleSheets) {
    try { read(sheet.cssRules); } catch { /* cross-origin sheet */ }
  }
  if (!names.size) return [];
  const probe = doc.createElement('i');
  doc.body.appendChild(probe);
  try {
    const computed = view.getComputedStyle(probe);
    const colors = [];
    for (const name of names) {
      const color = parseCssColor(computed.getPropertyValue(name));
      if (color && color.a > 0) colors.push(`rgb(${Math.round(color.r)}, ${Math.round(color.g)}, ${Math.round(color.b)})`);
    }
    return colors;
  } finally {
    probe.remove();
  }
}
