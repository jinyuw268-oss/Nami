// Section 5.6: Description of the consolidated results of the model after being stopped by a system sandbox. The "cause" is undetermined, provisional "action + object".
// The word "you" in the model, the user writes "user".
import type { SandboxDeniedData } from '@product/protocol';

const OP_TEXT: Readonly<Record<SandboxDeniedData['op'], string>> = { read: '读取', write: '写入', net: '联网', exec: '运行' };

export function denialReason(denial: SandboxDeniedData): string {
  return `${OP_TEXT[denial.op]} ${denial.target === 'unknown' ? '（没认出对象）' : denial.target}`;
}

export const retriedNote = (reason: string): string => `第一次被系统拦下（${reason}），用户批准后在沙箱外运行：`;

/** Four cases in which no running rerun was repeated: the user saw and refused, the user was found to be directly excluded from asking the user, the user was found to be responsible for doing it himself, and the request was invalidated.*/
export type NotApproved = 'denied' | 'policy' | 'handover' | 'voided';

const NOT_APPROVED_TEXT: Readonly<Record<NotApproved, string>> = {
  denied: '用户没有批准', policy: '按规则不允许，没有询问用户', handover: '按规则这一步要由用户本人来做，没有在沙箱外运行', voided: '批准请求已作废',
};

export const notApprovedNote = (reason: string, why: NotApproved): string => `被系统拦下（${reason}），${NOT_APPROVED_TEXT[why]}`;
