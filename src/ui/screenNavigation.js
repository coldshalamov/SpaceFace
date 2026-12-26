// Title screens can be adopted by a new UI root. Resolve on each action so
// a mounted button never retains a retired screen stack.
export function screenManagerFor(ctx) {
  if (ctx?.screenManager) return ctx.screenManager;
  if (ctx?.screens?.pushScreen) return ctx.screens;
  const ui = ctx?.registry?.get?.('ui');
  return ui?.screenManager || ui?.manager || null;
}

export function nav(ctx, method, id) {
  const manager = screenManagerFor(ctx);
  if (typeof manager?.[method] === 'function') {
    if (id === undefined) manager[method]();
    else manager[method](id);
    return;
  }
  ctx?.bus?.emit('ui:' + method, id === undefined ? {} : { id });
}
