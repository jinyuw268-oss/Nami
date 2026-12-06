// 定义 parseJson 的文件（packages/protocol/src/json.ts）：放行 JSON.parse
export function parseText(text: string): unknown {
  return JSON.parse(text);
}
