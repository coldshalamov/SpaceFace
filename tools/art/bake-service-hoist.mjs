// node --max-old-space-size=1024 tools/art/bake-service-hoist.mjs
import { bakeCastings } from './castings.mjs';

await bakeCastings('service-hoist', 'serviceHoist');
