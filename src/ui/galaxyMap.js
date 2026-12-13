// The full-screen chart lives in ./chart/chartScreen.js. This alias is kept only for the radar's
// map-parity bridge (src/ui/radar.js imports this path by literal); it is deleted together with
// radar.js (fh2-x-minimap-retire-radar). Nothing else imports it.
export { chartScreen as galaxyMapScreen } from './chart/chartScreen.js';
