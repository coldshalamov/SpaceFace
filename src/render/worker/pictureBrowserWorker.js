import { createPictureWorkerHost } from './pictureWorkerHost.js';
import { loadShippedPictureRecipe, prepareThreePicture } from './threePicturePipeline.js';
import { ADVENTURE_FLIGHT_PICTURE_RECIPE } from '../runtimeWorkers.js';

const entryUrl = new URL(import.meta.url);
const retail = typeof __SPACEFACE_PRODUCTION__ !== 'undefined' && __SPACEFACE_PRODUCTION__ === true;
const sourceRecipes = !retail && entryUrl.searchParams.get('__sf_picture') === '1';
const loadRecipe = module => {
  const shipped = loadShippedPictureRecipe(module);
  if (shipped) return shipped;
  if (!sourceRecipes || typeof module !== 'string') return null;
  const url = new URL(module, import.meta.url);
  if (url.origin !== entryUrl.origin) return null;
  url.searchParams.set('__sf_picture', '1');
  return import(url.href);
};
const receive = createPictureWorkerHost({
  prepare(options) {
    // Buffer resize forensics are realm-wide. Keep this opt-in in the dedicated worker
    // where retiring the endpoint also retires its diagnostics and renderer.
    if (options.recipe?.module === ADVENTURE_FLIGHT_PICTURE_RECIPE && options.recipe.data?.observeFailure) {
      globalThis.__SF_BUFFER_RESIZE_DIAG__ = true;
    }
    return prepareThreePicture(options, loadRecipe);
  },
  post: message => self.postMessage(message),
});
self.addEventListener('message', event => receive(event.data));
