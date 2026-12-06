// 技能（04 第 9 节，D-10；阶段 8）：扩展点“技能来源”（02 第 5.1 节的 skill_source），内置 'installed' 只读你装进来的技能。
// SkillCatalog 合并各来源，第三方来源按 5 秒超时，取不到的按空处理并标出（04 第 9.1 节）。
import type { SkillId } from '@product/protocol';

export interface SkillSource {
  /** 内置 'installed'。 */
  id: string;
  list(): Omit<SkillInfo, 'sourceId'>[];
  /** 正文和附带文件的相对路径。 */
  load(skillId: SkillId): Promise<{ body: string; files: string[] }>;
}

export interface SkillInfo {
  /** 来自哪个 SkillSource（id），由 SkillCatalog 填。 */
  sourceId: string;
  skillId: SkillId;
  description: string;
  license?: string;
  compatibility?: string;
  metadata?: Record<string, string>;
  allowedTools?: string[];
  /** 技能目录里各文件按相对路径排序后的 { path, sha256 }[] 规范化后的 SHA-256（04 第 5.7 节末条）。 */
  contentHash: string;
  warnings: string[];
}

export interface SkillCatalog {
  list(): Promise<SkillInfo[]>;
  /** 最近一次 list() 里取不到的来源。 */
  unavailableSources(): { sourceId: string; reason: 'timeout' | 'error'; message?: string }[];
}
