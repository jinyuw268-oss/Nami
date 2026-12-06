// 页面入口（build:ui 的入口）：把浏览器环境和推算模型交给 startApp。本文件不直接碰浏览器，
// 浏览器的一切在 clock/browserEnv.ts。
import { browserDeps } from './clock/browserEnv.js';
import { startApp } from './main.js';
import { worldModel } from './store/worldModel.js';

const deps = browserDeps();
startApp({ ...deps, world: worldModel, probe: { expose: deps.exposeProbe, worldOf: (world) => world } });
