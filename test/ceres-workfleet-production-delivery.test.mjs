// The second half of ceres-workfleet-production-cycle: from between the rails to the receiver, and Continue there.
import test from 'node:test';
import {proveDelivery} from './helpers/ceresCrewHalfway.mjs';

test('seed48 production crew seats, carries and secures the plate from the halfway save, and Continue keeps it',
  ()=>proveDelivery(48,[[-600,-950],[1600,-950],[2200,-950],[2200,-100],[1400,-100],[1400,-950]]));
