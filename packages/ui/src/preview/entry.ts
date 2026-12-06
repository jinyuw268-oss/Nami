// 预览入口（只有 dev:ui -- --preview --sample 打的预览包用它，正式构建的入口是 ../entry.ts）：和正式入口一样把浏览器环境和推算模型交给 startApp，
// 只是客户端换成静态客户端，数据是预览包构建时写进来的样例（全局常量 __SAMPLE_DATA__，由 tools/dev-ui.ts 在打包时代换，样例本身在 tools/ui-sample，不在本包里）。
import { browserDeps } from '../clock/browserEnv.js';
import { startApp } from '../main.js';
import { worldModel } from '../store/worldModel.js';
import { applyPreviewOpen, parsePreviewOpen } from './openParams.js';
import { createStaticClient, type StaticData } from './staticClient.js';

/** 打包时由 esbuild 的 define 代换成样例数据（预览包专用；正式构建不引用本文件）。 */
declare const __SAMPLE_DATA__: StaticData;

const open = parsePreviewOpen(globalThis.location.search);
const deps = browserDeps();
startApp({
  ...deps, world: worldModel, probe: { expose: deps.exposeProbe, worldOf: (world) => world }, createClient: () => createStaticClient(__SAMPLE_DATA__),
  onStore: (store) => { store.local((state) => applyPreviewOpen(state, open)); },
});
