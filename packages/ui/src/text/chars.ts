// Character layer for approving cards (10 Section 5.4): Internationalized domain names by-line punycode;the command keys and the host are taken from the authorized object and used to highlight.
// Browser and Node Both.URL No more dependency. Already.ASCII The host does not repeat.
import type { ApprovalRequest } from '@product/protocol';

export function punycodeOf(host: string): string | undefined {
  if (host === '' || /[\s/\\]/.test(host)) return undefined;
  let ascii: string;
  try {
    ascii = new URL(`http://${host}`).hostname;
  } catch (error) {
    // Expected failure: Not URL Do not write if you recognize a domain name.punycode.
    if (error instanceof Error) return undefined;
    throw error;
  }
  if (ascii === host.toLowerCase()) return undefined;
  if (!ascii.split('.').some((label) => label.startsWith('xn--'))) return undefined;
  return ascii;
}

const URL_HOST = /https?:\/\/([^/?#\s]+)/gi;

/** The internationalized domain name that appears in a text. The harvest is shown in parallel.punycode. */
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

/** The specter of the authorized object is highlighted: the command key, the website host... not from the action target, so that the words that are not written in the object are not drawn out.*/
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
