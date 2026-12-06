// 误报样例：事件目录的登记项也有一个叫 modelText 的属性，但它是“哪些字段是模型文字”的路径清单（string[]），
// 不是模型写的文字；测试里读它、拼它、遍历它都不报（11 第 3.2 节：认的是 ModelText，不是叫这个名字的属性）。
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
