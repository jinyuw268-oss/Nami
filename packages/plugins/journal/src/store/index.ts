// store/：内置的存储实现（01 第 6.1 至 6.4、6.7 节），以后在这里实现 contracts 的 JournalStore。归 B（分工计划 13.2 节，P1-08b）。
// 同属存储一侧、也归 B 的还有先写好的 ../sqlite/（事实文件与触发器）、../blobs/（大块内容文件）、../chain.ts（哈希链）；
// writer/、read/ 只引用它们，不改。
export { openFactsReader, type FactsReader, type ReadEvent } from './reader.js';
export { SqliteJournalStore } from './sqlite-store.js';
export { eventHash, verifyChain, type ChainCheck } from '../chain.js';
export { FactsFile, type InsertResult, type ReadRange } from '../sqlite/facts.js';
export { toRow, type EventRow } from '../sqlite/row.js';
