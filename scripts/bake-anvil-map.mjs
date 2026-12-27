// Regenerate the fixed adventure site's albedo. Geometry UVs, first-frame
// fallback and this released map all use the same projection and seed.
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { PLANET_SITE } from '../src/data/planets.js';
import { preparedPlanetSurfaceUrl } from '../src/render/planetDetailLibrary.js';
import { paintPlanetSurface } from '../src/render/planetSiteVisual.js';

const width = 1024, height = width / 2;
const data = new Uint8ClampedArray(width * height * 4);
paintPlanetSurface(data, width, PLANET_SITE.planetType, PLANET_SITE.seed);
const url = preparedPlanetSurfaceUrl({ ...PLANET_SITE, siteId: PLANET_SITE.id });
if (!url) throw new Error('No authored map registered for the current planet seed.');
const path = fileURLToPath(new URL('..' + url, import.meta.url));
const { size } = await sharp(data, { raw: { width, height, channels: 4 } })
  .webp({ quality: 95, smartSubsample: true, effort: 2 }).toFile(path);
console.log(`${path} (${size} bytes, seed ${PLANET_SITE.seed})`);
