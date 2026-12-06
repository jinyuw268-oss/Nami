// Misreporting of sample: one entry in the event catalogue is also called modelText, but it's a list of paths to "where fields are model text" (string[]),
// Not the text of the model; read it in the test, spell it, and never report it.ModelText Not the attributes of the name.
interface Spec { readonly type: string; readonly modelText: readonly string[] }
interface Loose { modelText: number }

export function paths(spec: Spec): string {
  const { modelText } = spec;
  const count = spec.modelText.length + modelText.length;
  return `${spec.type}: ${spec.modelText.join(',')}（${count}）` + JSON.stringify(spec) + String(spec.modelText) + Object.values(spec).length;
}

export function loose(value: Loose): number {
  return value.modelText + 1;
}
