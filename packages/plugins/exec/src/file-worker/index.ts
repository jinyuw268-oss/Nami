// Documentation process (06 Section 3.2): Each Agent A long-run one.Node Process, start with the Sandbox Launcher, which executes the file tools.
// Return F Line P1-20 (Section 13.1 of the division of labour plan)main.ts It's the process entrance, not the exit.
export { BACKUP_DIR_NAME, READY_LINE, encodeLine, fsOpResultSchema, fsOpSchema, workerReadySchema, workerRequestSchema, workerResponseSchema, type WorkerRequest, type WorkerResponse } from './wire.js';
export { runFileWorker, type WorkerIo } from './worker.js';
export { FileWorkerSession } from './client.js';
export { FileWorkerExecutor, type FileWorkerExecutorDeps, type FsWorkerPolicySource } from './executor.js';
