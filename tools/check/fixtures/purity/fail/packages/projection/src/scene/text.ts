// E-03: extrapolation of non-read model text.
interface Summary { modelText: string }
export function read(s: Summary): string {
  return s.modelText; // expect: E-03
}
export function read2(s: Summary): string {
  return s['modelText']; // expect: E-03
}
export function read3({ modelText }: Summary): string { // expect: E-03
  return modelText;
}
export function read4(s: Summary): string {
  let modelText = '';
  ({ modelText } = s); // expect: E-03
  return modelText;
}
export function read5(s: Summary): string {
  const { modelText: renamed } = s; // expect: E-03
  return renamed;
}
