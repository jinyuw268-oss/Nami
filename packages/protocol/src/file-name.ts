// Sweeping of file name (10)SR-89: Upload and drop-off share.... in order of text: NFC Last paragraph, delete control, replace the illegal character, and stop the point and spaces at the end, to 200 bytes.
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

/** The name of the wash. The empty name is "annex." The type doesn't look at that name.*/
export function sanitizeFileName(name: string): string {
  const leaf = name.normalize('NFC').split(/[/\\]/).pop() ?? '';
  const cleaned = leaf.replace(DROP, '').replace(SPECIAL, '_').replace(EDGES, '');
  return truncate(cleaned === '' ? '附件' : cleaned);
}
