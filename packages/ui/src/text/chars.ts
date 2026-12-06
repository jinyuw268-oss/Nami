// 审批卡片的字符层（10 第 5.4 节）：国际化域名旁写 punycode；命中的命令键和主机从授权对象里取，用来高亮。
// 用浏览器和 Node 都有的 URL，不另加依赖。已经是 ASCII 的主机不重复写。
import type { ApprovalRequest } from '@product/protocol';

export function punycodeOf(host: string): string | undefined {
  if (host === '' || /[\s/\\]/.test(host)) return undefined;
  let ascii: string;
  try {
    ascii = new URL(`http://${host}`).hostname;
  } catch (error) {
    // 预期失败：这段不是 URL 认的域名，就不写 punycode。
    if (error instanceof Error) return undefined;
    throw error;
  }
  if (ascii === host.toLowerCase()) return undefined;
  if (!ascii.split('.').some((label) => label.startsWith('xn--'))) return undefined;
  return ascii;
}

const URL_HOST = /https?:\/\/([^/?#\s]+)/gi;

/** 一段文字里出现的国际化域名，收成要并列显示的 punycode。 */
export function punycodeIn(text: string): string | undefined {
  const found = new Set<string>();
  for (const match of text.matchAll(URL_HOST)) {
    const host = (match[1] ?? '').replace(/:\d+$/, '');
    const ascii = punycodeOf(host);
    if (ascii !== undefined) found.add(ascii);
  }
  const direct = punycodeOf(text);
  if (direct !== undefined) found.add(direct);
  return found.size === 0 ? undefined : [...found].join('、');
}

/** 授权对象里要高亮的片段：命令键、网站主机。不从动作目标取，免得把没写进对象的词划出来。 */
export function hitNeedles(objects: ApprovalRequest['options']['objects']): string[] {
  const out: string[] = [];
  for (const entry of objects) {
    for (const matcher of [entry.default, entry.wider]) {
      if (matcher === undefined) continue;
      if (matcher.kind === 'command') {
        const key = matcher.key.join(' ');
        if (key.length >= 2) out.push(key);
      } else if (matcher.kind === 'site' && matcher.rule.host.length >= 2) out.push(matcher.rule.host);
    }
  }
  return out;
}

export function splitHits(text: string, needles: readonly string[]): { text: string; hit: boolean }[] {
  const usable = [...new Set(needles.filter((needle) => needle.length >= 2))].sort((a, b) => b.length - a.length);
  if (usable.length === 0 || text === '') return [{ text, hit: false }];
  const parts: { text: string; hit: boolean }[] = [];
  let index = 0;
  while (index < text.length) {
    const rest = text.slice(index);
    const hit = usable.find((needle) => rest.startsWith(needle));
    if (hit !== undefined) {
      parts.push({ text: hit, hit: true });
      index += hit.length;
      continue;
    }
    const next = usable.map((needle) => rest.indexOf(needle)).filter((at) => at > 0).sort((a, b) => a - b)[0];
    const end = next === undefined ? text.length : index + next;
    parts.push({ text: text.slice(index, end), hit: false });
    index = end;
  }
  return parts;
}
