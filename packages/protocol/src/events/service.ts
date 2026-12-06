// service、journal、blob 三个领域的事件（01 第 3.2 节；service.owner_confirm_declined 的数据归 02 第 14 节）。
// 01 第 3.2 节“本节目录要素”：都是 observed，不关联根任务，所以必填关联都是空的。文档没写关联号的，一律 optional（暂定）。
import { componentsReport, type ComponentsReport } from '../api/index.js';
import { defineEvents } from '../catalog.js';
import { actorRef, blobRef, type ActorRef, type BlobRef, type Seq } from '../envelope.js';
import { eventType, id, type EventType, type Id, type TaskId } from '../ids.js';
import { array, boolean, integer, literal, named, object, oneOf, optional, refine, string, union, type Schema } from '../schema.js';
import { confirmedVia, ownerConfirmPurpose, seqRef, sha256Hex, type ConfirmedVia, type OwnerConfirmPurpose } from './shared.js';

const nonEmpty = string({ minLength: 1 });
const count = integer({ min: 0 });
// 暂定：01 只写了 segment，没写类型；按分段文件名 journal-000001.db 里的编号，从 1 起。
const segmentNo = integer({ min: 1 });

/** 保存策略（01 第 6.6 节）：两类大块内容各自的保留天数和占用上限。 */
export interface RetentionPolicy {
  keyframes: { days: number; maxBytes: number };
  otherBlobs: { days: number; maxBytes: number };
}
const retentionLimit = object({ days: count, maxBytes: count });
export const retentionPolicy: Schema<RetentionPolicy> = named('RetentionPolicy', object({ keyframes: retentionLimit, otherBlobs: retentionLimit }));

export interface ServiceStartedData {
  version: string; mode: 'desktop' | 'standalone'; catalogVersion: string; projectionVersion: string;
  components: ComponentsReport;                     // 02 第 9.2 节，与 hello 帧同一结构（01 第 8.2 节）
}
/** 暂定：01 只写“interrupted（补了哪些）”，没定结构；按补写的事件类型各计条数。补的各条本身 cause 指向 service.started。 */
export interface ServiceRecoveredData { interrupted: { type: EventType; count: number }[] }
export interface ServiceStoppingData { reason: 'user' | 'shell' | 'signal' }
/** 02 第 14 节。title 是系统生成的对话框标题，不含模型写的文字。 */
export interface ServiceOwnerConfirmDeclinedData {
  confirmId: string; purpose: OwnerConfirmPurpose; title: string; decision: 'declined' | 'expired'; via: ConfirmedVia; requestedBy: ActorRef;
}
/** 分段的第一条（01 第 6.6 节）；上一段末尾的序号和哈希，空记录时是 0 和空串（01 第 6.7 节 tail()）。 */
export interface JournalSegmentOpenedData { segment: number; format: number; prevLastSeq: Seq; prevLastHash: string }
/** 分段的第二条：长期状态的快照存成大块内容。 */
export interface JournalCheckpointData { projectionVersion: string; atSeq: Seq; state: BlobRef }
/** 首版只在清空全部历史时产生；retention 是预留取值（01 第 3.2 节）。reason 为 user_clear_all 时必有 confirmedVia。 */
export interface JournalSegmentRemovedData { segment: number; lastSeq: Seq; reason: 'user_clear_all' | 'retention'; confirmedVia?: ConfirmedVia }
/**
 * 导出两个开关的默认（01 第 9.3 节）：截图和文件备份都不带。你给的附件跟 fileBackups。
 * 阶段 9 的 exportJournal 用这份默认。阶段 2 只核对它是关的，不实现导出。
*/
export const EXPORT_INCLUDE_DEFAULT: { readonly screenshots: false; readonly fileBackups: false } = Object.freeze({
  screenshots: false,
  fileBackups: false,
});

/** 01 第 9.3 节。暂定：included 取 JournalAdmin.exportJournal 的两个开关；redactions 是脱敏次数。 */
export interface JournalExportedData {
  exportId: Id<'exp'>; fromSeq: Seq; toSeq: Seq; rootTaskIds?: TaskId[];
  included: { screenshots: boolean; fileBackups: boolean }; redactions: number; manifestHash: string; path: string;
}
export interface JournalRetentionChangedData { policy: RetentionPolicy }
export interface BlobPurgedData { hash: string; reason: 'retention' | 'user' }

export const serviceStartedData: Schema<ServiceStartedData> = named('ServiceStartedData', object({
  version: nonEmpty, mode: oneOf(['desktop', 'standalone']), catalogVersion: nonEmpty, projectionVersion: nonEmpty, components: componentsReport,
}));
export const serviceRecoveredData: Schema<ServiceRecoveredData> = named('ServiceRecoveredData', object({
  interrupted: array(object({ type: eventType, count: integer({ min: 1 }) })),
}));
export const serviceStoppingData: Schema<ServiceStoppingData> = named('ServiceStoppingData', object({ reason: oneOf(['user', 'shell', 'signal']) }));
export const serviceOwnerConfirmDeclinedData: Schema<ServiceOwnerConfirmDeclinedData> = named('ServiceOwnerConfirmDeclinedData', object({
  confirmId: nonEmpty, purpose: ownerConfirmPurpose, title: string(), decision: oneOf(['declined', 'expired']), via: confirmedVia, requestedBy: actorRef,
}));
export const journalSegmentOpenedData: Schema<JournalSegmentOpenedData> = named('JournalSegmentOpenedData', refine(
  object({ segment: segmentNo, format: integer({ min: 1 }), prevLastSeq: integer({ min: 0 }), prevLastHash: union(sha256Hex, literal('')) }),
  '上一段末尾为空记录时 prevLastSeq 为 0、prevLastHash 为空串，否则两者都有（01 第 6.7 节）',
  (data) => (data.prevLastSeq === 0) === (data.prevLastHash === ''),
));
export const journalCheckpointData: Schema<JournalCheckpointData> = named('JournalCheckpointData', object({
  projectionVersion: nonEmpty, atSeq: seqRef, state: blobRef,
}));
export const journalSegmentRemovedData: Schema<JournalSegmentRemovedData> = named('JournalSegmentRemovedData', refine(
  object({ segment: segmentNo, lastSeq: seqRef, reason: oneOf(['user_clear_all', 'retention']), confirmedVia: optional(confirmedVia) }),
  'reason 为 user_clear_all 时必有 confirmedVia（01 第 3.2 节）',
  (data) => data.reason !== 'user_clear_all' || data.confirmedVia !== undefined,
));
export const journalExportedData: Schema<JournalExportedData> = named('JournalExportedData', object({
  exportId: id('exp'), fromSeq: seqRef, toSeq: seqRef, rootTaskIds: optional(array(id('tsk'))),
  included: object({ screenshots: boolean(), fileBackups: boolean() }), redactions: count, manifestHash: sha256Hex, path: nonEmpty,
}));
export const journalRetentionChangedData: Schema<JournalRetentionChangedData> = named('JournalRetentionChangedData', object({ policy: retentionPolicy }));
export const blobPurgedData: Schema<BlobPurgedData> = named('BlobPurgedData', object({ hash: sha256Hex, reason: oneOf(['retention', 'user']) }));

export interface ServiceEventData {
  'service.started': ServiceStartedData;
  'service.recovered': ServiceRecoveredData;
  'service.stopping': ServiceStoppingData;
  'service.owner_confirm_declined': ServiceOwnerConfirmDeclinedData;
  'journal.segment_opened': JournalSegmentOpenedData;
  'journal.checkpoint': JournalCheckpointData;
  'journal.segment_removed': JournalSegmentRemovedData;
  'journal.exported': JournalExportedData;
  'journal.retention_changed': JournalRetentionChangedData;
  'blob.purged': BlobPurgedData;
}

const plain = { scope: [], corr: 'optional', blobs: 'none' } as const;

export const SERVICE_EVENTS = defineEvents<ServiceEventData>({
  // projectionVersion、catalogVersion 是随构建变的版本串（加一个域、升一个规则版本就变），记录比对和黄金文件不看它们。
  'service.started': { owner: '01', producers: ['service'], ...plain, payload: serviceStartedData, volatile: ['projectionVersion', 'catalogVersion'] },
  'service.recovered': { owner: '01', producers: ['service'], ...plain, payload: serviceRecoveredData },
  'service.stopping': { owner: '01', producers: ['service'], ...plain, payload: serviceStoppingData },
  'service.owner_confirm_declined': { owner: '02', producers: ['kernel'], ...plain, payload: serviceOwnerConfirmDeclinedData },
  'journal.segment_opened': { owner: '01', producers: ['journal'], ...plain, payload: journalSegmentOpenedData },
  'journal.checkpoint': { owner: '01', producers: ['journal'], ...plain, blobs: 'required', payload: journalCheckpointData },
  'journal.segment_removed': { owner: '01', producers: ['journal'], ...plain, payload: journalSegmentRemovedData },
  'journal.exported': { owner: '01', producers: ['journal'], ...plain, payload: journalExportedData },
  'journal.retention_changed': { owner: '01', producers: ['journal'], ...plain, payload: journalRetentionChangedData },
  'blob.purged': { owner: '01', producers: ['journal'], ...plain, payload: blobPurgedData },
});
