export function withDebugFlight(url) {
  const u = new URL(url);
  u.searchParams.set('debug', 'flight');
  // main.js installs eventTrace only on explicit opt-in, even in a debug build.
  u.searchParams.set('trace', '1');
  // This probe reads authoritative scenario state and stages the onboarding time boundary
  // on the worker lane — the only simulation that ships.
  u.searchParams.set('simLane', 'worker');
  return String(u);
}
