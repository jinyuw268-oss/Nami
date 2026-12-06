// @product/protocol Online format: Event envelopes and incident catalogues, various identifications, messages from the machine interface, frame push, plugin messages, supporting program instructions, and running time verification (00 Section 4.1; 01,02,06,08, each minding its own section).
// Each subdirectories below is a partition, with lines changing only their own partitions (section 6.1 of the division of labour plan).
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
