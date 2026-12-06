// 设置里“模型”一页的固定文字（07 第 11.1 节）。全是系统写的字；【暂定】措辞用户看过以后可以再调。
// 问题码（ModelSummary.problems，03 第 3.1 节表下）和失败种类（03 第 6.1 节“摘要”一栏）给程序用，界面按下面的表写中文；
// 不认识的问题码写“这个模型暂时不能用”，原码放在“原文”下。
import type { ConnectionTestReport, ModelFailureKind } from '@product/protocol';

export const MODELS_TEXTS = Object.freeze({
  title: '模型',
  note: '这个版本只能用预置的 DeepSeek。填上你自己的密钥、选一个默认模型，Agent 就用它干活；费用由你直接付给服务商。',
  loadFailed: '读不到预置的服务商：',
  keyTitle: '密钥',
  keySet: '已设置',
  keyMissing: '还没有设置',
  keyLocked: '密钥库无法解锁，请重新输入密钥',
  keyPlaceholder: '粘贴密钥',
  keySave: '保存密钥',
  keySaving: '正在保存…',
  keyNote: '密钥只存在这台电脑上，保存后任何界面都不再显示它；未使用系统钥匙串。',
  keyHelp: (url: string): string => `到哪里取密钥：${url}`,
  modelTitle: '默认模型',
  modelNote: '跟随默认模型的 Agent（比如“助手”）用这个模型；没设默认模型时，交给它的任务会被拦下。',
  isDefault: '现在的默认模型',
  setDefault: '设为默认模型',
  images: { yes: '能看图', no: '不能看图', unknown: '不知道能不能看图' },
  testTitle: '测试连接',
  test: '测试连接',
  testNeedsKey: '先填密钥',
  testWhich: (name: string): string => `测的是：${name}`,
  testAccepted: '已受理，结果以记录为准；依次测流式文字、工具调用、看图三项，可能要十几秒到半分钟。',
  testDone: (at: string): string => `测试结果（${at}）`,
  testUnfinished: '上次测试没做完，请再测一次',
  observed: '模型回的话（未核实）：',
  raw: '原文：',
  // 服务商在错误体里写的原话。不是系统核实过的原因。
  unverifiedMessage: '原文（未核实）：',
  needsConfig: '先填密钥，这家服务商才会出现在可用的模型里',
  // 对话视图里去这一页的入口（07 第 11.1 节）。
  noDefault: '还没有设默认模型：跟随默认模型的 Agent（比如“助手”）接到的任务会被拦下。',
  defaultUnusable: (problems: string): string => `默认模型现在用不了：${problems}`,
});

const PROBLEM_TEXT: Readonly<Record<string, string>> = Object.freeze({
  no_context_window: '不知道这个模型一次能读多少内容（缺上下文长度）',
  // 没有密钥照 03 第 6.1 节摘要写这四个字（07 阶段 1 的模型页）。
  no_credentials: '未配置密钥',
  disabled: '这家服务商已停用',
  key_store_locked: '密钥库无法解锁，请重新输入密钥',
  wire_missing: '这个版本还用不了这家服务商的接口写法',
  not_configured: '这个模型不在已配置的模型里',
});

export const UNKNOWN_PROBLEM = '这个模型暂时不能用';

/** 一个问题码的中文；不认识的码 known 为假，界面写“这个模型暂时不能用”，把原码放在“原文”下。 */
export function problemText(code: string): { readonly text: string; readonly known: boolean } {
  const text = PROBLEM_TEXT[code];
  return text === undefined ? { text: UNKNOWN_PROBLEM, known: false } : { text, known: true };
}

/** 03 第 6.1 节“摘要”一栏。 */
const FAILURE_TEXT: Readonly<Record<ModelFailureKind, string>> = Object.freeze({
  network: '模型连接中断', timeout: '模型连接中断', rate_limit: '被服务商限流', overloaded: '服务商繁忙',
  quota: '余额不足或已到花费上限', auth: '密钥无效或没有权限', not_found: '找不到这个模型或地址',
  invalid_request: '请求被服务商拒绝（参数不兼容）', context_overflow: '输入超过模型上下文', refused: '服务商拒绝了这次请求',
  protocol: '无法解析服务商的返回（兼容问题）', http: '服务商返回错误', missing_credentials: '未配置密钥',
  config_incomplete: '模型配置不完整', capability_missing: '该模型不支持看图或调用工具',
  cancelled: '已取消', interrupted: '因本机服务重启而中断',
});

export type TestItem = keyof ConnectionTestReport['results'];
export const TEST_ITEMS: readonly TestItem[] = Object.freeze(['stream', 'tools', 'images']);
export const TEST_ITEM_TEXT: Readonly<Record<TestItem, string>> = Object.freeze({ stream: '流式文字', tools: '工具调用', images: '看图' });

/** 一项结果写成一句话：通过；没通过加系统写的提示；出错按失败种类写（看图一项标着不能看图的写“没测”，D 定）；没测。 */
export function testResultText(item: TestItem, result: ConnectionTestReport['results'][TestItem]): string {
  switch (result.outcome) {
    case 'pass': return '通过';
    case 'fail': return result.hint === undefined ? '没通过' : `没通过：${result.hint}`;
    case 'skipped': return '没测';
    case 'error':
      if (item === 'images' && result.failure === 'capability_missing') return '这个模型标着不能看图，没测';
      return result.failure === undefined ? '出错' : `出错：${FAILURE_TEXT[result.failure]}`;
  }
}
