// Path fact not associated with the system in the determination (Section 3.4, 3.5): how command parameters are standardized, how are they recognized by the documented document and the auto-execution configuration.
// All the paths.posix Writing; location related to the system (key string, system protected location, sensitiveReadDeny by the Platform List and PolicyView.machine Here, not here.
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
 * Absolute path for a word in the command: relative path to the current directory, starting with ~ main directory ()machine.home It's a big deal.
 * Uncertainty (variables, matching, command replacement) or writing in ~user Time undefined It's sorted by the group, and it's sorted by the uncertainty.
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

/** path Yes.root You're either yourself or below it; both are the absolute path after the norm.*/
export function isWithin(path: string, root: string): boolean {
  return root === '/' || path === root || path.startsWith(`${root}/`);
}

const baseName = (path: string): string => path.slice(path.lastIndexOf('/') + 1);

// 05 Section 3.4 "Model of document-based documentation":.env,.env.* (except for the three suffixes below), by extension, beginning by file name, by file name, by two paragraphs at the end.
// Start reading these files without first asking; writing to target hits is overloaded secrets (change key, change document first) So keep it.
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

// 05 Section 3.4 autoExecPaths (10 D-09)..git/hooks/,.git/config Counts any layer in the work folder (software)
// .vscode/Only on the root of the work folder.subtree This folder counts itself and below for real, or this is the only file.
// .git,.vscode The folder itself is not here: on root git init The sandbox is stopped and the sandbox is rerunable with approval (option 4 according to two). The decision layer is not classified separately.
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
