// 判定里与系统无关的路径事实（05 第 3.4、3.5 节）：命令参数怎么规范化，凭据文件和自动执行配置怎么认。
// 路径都是 posix 写法；与系统有关的位置（钥匙串、系统保护位置、sensitiveReadDeny）由平台清单和 PolicyView.machine 给，不在这里。
import type { Word } from './command/lex.js';

function normalize(path: string): string {
  const parts: string[] = [];
  for (const part of path.split('/')) {
    if (part === '' || part === '.') continue;
    if (part === '..') parts.pop();
    else parts.push(part);
  }
  return `/${parts.join('/')}`;
}

/**
 * 命令里一个字对应的绝对路径：相对路径按当前目录，开头的 ~ 按主目录（machine.home）展开。
 * 字不确定（变量、通配、命令替换）或写成 ~user 时为 undefined，由归类按不确定处理。
 */
export function resolveWord(word: Word, cwd: string, home: string): string | undefined {
  if (!word.exact) return undefined;
  let text = word.text;
  if (word.tilde) {
    if (text !== '~' && !text.startsWith('~/')) return undefined;
    text = home + text.slice(1);
  }
  return normalize(text.startsWith('/') ? text : `${cwd}/${text}`);
}

/** path 是 root 自己或在它下面；两个都要是规范化后的绝对路径。 */
export function isWithin(path: string, root: string): boolean {
  return root === '/' || path === root || path.startsWith(`${root}/`);
}

const baseName = (path: string): string => path.slice(path.lastIndexOf('/') + 1);

// 05 第 3.4 节“凭据文件的模式”：.env、.env.*（下面三个后缀除外）、按扩展名、按文件名开头、按文件名、按结尾的两段。
// 起读这些文件不再先问；写入目标命中时仍叠加 secrets（改密钥、改凭据文件先问），所以留着。
const ENV_EXCEPTIONS: ReadonlySet<string> = new Set(['.env.example', '.env.sample', '.env.template']);
const CREDENTIAL_EXTENSIONS: readonly string[] = ['.pem', '.key', '.p12', '.pfx'];
const CREDENTIAL_PREFIXES: readonly string[] = ['id_rsa', 'id_ed25519'];
const CREDENTIAL_NAMES: ReadonlySet<string> = new Set(['.netrc', '.npmrc', '.pypirc', '.git-credentials']);
const CREDENTIAL_SUFFIXES: readonly string[] = ['/.aws/credentials'];

export function isCredentialFile(path: string): boolean {
  const name = baseName(path);
  if (name === '.env' || (name.startsWith('.env.') && !ENV_EXCEPTIONS.has(name))) return true;
  return CREDENTIAL_EXTENSIONS.some((ext) => name.endsWith(ext) && name.length > ext.length)
    || CREDENTIAL_PREFIXES.some((prefix) => name.startsWith(prefix))
    || CREDENTIAL_NAMES.has(name)
    || CREDENTIAL_SUFFIXES.some((suffix) => path.endsWith(suffix));
}

// 05 第 3.4 节 autoExecPaths（10 D-09）。.git/hooks/、.git/config 在工作文件夹里任何一层都算（嵌套的仓库）
// .vscode/ 只算工作文件夹根上的。subtree 为真时这个文件夹自己和下面的都算，否则只算这一个文件。
// .git、.vscode 文件夹本身不在这里：根上的 git init 由沙箱拦下、批准后出沙箱重跑（选择题 4 照两家定），判定层不另归类。
const AUTO_EXEC_PATHS: readonly { readonly path: string; readonly subtree: boolean; readonly anyDepth: boolean }[] = [
  { path: '.git/hooks', subtree: true, anyDepth: true },
  { path: '.git/config', subtree: false, anyDepth: true },
  { path: '.vscode', subtree: true, anyDepth: false },
];

export function isAutoExecPath(path: string, workspace: string): boolean {
  if (!isWithin(path, workspace)) return false;
  const parts = path.slice(workspace === '/' ? 0 : workspace.length).split('/').filter((p) => p !== '');
  return AUTO_EXEC_PATHS.some((entry) => {
    const want = entry.path.split('/');
    const last = entry.anyDepth ? parts.length - want.length : 0;
    for (let at = 0; at <= last; at += 1) {
      const matches = want.every((part, i) => parts[at + i] === part);
      if (matches && (entry.subtree || parts.length === at + want.length)) return true;
    }
    return false;
  });
}
