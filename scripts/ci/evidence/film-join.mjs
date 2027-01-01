// Joins the drawn frames of one moment into a strip of twelve pictures and a short clip, each with a grey copy.
// Used by live-powers.mjs on its own thread, so that joining one moment does not hold up the filming of the next.
// The clip is an animated PNG: a browser plays it, and the boot job already uploads every PNG. Each frame stays up for
// the game time it covers, so the clip runs at the speed of the game however slowly it was drawn.
// Flat HUD and floor that did not change cost nothing: such a pixel is left clear over the frame before it.
import { crc32 } from 'node:zlib';
import { isMainThread, parentPort, workerData } from 'node:worker_threads';
import { PNG } from 'pngjs';

export const STRIP = Object.freeze({ pictures: 12, across: 3, width: 640, height: 360 });
export const CLIP = Object.freeze({ width: 480, height: 270, endS: 0.6 });
// A software frame is full of noise that no eye sees and every byte pays for.
const KEEP = 0xfc, GREY_KEEP = 0xfc, SAME = 4;

/** `crop` [width, height] of the middle of a picture, brought down to width x height. Three bytes a pixel. */
export function shrink(image, [cw, ch], width, height) {
  const out = new Uint8Array(width * height * 3), { data, width: w, height: h } = image;
  cw = Math.min(cw, w); ch = Math.min(ch, h);
  const x0 = (w - cw) >> 1, y0 = (h - ch) >> 1;
  for (let y = 0, o = 0; y < height; y++) {
    const top = y0 + Math.floor(y * ch / height), foot = Math.max(top + 1, y0 + Math.ceil((y + 1) * ch / height));
    for (let x = 0; x < width; x++, o += 3) {
      const left = x0 + Math.floor(x * cw / width), end = Math.max(left + 1, x0 + Math.ceil((x + 1) * cw / width));
      let r = 0, g = 0, b = 0, n = 0;
      for (let v = top; v < foot; v++) for (let u = left, i = (v * w + left) * 4; u < end; u++, i += 4, n++) { r += data[i]; g += data[i + 1]; b += data[i + 2]; }
      out[o] = r / n; out[o + 1] = g / n; out[o + 2] = b / n;
    }
  }
  return out;
}

/** Which of `count` frames go in the strip: the first, the last and the rest spread evenly between. */
export function pickFrames(count, pictures = STRIP.pictures) {
  if (count <= pictures) return Array.from({ length: count }, (_, i) => i);
  return Array.from({ length: pictures }, (_, i) => Math.round(i * (count - 1) / (pictures - 1)));
}

// Three by five, one octal digit a row.
const DIGITS = { 0: '75557', 1: '26227', 2: '71747', 3: '71717', 4: '55711', 5: '74717', 6: '74757', 7: '71122', 8: '75757', 9: '75717', '-': '00700', '+': '02720' };
function label(out, width, x0, y0, text, size = 3) {
  const dot = (x, y, v) => { const o = (y * width + x) * 3; out[o] = out[o + 1] = out[o + 2] = v; };
  for (let y = 0; y < 7 * size; y++) for (let x = 0; x < (text.length * 4 + 1) * size; x++) dot(x0 + x, y0 + y, 0);
  [...text].forEach((c, i) => [...DIGITS[c]].forEach((row, r) => {
    for (let bit = 0; bit < 3; bit++) if (row >> (2 - bit) & 1) {
      for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) dot(x0 + (1 + i * 4 + bit) * size + x, y0 + (1 + r) * size + y, 255);
    }
  }));
}

const grey = (px, o) => (px[o] * 0.2126 + px[o + 1] * 0.7152 + px[o + 2] * 0.0722) & GREY_KEEP;

/** A PNG of three-byte pixels, in colour or in grey. With `before`, a pixel like the last frame's is left clear. */
function encode(px, width, height, isGrey, before = null, clear = false) {
  const size = isGrey ? 1 : 3, bpp = size + (clear ? 1 : 0);
  const data = Buffer.alloc(width * height * bpp);
  for (let i = 0, o = 0, d = 0; i < width * height; i++, o += 3, d += bpp) {
    if (before) {
      if (Math.abs(px[o] - before[o]) <= SAME && Math.abs(px[o + 1] - before[o + 1]) <= SAME && Math.abs(px[o + 2] - before[o + 2]) <= SAME) continue;
      before[o] = px[o]; before[o + 1] = px[o + 1]; before[o + 2] = px[o + 2];
    }
    if (isGrey) data[d] = grey(px, o);
    else { data[d] = px[o] & KEEP; data[d + 1] = px[o + 1] & KEEP; data[d + 2] = px[o + 2] & KEEP; }
    if (clear) data[d + size] = 255;
  }
  const colorType = (isGrey ? 0 : 2) + (clear ? 4 : 0);
  return PNG.sync.write({ width, height, data }, { colorType, inputColorType: colorType, inputHasAlpha: clear, deflateLevel: 6, ...(clear && { filterType: before ? 0 : 4 }) });
}

const chunk = (type, body) => {
  const out = Buffer.alloc(body.length + 12);
  out.writeUInt32BE(body.length, 0);
  out.write(type, 4, 'latin1');
  body.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, body.length + 8)), body.length + 8);
  return out;
};
function* chunksOf(png) {
  for (let at = 8; at < png.length;) {
    const size = png.readUInt32BE(at);
    yield [png.toString('latin1', at + 4, at + 8), png.subarray(at + 8, at + 8 + size)];
    at += size + 12;
  }
}

/** PNG stills of one size into an animated one. `delays` in milliseconds. It plays for ever. */
export function animate(stills, delays) {
  const word = (...v) => { const b = Buffer.alloc(v.length * 4); v.forEach((n, i) => b.writeUInt32BE(n, i * 4)); return b; };
  const head = [...chunksOf(stills[0])].find(([type]) => type === 'IHDR')[1];
  const out = [stills[0].subarray(0, 8), chunk('IHDR', head), chunk('acTL', word(stills.length, 0))];
  let order = 0;
  stills.forEach((png, i) => {
    const tail = Buffer.alloc(6);
    tail.writeUInt16BE(Math.max(20, Math.round(delays[i])), 0);
    tail.writeUInt16BE(1000, 2);
    tail[5] = i ? 1 : 0; // laid over the frame before
    out.push(chunk('fcTL', Buffer.concat([word(order++, head.readUInt32BE(0), head.readUInt32BE(4), 0, 0), tail])));
    const body = Buffer.concat([...chunksOf(png)].filter(([type]) => type === 'IDAT').map(([, data]) => data));
    out.push(i ? chunk('fdAT', Buffer.concat([word(order++), body])) : chunk('IDAT', body));
  });
  out.push(chunk('IEND', Buffer.alloc(0)));
  return Buffer.concat(out);
}

/**
 * `frames` are { png, step }, in order, `step` counted in steps of game time from the press. Answers the four pictures
 * and the steps shown in the strip.
 */
export function joinFrames(frames, { crop = [1280, 720] } = {}) {
  const chosen = new Map(pickFrames(frames.length).map((frame, seat) => [frame, seat]));
  const { across, width, height } = STRIP, rows = Math.ceil(chosen.size / across), wide = across * width;
  const strip = new Uint8Array(wide * rows * height * 3);
  const stills = [[], []], before = [null, null];
  frames.forEach(({ png, step }, i) => {
    const image = PNG.sync.read(Buffer.from(png));
    const seat = chosen.get(i);
    if (seat != null) {
      const cell = shrink(image, crop, width, height);
      label(cell, width, 6, 6, (step < 0 ? '' : '+') + step);
      const left = (seat % across) * width, top = Math.floor(seat / across) * height;
      for (let y = 0; y < height; y++) strip.set(cell.subarray(y * width * 3, (y + 1) * width * 3), ((top + y) * wide + left) * 3);
    }
    const small = shrink(image, crop, CLIP.width, CLIP.height);
    for (const isGrey of [0, 1]) {
      stills[isGrey].push(encode(small, CLIP.width, CLIP.height, !!isGrey, before[isGrey], true));
      before[isGrey] ??= Uint8Array.from(small);
    }
  });
  const delays = frames.map(({ step }, i) => i + 1 < frames.length ? (frames[i + 1].step - step) * 1000 / 60 : CLIP.endS * 1000);
  const picture = isGrey => encode(strip, wide, rows * height, isGrey);
  return { strip: picture(false), stripGrey: picture(true), clip: animate(stills[0], delays), clipGrey: animate(stills[1], delays),
    steps: [...chosen.keys()].map(i => frames[i].step) };
}

if (!isMainThread && workerData?.joinFilm) parentPort.postMessage(joinFrames(workerData.frames, workerData.options));
