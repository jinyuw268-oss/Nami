// writer/：内置适配层的写入一侧（01 第 6.5、6.7 节）：写入队列、盖章、按目录校验、guard、密钥检查、成组提交、写入失败即停。
// 归 B2（分工计划 13.2、13.6 节，P1-08a），对 contracts 的 JournalStore 写。
export { StoreBlobs, type StoreBlobsOptions } from './blobs.js';
export { AppendError, JOURNAL_WRITE_FAILED } from './errors.js';
export { JournalWriter, type CommitListener, type JournalWriterOptions } from './journal-writer.js';
export { producerOf, type WriterProjection } from './seal.js';
