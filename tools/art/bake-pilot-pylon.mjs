// node --max-old-space-size=1024 tools/art/bake-pilot-pylon.mjs
import { bakeCastings } from './castings.mjs';

await bakeCastings('pilot-pylon', 'ships/pilotPylon');
