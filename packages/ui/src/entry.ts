// Page Entry (%2)build:ui: Hand over the browser environment and the extrapolation model to the startApp... this document does not touch the browser directly,
// Everything in the browser is in the...clock/browserEnv.ts.
import { browserDeps } from './clock/browserEnv.js';
import { startApp } from './main.js';
import { worldModel } from './store/worldModel.js';

const deps = browserDeps();
startApp({ ...deps, world: worldModel, probe: { expose: deps.exposeProbe, worldOf: (world) => world } });
