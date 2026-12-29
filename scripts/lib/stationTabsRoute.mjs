import { GAME_MOTION_DEFAULT_VERSION } from '../../src/core/graphicsProfileBootstrap.js';
import { readVisualFlight } from './visualProbeFlight.mjs';

// Unversioned System was the legacy default. Boot migrates it to Full.
// A player choosing System today writes the current preference version.
export function stationTabsProfile() {
  return { version: 1, updatedAt: new Date().toISOString(), settings: { accessibility: {
    motionPreference: 'system', motionDefaultVersion: GAME_MOTION_DEFAULT_VERSION,
    firstLightOffered: true, firstLightChoice: 'kept',
  } } };
}

// Flight mode starts under the loading screen. A player can dock only after
// that screen has handed the first submitted picture and input back to flight.
export async function dockFromPlayableFlight(page, timeout) {
  const flight = await page.waitForFunction(readVisualFlight, null, { timeout });
  if (flight.failed) throw new Error(flight.failed);
  return page.evaluate(() => {
    const sf = window.SF;
    const station = sf.state.entityList && sf.state.entityList.find((e) =>
      e && e.alive !== false && e.type === 'station' && e.data && e.data.stationId && !e.data.isGate);
    if (!station) throw new Error('No dockable station entity found in first-session sector');
    sf.bus.emit('dock:docked', { stationId: station.data.stationId });
    return { stationId: station.data.stationId };
  });
}

// The dock mounts under the arrival fade. Measure the live hitbox again at
// each poll, without generating a pointer event or moving to a different point.
export function readMarketHitbox(diagnose) {
  const tile = document.querySelector('[data-screen="station"] .sx-tile[data-nav="market"]');
  if (!tile) return false;
  const { x, y, width, height } = tile.getBoundingClientRect();
  const hit = document.elementFromPoint(x + width / 2, y + height / 2);
  if (width > 0 && height > 0 && hit && tile.contains(hit)) return { x, y, width, height };
  if (!diagnose) return false;
  return { x, y, width, height, blocker: hit && {
    tag: hit.tagName, id: hit.id, className: String(hit.className?.baseVal || hit.className || '').slice(0, 160),
  } };
}
