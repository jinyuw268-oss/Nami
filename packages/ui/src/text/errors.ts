// 错误码到文字（07 第 3.3 节的表）。只用系统写的字；服务器给的 message 只在“状态刚变了”和领域校验失败这两处带上，
// 且那是本机服务自己的守卫说明，不是模型写的文字。带 next 的，界面在文字旁给一个去处。
import { ApiError, unauthenticatedReason } from '@product/client';
import { alreadyResolvedDetails, type ApprovalResolutionSummary, type EpochMs, type UnauthenticatedReason } from '@product/protocol';
import { SCOPE_TEXT } from './approval.js';
import { problemText } from './models.js';

export interface ErrorView {
  readonly text: string;
  /** 文字旁的去处：登录页、设为默认模型、默认模型所属服务商的设置。 */
  readonly next?: 'login' | 'set_default_model' | 'model_settings';
}

function detailString(error: ApiError, key: string): string | undefined {
  const value = error.details?.[key];
  return typeof value === 'string' ? value : undefined;
}

function detailNumber(error: ApiError, key: string): number | undefined {
  const value = error.details?.[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function detailStrings(error: ApiError, key: string): string[] {
  const value = error.details?.[key];
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

const UNAUTHENTICATED_TEXT: Readonly<Record<UnauthenticatedReason, string>> = {
  missing: '没有登录或登录无效',
  invalid: '没有登录或登录无效',
  expired: '登录已过期',
  revoked: '这个登录已被吊销',
};

/** 401 的原因写成一句话（登录页、断线后的“登录已失效”页都用）。 */
export function unauthenticatedText(reason: UnauthenticatedReason): string {
  return UNAUTHENTICATED_TEXT[reason];
}

const FIXED: Readonly<Record<string, string>> = Object.freeze({
  invalid_login_code: '登录码无效、已过期或已用过',
  insufficient_scope: '这个操作只能在电脑上做',
  owner_declined: '你在系统对话框里取消了',
  owner_confirm_expired: '5 分钟没有确认，已作废',
  owner_confirm_busy: '已有一个系统对话框在等你确认，请先处理它',
  owner_confirm_unavailable: '没有可以确认的地方，请在桌面窗口里操作',
  scratch_in_use: '这个 Agent 还有进行中的工作，草稿区现在不能清空',
  root_tasks_running: '还有进行中的任务，结束或停止后才能清空全部历史',
  dialog_unavailable: '单独运行时没有系统的文件夹选择框，请直接填写路径',
  secret_in_text: '你写的文字里有已保存的密钥，没有发出；请删掉后再发',
  network_error: '连不上本机服务',
  bad_response: '本机服务的回应不是约定的格式',
});

export interface DescribeOptions {
  /** 绝对时间的写法；没给就不写“在{时间}”。 */
  readonly formatTime?: (at: EpochMs) => string;
}

const RESOLUTION_RESULT: Readonly<Record<ApprovalResolutionSummary['decision'], string>> = { approved: '批准', denied: '拒绝', done: '完成', aborted: '作废' };

/** 07 第 3.3 节：已由{谁}在{时间}{结果}（{范围}）。{谁}：有 deviceId 是设备（名字界面里还没有，写“另一台设备”），否则 user 写电脑、reviewer 写代审、其余写系统；没有 scope 不写括号。 */
export function resolutionText(resolution: ApprovalResolutionSummary, options: DescribeOptions = {}): string {
  const who = resolution.deviceId !== undefined ? '另一台设备' : resolution.by === 'user' ? '电脑' : resolution.by === 'reviewer' ? '代审' : '系统';
  const when = options.formatTime === undefined ? '' : `在${options.formatTime(resolution.at)}`;
  const scope = resolution.scope === undefined ? '' : `（${SCOPE_TEXT[resolution.scope].replace(/（全队）$/, '')}）`;
  return `已由${who}${when}${RESOLUTION_RESULT[resolution.decision]}${scope}`;
}

export function describeError(error: ApiError, options: DescribeOptions = {}): ErrorView {
  const fixed = FIXED[error.code];
  if (fixed !== undefined) return { text: fixed };
  switch (error.code) {
    case 'unauthenticated':
      return { text: UNAUTHENTICATED_TEXT[unauthenticatedReason(error)], next: 'login' };
    case 'answer_not_allowed_for_device':
      return { text: detailString(error, 'reason') === 'hardening' ? '已按加固设置，手机上只能批低风险的请求' : '这种回答只能在电脑上做' };
    case 'approval.already_resolved': {
      const checked = alreadyResolvedDetails.check(error.details);
      return { text: checked.ok ? resolutionText(checked.value.resolution, options) : '这个请求已经有人处理了' };
    }
    case 'default_model_not_set':
      return { text: '还没有设默认模型', next: 'set_default_model' };
    case 'default_model_unavailable': {
      // 问题码按模型页的对照表写中文；不认识的照原样列出。
      const problems = detailStrings(error, 'problems').map((code) => { const shown = problemText(code); return shown.known ? shown.text : code; });
      return { text: problems.length === 0 ? '默认模型现在用不了' : `默认模型现在用不了：${problems.join('；')}`, next: 'model_settings' };
    }
    // （暂定）：这一版还没做的操作；协作编排判定这个发起者不许做（原因是本机服务的守卫说明，不是模型写的字）。
    case 'unsupported':
      return { text: '这个版本还不支持这个操作。' };
    case 'forbidden':
      return { text: error.message === '' ? '这个操作不被允许。' : `不允许这样做：${error.message}` };
    case 'rate_limited': {
      const seconds = detailNumber(error, 'retryAfterSeconds');
      return { text: seconds === undefined ? '操作太频繁，请稍后再试' : `操作太频繁，${seconds} 秒后再试` };
    }
    case 'internal': {
      const errorId = detailString(error, 'errorId');
      return { text: errorId === undefined ? '本机服务出错' : `本机服务出错（错误号 ${errorId}）` };
    }
    default:
      break;
  }
  const domain = error.code.includes('.');
  if (domain && error.status === 409) return { text: error.message === '' ? '状态刚变了' : `状态刚变了：${error.message}` };
  if (domain && error.message !== '') return { text: `操作没有成功：${error.message}` };
  return { text: '操作没有成功' };
}
