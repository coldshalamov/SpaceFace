import { ChartCamera } from './chartCamera.js';
import { collectChartMarks } from './chartLayers.js';

const flightFramings = new WeakMap();

export function flightChartFraming(state) {
  return state && flightFramings.get(state) || null;
}

const STATIC_LAYERS = ['rock-fields', 'stations', 'hazards'];

/** The flight well uses the chart's projection and terrain at the ship's position. */
export function createChartMinimap({ model, view }) {
  let camera = null;
  return {
    draw(g, { pose, sizePx, headingUp = false, spanWU = 5000, state = null }) {
      const width = typeof sizePx === 'number' ? sizePx : sizePx.width;
      const height = typeof sizePx === 'number' ? sizePx : sizePx.height;
      const pos = pose?.pos || pose || {};
      camera = new ChartCamera({ focusGlobal: { x: pos.x || 0, z: pos.z || 0 }, spanWU, minSpanWU: 1 });
      if (state) flightFramings.set(state, { focusGlobal: { ...camera.focusGlobal }, spanWU: camera.spanWU });
      const viewport = { x: 0, y: 0, width, height };
      const marks = collectChartMarks(model, 'local', camera, { layerIds: STATIC_LAYERS });
      g.save();
      g.beginPath();
      g.rect(0, 0, width, height);
      g.clip();
      if (headingUp) {
        g.translate(width / 2, height / 2);
        g.rotate(-(Number(pose?.rot) || 0));
        g.translate(-width / 2, -height / 2);
      }
      view.draw(g, { model, camera, viewport, liveMarks: false, rangeRings: false });
      g.restore();
      return marks;
    },
    framing() {
      return camera ? { focusGlobal: { ...camera.focusGlobal }, spanWU: camera.spanWU } : null;
    },
  };
}
