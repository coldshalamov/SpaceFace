import * as nodeModule from 'node:module';
import { resolve } from './resolveThree.mjs';

if (nodeModule.registerHooks) nodeModule.registerHooks({ resolve });
else nodeModule.register('./resolveThree.mjs', import.meta.url);
