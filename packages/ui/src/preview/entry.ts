// Preview Entry (only)dev:ui -- --preview --sample The preview package is used, the official building entrance is../entry.ts: Hand over the browser environment and extrapolation model as in the official entrance startApp,
// Just a static client, the data is a sample written in the preview package construction (global constant)__SAMPLE_DATA__by tools/dev-ui.ts In the age of packing, the sample itself is tools/ui-sample It's not in this bag.
import { browserDeps } from '../clock/browserEnv.js';
import { startApp } from '../main.js';
import { worldModel } from '../store/worldModel.js';
import { applyPreviewOpen, parsePreviewOpen } from './openParams.js';
import { createStaticClient, type StaticData } from './staticClient.js';

/** Packing by esbuild It's...define Substitute to sample data (preview package is specific; formal build does not refer to this document).*/
declare const __SAMPLE_DATA__: StaticData;

const open = parsePreviewOpen(globalThis.location.search);
const deps = browserDeps();
startApp({
  ...deps, world: worldModel, probe: { expose: deps.exposeProbe, worldOf: (world) => world }, createClient: () => createStaticClient(__SAMPLE_DATA__),
  onStore: (store) => { store.local((state) => applyPreviewOpen(state, open)); },
});
