// Table structure of the fact-finding document (01 section 6.2): one subparagraph per subparagraph events Table, four indices, three triggers only.
import type { Seq } from '@product/protocol';

export const TRIGGERS = ['events_no_update', 'events_no_delete', 'events_in_order'] as const;

/** When a sub-section is created, the beginning number of this sub-paragraph is written into the exact amount of the trigger, so that the new sub-paragraph can be identified separately for the sequence.*/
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
