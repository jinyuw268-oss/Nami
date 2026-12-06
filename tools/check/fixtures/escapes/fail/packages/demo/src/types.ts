// Type of escape: any It's not empty.as unknown as,@ts-Command Comment
export function a(x: any): void { // expect: CR-02
  void x;
}

export const b = <T,>(v: unknown): T => v as unknown as T; // expect: CR-02

export const b2 = <T,>(v: string): T => (v as unknown) as T; // expect: CR-02

export function c(map: Map<string, number>): number {
  return map.get('k')!; // expect: CR-02
}

export class Holder {
  value!: number; // expect: CR-02
}

export function d(v: string): number {
  return (v as any).length; // expect: CR-02
}

// @ts-ignore  expect: CR-02
export const e: number = 'x';

/* @ts-expect-error */ export const f: number = 'y'; // expect: CR-02

// @ts-nocheck  expect: CR-02
export const g = 1;
