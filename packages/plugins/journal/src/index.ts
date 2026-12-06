// @product/journal：执行记录：写入、查询、订阅、大块内容、保存策略、服务端的实时推算、派生数据（00 第 4.1 节；01）。
// 分区（分工计划 13.2、13.6 节）：writer/、read/ 归 B2；store/、derived/ 归 B。本文件、package.json、tsconfig.json 归 B。
export * from './writer/index.js';
export * from './read/index.js';
export * from './store/index.js';
export * from './derived/index.js';
export * from './plugin.js';
