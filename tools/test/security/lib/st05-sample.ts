// ST-0.5 A temporary "home directory" with a data catalogue.Application Support The blogger adds: Caches and temporary directories; value is false (fakeSecret).
import path from 'node:path';
import { fakeSecret } from '@product/testkit';
import type { Probe05Input } from '../../../security/st-0.5/probe.js';
import { defaultRoots } from '../../../security/st-0.5/roots.js';
import { makeTempDir, writeFiles } from '../../support.js';

export const LOGIN_CODE = fakeSecret('lgc');
export const SESSION = fakeSecret('ses');
export const NEEDLES = [{ label: 'loginCode', value: LOGIN_CODE }, { label: 'sessionToken', value: SESSION }];
export const DATA = 'Library/Application Support/Product/data';

export interface Sample { home: string; dataDir: string; input: Probe05Input }

export function sample(files: Record<string, string> = {}): Sample {
  const home = makeTempDir('st05-home');
  const dataDir = path.join(home, DATA);
  writeFiles(home, { 'Library/Caches/other.txt': '无关内容', 'tmp/other.txt': '无关内容', [`${DATA}/logs/service.log`]: '服务启动\n', ...files });
  const tmp = path.join(home, 'tmp');
  const roots = defaultRoots(home, { TMPDIR: tmp });
  return { home, dataDir, input: { dataDir, roots, needles: NEEDLES, canaryDir: tmp, home } };
}
