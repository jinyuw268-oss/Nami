// Error code to text (07 Table for Section 3.3). Words written only in system; from server message Only in "state just changed" and in the field, the verification failed.
// And that's the guard's description for the machine, not the text of the model.next The interface is a place to go next to the text.
import { ApiError, unauthenticatedReason } from '@product/client';
import { alreadyResolvedDetails, type ApprovalResolutionSummary, type EpochMs, type UnauthenticatedReason } from '@product/protocol';
import { SCOPE_TEXT } from './approval.js';
import { problemText } from './models.js';

export interface ErrorView {
  readonly text: string;
  /** Goes next to text: Login page, set as default model, default for the service provider ' s settings.*/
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

/** The reason for 401 is in one sentence (on login page, "entry failed" page after the line has been cut).*/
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
  /** Absolute time; not "in time" without it.*/
  readonly formatTime?: (at: EpochMs) => string;
}

const RESOLUTION_RESULT: Readonly<Record<ApprovalResolutionSummary['decision'], string>> = { approved: '批准', denied: '拒绝', done: '完成', aborted: '作废' };

/** Section 3.3: Has been placed by {who} at {time}{result} ({scope}.} Who: yes deviceId It's the device.user The blog is a blog for the blog.reviewer Write on behalf of the review, the rest of the writing system; no scope No brackets.*/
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
      // The problem code is written in Chinese by the model page's cross-check table; those who do not know are listed as they are.
      const problems = detailStrings(error, 'problems').map((code) => { const shown = problemText(code); return shown.known ? shown.text : code; });
      return { text: problems.length === 0 ? '默认模型现在用不了' : `默认模型现在用不了：${problems.join('；')}`, next: 'model_settings' };
    }
    // (tentative): This version of the operation is still pending; the collaborative arrangement determines that the sponsor will not do it (because the guard description of the service is not a model).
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
