// 原地打转（04 第 4.7 节）：调用指纹、结果指纹、三条规则的提醒与判定卡住。归 E2（分工计划第 13.6 节）。
export {
  callFingerprint, failingWarningNotice, LOOP_THRESHOLDS, LOOP_WINDOW, LoopGuard, loopWarningNotice, resultFingerprint, type LoopCall, type LoopThresholds,
} from './guard.js';
