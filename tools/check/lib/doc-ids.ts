// Take the acceptance number from the document (%)check:trace The only two places that are identified are the most difficult to miscalculate:
//   Line Document (in docs/01-- The line document.md Section 10: Each "##10 x Phase N"In the section.,"- **Acceptance and inspection standards**:"Indented below"<Serial number>. "List,Numbering N-Serial number;
//   10 Security Design (Presentation)docs/02-dev-docs/10-Security design.md Section 11: The first column of the table is ST-N.M Okay.
// The numbering that appears elsewhere (the "corresponding" column of section 11 tables, the tables in other sections) is not counted; the zero numbers are dissected by the caller, so that the document format is not changed and silence is not allowed.
export interface DocId { readonly id: string; readonly line: number }

const SECTION = /^## (\d+)\. /;
const STAGE_HEADING = /^### 10\.\d+ 阶段 (\d+)(?!\d)/;
const ITEM = /^\s+(\d+)\. /;
const ST_ROW = /^\|\s*(ST-\d+\.\d+)\s*\|/;

function sectionLines(text: string, section: number): { line: number; text: string }[] {
  const lines = text.split('\n');
  const found: { line: number; text: string }[] = [];
  let inside = false;
  lines.forEach((value, index) => {
    const heading = SECTION.exec(value);
    if (heading !== null) inside = Number(heading[1]) === section;
    if (inside) found.push({ line: index + 1, text: value });
  });
  return found;
}

/** Entry for acceptance in subsection 10 of the entry: N-Serial number.*/
export function proposalAcceptanceIds(text: string): DocId[] {
  const ids: DocId[] = [];
  let stage: string | undefined;
  let listing = false;
  for (const { line, text: value } of sectionLines(text, 10)) {
    if (value.startsWith('#')) {
      stage = STAGE_HEADING.exec(value)?.[1];
      listing = false;
      continue;
    }
    if (stage === undefined) continue;
    if (value.startsWith('- **验收标准**')) {
      listing = true;
      continue;
    }
    if (value.startsWith('- ')) listing = false;
    const item = listing ? ITEM.exec(value) : null;
    if (item !== null) ids.push({ id: `${stage}-${item[1] ?? ''}`, line });
  }
  return ids;
}

/** Section 11 Security Test List ST Number.*/
export function securityTestIds(text: string): DocId[] {
  const ids: DocId[] = [];
  for (const { line, text: value } of sectionLines(text, 11)) {
    const row = ST_ROW.exec(value);
    if (row !== null) ids.push({ id: row[1] ?? '', line });
  }
  return ids;
}
