// Skills (04 § 9, D-10; Phase 8: Extension point "source of skills" (02 Section 5.1)skill_source), inline 'installed'Only your skills.
// SkillCatalog Merge sources, third-party sources over time by 5 seconds, unattainable empty processing and marking (04 Section 9.1).
import type { SkillId } from '@product/protocol';

export interface SkillSource {
  /** Internal 'installed'. */
  id: string;
  list(): Omit<SkillInfo, 'sourceId'>[];
  /** The relative path of the text and the accompanying file.*/
  load(skillId: SkillId): Promise<{ body: string; files: string[] }>;
}

export interface SkillInfo {
  /** Which one?SkillSource (id# I'm not sure I'm gonna be able to do this #SkillCatalog Fill it up.*/
  sourceId: string;
  skillId: SkillId;
  description: string;
  license?: string;
  compatibility?: string;
  metadata?: Record<string, string>;
  allowedTools?: string[];
  /** Sort files in skills directory by relative path {path, sha256[ ] After the normative SHA-256 (04 Section 5.7 at the end)*/
  contentHash: string;
  warnings: string[];
}

export interface SkillCatalog {
  list(): Promise<SkillInfo[]>;
  /** Last list () Sources not available*/
  unavailableSources(): { sourceId: string; reason: 'timeout' | 'error'; message?: string }[];
}
