// 不变量检查的约定（分工计划 13.2 节）：每条一个 src/invariants/I-xx.ts，导出 invariant: InvariantCheck；
// 按目录发现，不改共同的登记表，B3、B4 各写各的编号互不冲突。check 返回 undefined 表示缺输入没查（如没给 --secrets 的 I-17），报 not_checked。
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { VerifyRecord } from './record.js';
import type { InvariantOutcome } from './verify-report.js';

export interface InvariantCheck {
  readonly id: string;
  check(record: VerifyRecord): InvariantOutcome | undefined;
}

const MODULE = /^(I-\d{2})\.js$/;

function isInvariantCheck(value: unknown): value is InvariantCheck {
  return typeof value === 'object' && value !== null && 'id' in value && typeof value.id === 'string' && 'check' in value && typeof value.check === 'function';
}

/** dir 是编译后的目录（dist/replay-check/src/invariants/）；不存在就是一条也没有。 */
export async function discoverInvariants(dir: string): Promise<Map<string, InvariantCheck>> {
  const found = new Map<string, InvariantCheck>();
  if (!fs.existsSync(dir)) return found;
  for (const name of fs.readdirSync(dir).sort()) {
    const id = MODULE.exec(name)?.[1];
    if (id === undefined) continue;
    const loaded: unknown = await import(pathToFileURL(path.join(dir, name)).href);
    const invariant = typeof loaded === 'object' && loaded !== null && 'invariant' in loaded ? loaded.invariant : undefined;
    if (!isInvariantCheck(invariant) || invariant.id !== id) throw new Error(`${name} 要导出 invariant: InvariantCheck，且 id 为 ${id}`);
    found.set(id, invariant);
  }
  return found;
}
