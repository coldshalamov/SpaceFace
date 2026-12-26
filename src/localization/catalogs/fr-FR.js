// Shipped French catalog. Lazy translation-pipeline catalog; materializes on first use.
import { deferredCatalog } from '../pipeline.js';

export const messages = deferredCatalog('fr-FR');
export default messages;
