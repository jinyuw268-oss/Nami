// 工具结果太大（04 第 4.4 节）：放进上下文的截取、read_result 分段读取。归 E2（分工计划第 13.6 节）。
export { fitBatch, fitToolResult, RESULT_LIMITS, type ResultLimits } from './fit.js';
export { isMessageRef, parseMessageRef, parseResultRef, READ_RESULT_MAX, sliceResult, type ResultSlice } from './slice.js';
export { readResultTool, type ReadResultArgs, type ReadResultDeps } from './read-result.js';
