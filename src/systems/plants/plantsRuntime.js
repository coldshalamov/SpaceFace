// Synchronous Node fixtures and explicit same-realm tools use both generated
// groups. The simulation worker imports only the selected group at world init.
import { bindPlants } from '../../runtime/plantRuntime.js';
import flight from '../../runtime/flightPlants.js';
import swarm from '../../runtime/swarmPlants.js';

export { FLIGHT_PLANT_STRIDE, flightPlantPhase } from '../../runtime/plantRuntime.js';
export const plantsRuntime = bindPlants(flight, swarm);
export const PLANT_COUNT = plantsRuntime.children.length;
export default plantsRuntime;
