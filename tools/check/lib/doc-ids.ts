// 从文档里取验收编号（check:trace 的单向核对）。只认两处，取最不容易误判的写法：
//   立项文档（docs/01-立项文档.md）第 10 节：每个“### 10.x 阶段 N”小节里，“- **验收标准**：”下面缩进的“<序号>. ”列表，编号写成 N-序号；
//   10 安全设计（docs/02-开发文档/10-安全设计.md）第 11 节：表格第一列恰好是 ST-N.M 的行。
// 别处出现的编号（第 11 节表格的“对应”列、别的节里的表）都不算；解析出零个编号由调用方报，免得文档格式变了以后静默放过。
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

/** 立项第 10 节的验收条目：N-序号。 */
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

/** 10 第 11 节安全测试清单的 ST 编号。 */
export function securityTestIds(text: string): DocId[] {
  const ids: DocId[] = [];
  for (const { line, text: value } of sectionLines(text, 11)) {
    const row = ST_ROW.exec(value);
    if (row !== null) ids.push({ id: row[1] ?? '', line });
  }
  return ids;
}
