// avatar 领域的事件（01 第 3.9 节；完整数据归 09 第 11.1 节）：归 09、产生者 avatars、observed、durable，没有任务范围、不带 corr。
// 导入成功写 avatar.pack_imported（同 id 替换时只写它，replaced=true）；删除写 avatar.pack_removed；校验失败不写事件（09 第 6 节）。
// 本文件只管事件的数据格式，不碰形象素材：assets/locked/ 下的 7 张立绘、DeepSeek 四姿势合图、豆包定稿 DOUBAO.png 只可抠图、缩放、翻转，不得重画。
import { defineEvents } from '../catalog.js';
import { array, boolean, named, object, oneOf, optional, string, type Schema } from '../schema.js';
import { packId, sha256Hex, type PackId } from './shared.js';

/** 姿势名（09 第 3 节 PoseName）：基础四个、标准五个、可选五个。清单里不认识的姿势名导入时忽略并提示，所以事件里只会有这些。 */
export const POSE_NAMES = [
  'typing', 'raise_hand', 'walk_carry', 'error',
  'idle', 'think', 'operate', 'wait', 'done',
  'stand', 'walk', 'walk_left', 'walk_carry_left', 'hand_over',
] as const;
export type PoseName = (typeof POSE_NAMES)[number];
export const poseName: Schema<PoseName> = named('PoseName', oneOf(POSE_NAMES));

/** 导入警告码（09 第 5 节）：一经定下不改名、不改含义，新增只加不改（那时升版本）。 */
export const AVATAR_WARNING_CODES = [
  'base_pose_missing', 'pose_unknown', 'pose_extra_frames', 'unlisted_file', 'portrait_white_background', 'brand_without_comparison',
  'brand_not_cleared', 'ai_tool_unknown', 'rects_overlap',
] as const;
export type AvatarWarningCode = (typeof AVATAR_WARNING_CODES)[number];

const LICENSE_KINDS = ['cc0', 'cc_by', 'permissive', 'custom', 'user_declared', 'unknown'] as const;
const CLEARANCES = ['not_checked', 'cleared', 'not_cleared'] as const;
const DISTRIBUTIONS = ['bundled', 'local_only'] as const;
// 语义化版本 主.次.修订，可带预发布后缀（09 第 2.2 节 version；写法同 02 第 2.1 节）。
const SEMVER = /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;

/**
 * 09 第 11.1 节：license 取 LicenseInfo 的 kind 和 summary；brand 取 company 和 clearance，没有品牌就不写；
 * contentHash 是 `.verified` 的 SHA-256（64 位小写十六进制）；warnings 是警告码列表。
 * 暂定：distribution 取清单写的值，两种都收（导入的包一律按 local_only 对待，09 第 2.5 节，是导入逻辑的事，不在事件里卡）。
 */
export interface AvatarPackImportedData {
  packId: PackId;
  name: string;
  license: { kind: (typeof LICENSE_KINDS)[number]; summary: string };
  poses: PoseName[];
  version: string;
  hasChibi: boolean;
  brand?: { company: string; clearance: (typeof CLEARANCES)[number] };
  distribution: (typeof DISTRIBUTIONS)[number];
  contentHash: string;
  replaced: boolean;
  warnings: AvatarWarningCode[];
}
export const avatarPackImportedData: Schema<AvatarPackImportedData> = named('AvatarPackImportedData', object({
  packId,
  name: string({ minLength: 1 }),
  license: object({ kind: oneOf(LICENSE_KINDS), summary: string() }),
  poses: array(poseName),
  version: string({ pattern: SEMVER }),
  hasChibi: boolean(),
  brand: optional(object({ company: string({ minLength: 1 }), clearance: oneOf(CLEARANCES) })),
  distribution: oneOf(DISTRIBUTIONS),
  contentHash: sha256Hex,
  replaced: boolean(),
  warnings: array(oneOf(AVATAR_WARNING_CODES)),
}));

/** reason 现在只有 user（09 第 11.1 节）。 */
export interface AvatarPackRemovedData { packId: PackId; reason: 'user' }
export const avatarPackRemovedData: Schema<AvatarPackRemovedData> = named('AvatarPackRemovedData', object({
  packId, reason: oneOf(['user']),
}));

export interface AvatarEventData {
  'avatar.pack_imported': AvatarPackImportedData;
  'avatar.pack_removed': AvatarPackRemovedData;
}

export const AVATAR_EVENTS = defineEvents<AvatarEventData>({
  'avatar.pack_imported': { owner: '09', producers: ['avatars'], scope: [], corr: 'none', payload: avatarPackImportedData, blobs: 'none' },
  'avatar.pack_removed': { owner: '09', producers: ['avatars'], scope: [], corr: 'none', payload: avatarPackRemovedData, blobs: 'none' },
});
