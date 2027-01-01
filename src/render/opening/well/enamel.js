import * as T from 'three';

// One atlas for all the pressed plates. Rows run from the bottom in UV space.
const digits = [0x7b6f, 0x2492, 0x73e7, 0x73cf, 0x5bc9, 0x79cf, 0x79ef, 0x7249, 0x7bef, 0x7bcf];
export function enamel() {
  const height = 9 * 64; // 33 plates at four per row.
  const pixels = new Uint8Array(512 * height * 4);
  const map = new T.DataTexture(pixels, 512, height);
  map.colorSpace = T.SRGBColorSpace;
  map.generateMipmaps = true;
  map.magFilter = T.LinearFilter;
  map.minFilter = T.LinearMipmapLinearFilter;
  map.needsUpdate = true;
  const material = new T.MeshStandardMaterial({ map, roughness: .39 });
  let slot = 0;
  return n => {
    const left = slot % 4 * 128, bottom = Math.floor(slot++ / 4) * 64;
    const label = String(n).padStart(3, '0');
    for (let y = 0; y < 64; y++) for (let x = 0; x < 128; x++) {
      const u = x - 20, v = y - 12;
      const edge = Math.min(x, 127-x, y, 63-y);
      const index = ((bottom+y)*512 + left+x)*4;
      const bit = Math.floor(v/8)*3 + 2 - Math.floor(u%32/8);
      const ink = u >= 0 && u%32 < 24 && v >= 0 && v < 40 &&
        (digits[label[Math.floor(u/32)]] & (1 << bit));
      const chip = Math.sin(x*.31+y+n) + Math.cos(x*.2-y*.43) + Math.sin(index*47);
      const bolt = (Math.abs(x-64)-55)**2 + (y-32)**2 < 10;
      const rgb = bolt || edge < 2 + chip*1.65 ? 0x77624c :
        ink || edge === 6 ? 0xe6dabb : 0x541f1b;
      pixels[index] = rgb >> 16;
      pixels[index+1] = rgb >> 8;
      pixels[index+2] = rgb;
      pixels[index+3] = 255;
    }
    const geometry = new T.PlaneGeometry(5.6, 2.8);
    const uv = geometry.attributes.uv;
    for (let i = 0; i < 4; i++) uv.setXY(i, (left+1+126*uv.getX(i))/512, (bottom+1+62*uv.getY(i))/height);
    return { geometry, material };
  };
}
