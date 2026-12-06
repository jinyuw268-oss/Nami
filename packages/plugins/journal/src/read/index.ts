// read/：内置适配层的读取一侧（01 第 6.5、7.2、8.1、9.1 节）：view、subscribe、snapshot、重启补齐。
// 归 B2（分工计划 13.2、13.6 节，P1-10a）；订阅跟着写入一侧成组提交后的通知走。
export { BuiltinJournal, openBuiltinJournal, type BuiltinJournalOptions } from './builtin-journal.js';
export { stateAt, type SnapshotCache, type SnapshotStore } from './catch-up.js';
export { readPages, READ_PAGE } from './pages.js';
