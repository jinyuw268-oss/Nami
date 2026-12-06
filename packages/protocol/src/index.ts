// @product/protocol：线上格式：事件信封与事件目录、各种标识、本机接口的消息、推送帧、插件消息、辅助程序指令，以及运行时校验（00 第 4.1 节；01、02、06、08 各管自己那部分）。
// 下面每个子目录是一个分区，各线只改自己的分区（分工计划第 6.1 节）。
export * from './schema.js';
export * from './json.js';
export * from './canonical.js';
export * from './ids.js';
export * from './envelope.js';
export * from './vocabulary.js';
export * from './catalog.js';
export * from './events/index.js';
export * from './labels.js';
export * from './secret-patterns.js';
export * from './node-args.js';
export * from './file-name.js';
export * from './platform/index.js';
export * from './api/index.js';
export * from './pipe/index.js';
