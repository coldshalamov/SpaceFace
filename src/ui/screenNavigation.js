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
  const bus = ctx?.bus;
  if (method === 'popScreen') bus?.emit('ui:popScreen', {});
  else if (method === 'pushScreen') bus?.emit('ui:pushScreen', { id });
  else if (method === 'replaceScreen') bus?.emit('ui:replaceScreen', { id });
}
