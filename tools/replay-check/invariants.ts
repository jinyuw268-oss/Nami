// Table of non-variant (01 Section 10): Number, start-up phase. Semantic and "how to check" is 01, only registered here verify The metadata for reporting.
// Four of the four entries written at the pre-check phase are: not_applicable No leaks.

/** 01 Version string above section 10; the table is lifted as soon as it is changed, and the report shows which version of the rule was used.*/
export const INVARIANTS_VERSION = '4';

export interface InvariantSpec { id: string; fromStage: number; title: string }

export const INVARIANTS: readonly InvariantSpec[] = Object.freeze([
  { id: 'I-01', fromStage: 1, title: '只追加：序号连续、哈希链完整、触发器在' },
  { id: 'I-02', fromStage: 1, title: '每条合乎事件目录' },
  { id: 'I-03', fromStage: 1, title: '引起它的事件在它之前' },
  { id: 'I-04', fromStage: 1, title: '每次状态变化都有依据' },
  { id: 'I-05', fromStage: 1, title: '“已完成”只来自系统观察' },
  { id: 'I-06', fromStage: 2, title: '先确认后开工' },
  { id: 'I-07', fromStage: 1, title: '不重复派活' },
  { id: 'I-08', fromStage: 1, title: '先判定后执行' },
  { id: 'I-09', fromStage: 1, title: '任何档位都不代付款、不抹盘' },
  { id: 'I-10', fromStage: 1, title: '默认档的高风险类先问' },
  { id: 'I-11', fromStage: 1, title: '成对结束' },
  { id: 'I-12', fromStage: 4, title: '桌面同时只有一个租约' },
  { id: 'I-13', fromStage: 4, title: '接管期间不动' },
  { id: 'I-14', fromStage: 2, title: '停止后不再动' },
  { id: 'I-15', fromStage: 2, title: '权限不超过上级' },
  { id: 'I-16', fromStage: 8, title: '受保护位置的替换都经你确认' },
  { id: 'I-17', fromStage: 1, title: '密钥不进记录' },
  { id: 'I-18', fromStage: 1, title: '大块内容引用有效' },
  { id: 'I-19', fromStage: 2, title: '来源性质受限' },
  { id: 'I-20', fromStage: 1, title: '模型输入可追溯' },
  { id: 'I-21', fromStage: 1, title: '时间不倒退' },
  { id: 'I-22', fromStage: 1, title: '输出片段完整' },
  { id: 'I-23', fromStage: 4, title: '先观察' },
  { id: 'I-24', fromStage: 4, title: '辅助程序日志与记录一致' },
  { id: 'I-25', fromStage: 2, title: '证据可重算' },
  { id: 'I-26', fromStage: 2, title: '交接字段一致' },
  { id: 'I-27', fromStage: 8, title: '第三方事件类型带自己的前缀' },
].map((spec) => Object.freeze(spec)));

export const INVARIANT_IDS: ReadonlySet<string> = new Set(INVARIANTS.map((spec) => spec.id));
