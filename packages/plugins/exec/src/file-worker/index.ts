// 文件工作进程（06 第 3.2 节）：每个 Agent 一个长期运行的 Node 进程，经沙箱启动器启动，文件工具都由它执行。
// 归 F 线 P1-20（分工计划第 13.1 节）。main.ts 是进程入口，不从这里转出（转出就会在加载包时开始读标准输入）。
export { BACKUP_DIR_NAME, READY_LINE, encodeLine, fsOpResultSchema, fsOpSchema, workerReadySchema, workerRequestSchema, workerResponseSchema, type WorkerRequest, type WorkerResponse } from './wire.js';
export { runFileWorker, type WorkerIo } from './worker.js';
export { FileWorkerSession } from './client.js';
export { FileWorkerExecutor, type FileWorkerExecutorDeps, type FsWorkerPolicySource } from './executor.js';
