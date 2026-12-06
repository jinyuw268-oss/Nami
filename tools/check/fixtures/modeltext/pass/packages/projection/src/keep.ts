// In the calculations, yes.ModelText Only transfer in whole: transfer, judgment, absence, construction, no other type of close name.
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
