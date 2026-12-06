// CR-12: Read ModelText The various writings of the content, one in each row.
import type { ModelText } from '@product/protocol';

interface Summary { title: ModelText; note?: ModelText; parts: ModelText[] }
interface Copy { modelText: string }

export function reads(s: Summary): unknown[] {
  const a = s.title.modelText; // expect: CR-12
  const b = s.note?.truncated; // expect: CR-12
  const c = s.title.fullRef; // expect: CR-12
  const d = s.title['modelText']; // expect: CR-12
  const key = 'modelText' as const;
  const e = s.title[key]; // expect: CR-12
  const f = s.title.toString(); // expect: CR-12
  const g = s.parts.map((part) => part.modelText); // expect: CR-12
  return [a, b, c, d, e, f, g];
}

export function destructures(s: Summary, { modelText: inParam }: ModelText): unknown[] { // expect: CR-12
  const { modelText } = s.title; // expect: CR-12
  const { title: { truncated } } = s; // expect: CR-12
  let later = '';
  ({ modelText: later } = s.title); // expect: CR-12
  const copy = { ...s.title }; // expect: CR-12
  return [inParam, modelText, truncated, later, copy];
}

export function strings(s: Summary): unknown[] {
  const a = `标题：${s.title}`; // expect: CR-12
  const b = '标题：' + s.title; // expect: CR-12
  let c = '';
  c += s.note; // expect: CR-12
  const d = String(s.title); // expect: CR-12
  const e = JSON.stringify(s); // expect: CR-12
  const f = JSON.stringify({ wrapped: [s.parts] }); // expect: CR-12
  const g = Object.values(s.title); // expect: CR-12
  return [a, b, c, d, e, f, g];
}

export function lookalike(copy: Copy): string {
  return copy.modelText; // expect: CR-12
}

export function generic<T extends ModelText>(t: T): string {
  return t.modelText; // expect: CR-12
}
