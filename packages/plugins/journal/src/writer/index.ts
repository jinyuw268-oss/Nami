// writer/: the written side of the inner symmetry (01 Section 6.5, 6.7): write in queue, stamp, check by directory, guard, key check, group submission, write or stop.
// Return B2 (Section 13.2, 13.6 of the division of labour plan, P1-08a)..right.contracts It's...JournalStore Write.
export { StoreBlobs, type StoreBlobsOptions } from './blobs.js';
export { AppendError, JOURNAL_WRITE_FAILED } from './errors.js';
export { JournalWriter, type CommitListener, type JournalWriterOptions } from './journal-writer.js';
export { producerOf, type WriterProjection } from './seal.js';
