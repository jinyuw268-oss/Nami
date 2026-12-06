// 事实文件的表结构（01 第 6.2 节）：每个分段一张 events 表、四个索引、三个只追加触发器。
import type { Seq } from '@product/protocol';

export const TRIGGERS = ['events_no_update', 'events_no_delete', 'events_in_order'] as const;

/** 建分段时把本分段的起始序号写成触发器里的字面量，新分段单独就能核对序号连续。 */
export function factsSchema(firstSeq: Seq): string {
  if (!Number.isSafeInteger(firstSeq) || firstSeq < 1) throw new Error(`分段的起始序号必须是正整数，收到 ${firstSeq}`);
  return `
CREATE TABLE events (
  seq           INTEGER PRIMARY KEY,
  id            TEXT    NOT NULL UNIQUE,
  ts            INTEGER NOT NULL,
  type          TEXT    NOT NULL,
  v             INTEGER NOT NULL,
  provenance    TEXT    NOT NULL CHECK (provenance IN ('observed', 'model', 'external')),
  source        TEXT    NOT NULL,
  actor         TEXT    NOT NULL,
  root_task_id  TEXT, task_id TEXT, agent_id TEXT, assignment_id TEXT,
  corr          TEXT,
  cause         INTEGER,
  data          TEXT    NOT NULL,
  blobs         TEXT,
  via           TEXT,
  hash          BLOB    NOT NULL
) STRICT;

CREATE INDEX events_by_type  ON events(type, seq);
CREATE INDEX events_by_root  ON events(root_task_id, seq);
CREATE INDEX events_by_agent ON events(agent_id, seq);
CREATE INDEX events_by_corr  ON events(corr, seq);

CREATE TRIGGER events_no_update BEFORE UPDATE ON events
BEGIN SELECT RAISE(ABORT, 'journal is append-only'); END;

CREATE TRIGGER events_no_delete BEFORE DELETE ON events
BEGIN SELECT RAISE(ABORT, 'journal is append-only'); END;

CREATE TRIGGER events_in_order BEFORE INSERT ON events
WHEN NEW.seq <> (SELECT IFNULL(MAX(seq), ${firstSeq - 1}) + 1 FROM events)
  OR (NEW.cause IS NOT NULL AND NEW.cause >= NEW.seq)
BEGIN SELECT RAISE(ABORT, 'seq must be contiguous and cause must precede'); END;
`;
}
