// 文件名清洗（10 SR-89）：上传和落盘共用这一份。顺序按条文：NFC、最后一段、删控制符、换掉非法字符、去首尾的点和空格、截到 200 字节。
const DROP = /[\u0000-\u001F\u007F-\u009F\u061C\u200B-\u200D\u200E\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/gu;
const SPECIAL = /[:*?"<>|]/g;
const EDGES = /^[ .]+|[ .]+$/g;
const encoder = new TextEncoder();
const bytesOf = (value: string): number => encoder.encode(value).length;

function truncate(name: string): string {
  if (bytesOf(name) <= 200) return name;
  const dot = name.lastIndexOf('.');
  const suffix = dot > 0 ? name.slice(dot + 1) : '';
  const ext = suffix !== '' && bytesOf(suffix) <= 16 ? name.slice(dot) : '';
  const stem = ext === '' ? name : name.slice(0, name.length - ext.length);
  const budget = 200 - bytesOf(ext);
  let used = 0;
  let kept = '';
  for (const char of stem) {
    const size = bytesOf(char);
    if (used + size > budget) break;
    kept += char;
    used += size;
  }
  return kept + ext;
}

/** 清洗后的显示名。空的叫“附件”。类型不看这个名字。 */
export function sanitizeFileName(name: string): string {
  const leaf = name.normalize('NFC').split(/[/\\]/).pop() ?? '';
  const cleaned = leaf.replace(DROP, '').replace(SPECIAL, '_').replace(EDGES, '');
  return truncate(cleaned === '' ? '附件' : cleaned);
}
