// 推算里对 ModelText 只整体转交：转交、判断有没有、构造、名字相近的别的类型都不报。
import { modelText, type BlobRef, type ModelText } from '@product/protocol';

interface Data { summary?: ModelText; reason: ModelText; count: number }
interface Report { truncated: boolean; fullRef?: BlobRef; text: string }

export function keep(data: Data): { summary?: ModelText; reason: ModelText } {
  return data.summary === undefined ? { reason: data.reason } : { summary: data.summary, reason: data.reason };
}

export function present(data: Data): boolean {
  return data.summary !== undefined && data.summary !== null;
}

export function build(text: string): ModelText {
  return { modelText: text, truncated: false };
}

export function cut(report: Report): string {
  return report.truncated && report.fullRef !== undefined ? `${report.text}…` : report.text + '。';
}

export function label(count: number): string {
  return `共 ${count} 条` + JSON.stringify({ count }) + String(count);
}

export function pick(data: Data): ModelText[] {
  const { summary, reason } = data;
  return summary === undefined ? [reason] : [summary, reason];
}

export function valid(value: unknown): boolean {
  return modelText.check(value).ok && modelText.name === 'ModelText';
}
