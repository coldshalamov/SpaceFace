/**
 * A phone-shaped screen: the touch deck is on and the short side is under tablet width. Screens that have a
 * desktop-scale composition (the title's dial) ask this to choose their phone composition instead.
 * A zero-import leaf so the title can ask it on its first frame without pulling the mobile deck.
 */
export function isPhoneLayout(documentLike = globalThis.document, win = globalThis.window) {
  const on = documentLike?.documentElement?.dataset?.sfMobile === '1';
  return on && Math.min(win?.innerWidth || 0, win?.innerHeight || 0) <= 600;
}
