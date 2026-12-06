// 运行目录和“已启动”标记的读法（06b 第 6.4 节）。包装进程退出后：
//   ① 有 result.json 以它为准；② result.json 和 started.json 都没有 = 目标没起来，按启动失败；
//   ③ 只有 started.json（解析不了也算）= wrapperLost，目标可能已经运行；④ `.started.json.tmp-*` 是写到一半的临时文件，忽略。
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { StartedMarker } from '@product/contracts';
import { parseJson, type RunId } from '@product/protocol';
import { startedMarkerSchema } from './wire.js';

export const RESULT_FILE = 'result.json';
export const STARTED_FILE = 'started.json';

/** 包装进程的运行目录：<数据目录>/exec/runs/<runId>/。 */
export function runDirectory(dataDir: string, runId: RunId): string {
  return join(dataDir, 'exec', 'runs', runId);
}

/** none：没有标记文件；unreadable：有文件但读不出或解析不了（按“可能已运行”算，没有可信的进程号）。 */
export type MarkerRead = { state: 'none' } | { state: 'unreadable' } | { state: 'ok'; marker: StartedMarker };

function errorCode(error: unknown): string | undefined {
  return typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string' ? error.code : undefined;
}

export async function readStartedMarker(dataDir: string, runId: RunId): Promise<MarkerRead> {
  let text: string;
  try {
    text = await readFile(join(runDirectory(dataDir, runId), STARTED_FILE), 'utf8');
  } catch (error) {
    // 预期失败：文件不存在就是没起来；别的读不出的原因（权限、是目录）按“有文件但读不了”算，不当成没起来
    return errorCode(error) === 'ENOENT' ? { state: 'none' } : { state: 'unreadable' };
  }
  const checked = parseJson(text, startedMarkerSchema);
  return checked.ok ? { state: 'ok', marker: checked.value } : { state: 'unreadable' };
}
