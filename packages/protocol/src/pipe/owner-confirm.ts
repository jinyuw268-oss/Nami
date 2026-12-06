// 本人确认通道上的两条消息（结构归 02 第 8.2 节，分帧归 08 第 9.2 节）和“哪些管理操作走这条通道”的种类表。
//
// 线上的消息是通用的：只有标题、正文、级别、到期时间，不带“是为了哪种操作”。种类只在本机服务里用（留痕事件
// `service.owner_confirm_declined` 的 `purpose`、对话框的级别），所以放在一张表里：08、02 正在修订，要删一种，
// 删 OWNER_CONFIRM_KIND_NAMES 里的名字和 OWNER_CONFIRM_KINDS 里的一行，编译器会指出别处还在用它的地方。
// 现在只剩三种：换受保护位置的担任者、认可被改过的装配清单、清空全部历史（08 第 7.5 节 e52b445）。
import { integer, literal, named, oneOf, array, object, string, type Schema } from '../schema.js';

export type ConfirmLevel = 'normal' | 'high' | 'highest';
/**
 * busy：启动者已有一个确认框开着，这个没有送到人面前（02 第 8.2 节 0e4850d；08 第 7.5、9.2 节 ec5987d）。
 * 服务回 409 owner_confirm_busy，不写 service.owner_confirm_declined。
 */
export type ConfirmDecision = 'confirmed' | 'declined' | 'expired' | 'busy';

/** 本机服务 → 启动者（外壳或终端）。`id` 是字符串（02 第 8.2 节）；pickFolders 已去掉（02）。 */
export interface OwnerConfirmRequest {
  type: 'owner_confirm'; id: string;
  title: string;                 // 系统生成，不含模型写的文字
  body: string[];                // 内核生成的段落，原样显示
  level: ConfirmLevel;           // high 起要勾选“我明白”；highest 的默认按钮是“取消”
  expiresAt: number;             // EpochMs，5 分钟后作废，按拒绝处理
}

/**
 * 启动者 → 本机服务。folders 已去掉（02）。
 * 没有 confirmId：本人确认的标识（service.owner_confirm_declined 的 confirmId）就是请求的 `id`（02 第 14 节），外壳原样回传 id 就行。
*/
export interface OwnerConfirmResult {
  type: 'owner_confirm_result'; id: string; decision: ConfirmDecision;
}

/** 本人确认的请求自发出起这么久没人回答就作废，按拒绝处理（02 第 8.2 节：5 分钟）。 */
export const OWNER_CONFIRM_TTL_MS = 300_000;

const identifier = string({ minLength: 1, maxLength: 128 });

export const confirmLevel: Schema<ConfirmLevel> = named('ConfirmLevel', oneOf(['normal', 'high', 'highest']));
export const confirmDecision: Schema<ConfirmDecision> = named('ConfirmDecision', oneOf(['confirmed', 'declined', 'expired', 'busy']));

export const ownerConfirmRequest: Schema<OwnerConfirmRequest> = named('OwnerConfirmRequest', object({
  type: literal('owner_confirm'), id: identifier, title: string({ minLength: 1 }), body: array(string()), level: confirmLevel, expiresAt: integer({ min: 0 }),
}));

export const ownerConfirmResult: Schema<OwnerConfirmResult> = named('OwnerConfirmResult', object({
  type: literal('owner_confirm_result'), id: identifier, decision: confirmDecision
}));

/** 单独运行时，终端里要输入的确认字；输入别的内容或到期都按取消（08 第 7.5 节 e52b445）。 */
export const OWNER_CONFIRM_TERMINAL_WORD = '确认';

/** 种类的名字：内核里的用途；`command` 是 08 第 7.5 节里对应的命令。 */
export const OWNER_CONFIRM_KIND_NAMES = Object.freeze(['replace_slot', 'accept_assembly', 'journal_clear_all'] as const);
export type OwnerConfirmKind = (typeof OWNER_CONFIRM_KIND_NAMES)[number];

export interface OwnerConfirmKindEntry {
  command: string;                          // 08 第 7.5 节的命令名
  level: ConfirmLevel | 'by_caller';       // by_caller：级别由调用方给（管理操作取预览的 AdminPreview.level，02）
  basis: string;                            // 依据，出处和裁决号
}

export const OWNER_CONFIRM_KINDS: Readonly<Record<OwnerConfirmKind, OwnerConfirmKindEntry>> = Object.freeze({
  replace_slot: { command: 'assembly.replaceSlot', level: 'by_caller', basis: '08 第 7.5 节；02 第 8.1 节（换受保护位置的担任者）' },
  accept_assembly: { command: 'assembly.accept', level: 'by_caller', basis: '08 第 7.5 节；02 第 8.1 节（认可被改过的装配清单）' },
  journal_clear_all: { command: 'journal.clearAll', level: 'highest', basis: '08 第 7.5 节第 7 条（Z-144）' },
});

export const ownerConfirmKind: Schema<OwnerConfirmKind> = named('OwnerConfirmKind', oneOf(OWNER_CONFIRM_KIND_NAMES));
