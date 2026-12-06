// 启动时查数据目录权限（08 第 8.3 节第 1 步、第 9.1 节；10 SR-09）：数据目录及其下一切只有当前用户能读写。
// 一项算“别人碰得到”：组或其他人对它有读写位，且从数据目录一路下来每一层目录别人都进得去（执行位）；进不去的那一层以下不再算。
// 查到的一项不属于当前用户也算。只看权限位（lstat，不跟符号链接、不读文件内容）；数据目录本身只给自己时只查这一项。目录不在（还没建）不算。
import fs from 'node:fs';
import path from 'node:path';

const OTHERS_RW = 0o066;
const OTHERS_X = 0o011;

function exposed(target: string, reachable: boolean, uid: number | undefined): boolean {
  let stat: fs.Stats;
  try {
    stat = fs.lstatSync(target);
  } catch (error) {
    // 预期失败：查的时候刚被删掉，或数据目录还没建。
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return false;
    throw error;
  }
  if (stat.isSymbolicLink()) return false;
  if (uid !== undefined && stat.uid !== uid) return true;
  if (reachable && (stat.mode & OTHERS_RW) !== 0) return true;
  if (!stat.isDirectory()) return false;
  const inside = reachable && (stat.mode & OTHERS_X) !== 0;
  if (!inside) return false;
  return fs.readdirSync(target).some((name) => exposed(path.join(target, name), inside, uid));
}

export function dataDirWarnings(dataDir: string): 'data_dir_permissions'[] {
  return exposed(dataDir, true, process.getuid?.()) ? ['data_dir_permissions'] : [];
}
