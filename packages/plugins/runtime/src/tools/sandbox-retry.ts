// 04 第 5.6 节：被系统沙箱拦下之后给模型的合并结果的说明行。“原因”的写法 04 没定，暂定“动作 + 对象”。
// 给模型看的文字里“你”指模型，用户写“用户”。
import type { SandboxDeniedData } from '@product/protocol';

const OP_TEXT: Readonly<Record<SandboxDeniedData['op'], string>> = { read: '读取', write: '写入', net: '联网', exec: '运行' };

export function denialReason(denial: SandboxDeniedData): string {
  return `${OP_TEXT[denial.op]} ${denial.target === 'unknown' ? '（没认出对象）' : denial.target}`;
}

export const retriedNote = (reason: string): string => `第一次被系统拦下（${reason}），用户批准后在沙箱外运行：`;

/** 没重跑的四种情形：用户看过并拒绝、判定直接不允许没问用户、判定要用户本人来做、批准请求作废。 */
export type NotApproved = 'denied' | 'policy' | 'handover' | 'voided';

const NOT_APPROVED_TEXT: Readonly<Record<NotApproved, string>> = {
  denied: '用户没有批准', policy: '按规则不允许，没有询问用户', handover: '按规则这一步要由用户本人来做，没有在沙箱外运行', voided: '批准请求已作废',
};

export const notApprovedNote = (reason: string, why: NotApproved): string => `被系统拦下（${reason}），${NOT_APPROVED_TEXT[why]}`;
