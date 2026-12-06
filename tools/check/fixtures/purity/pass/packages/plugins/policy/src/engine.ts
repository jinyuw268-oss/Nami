// 不在清单目录里：引擎可以用时钟（经注入的接口，这里只是样例）。
import { decide } from './pure/decide.js';
export const engine = { decide, at: Date.now() };
