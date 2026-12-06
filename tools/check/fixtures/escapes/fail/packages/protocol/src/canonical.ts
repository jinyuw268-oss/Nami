// protocol 里别的文件也不行：要解析 JSON 就经 parseJson（packages/protocol/src/json.ts）
export const f = JSON.parse('{}'); // expect: CR-03
