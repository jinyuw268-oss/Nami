// markTestOnly：测试专用入口（回放服务器、FaultProxy、控制通道）在文件顶层调用它，登记“我只给测试用”（11 第 3.3 节第二道查法，SR-82）。
// 用法：在那个文件的模块顶层写一行（必须是顶层的调用语句，字面量必须直接写在参数里）：
//   markTestOnly('@@test-only@@/fault-proxy');
// check:release 在打包产物的全部文件里搜 @@test-only@@/ 这个前缀，搜到就失败；tools/check/test-only.json 列出必须带标记的源文件，
// 源码侧缺了顶层调用也失败。名字只写小写字母、数字和短横线（模块名，如 fault-proxy、control-channel、replay-server）。
// 这个函数自己不改变任何行为，只记在一个集合里，测试可以用 testOnlyMarks() 查；放在 accept 分区，不动 core 分区（A 线的）。
export const TEST_ONLY_PREFIX = '@@test-only@@/';
export type TestOnlyName = `@@test-only@@/${string}`;

const MODULE_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const marks = new Set<string>();

export function markTestOnly(name: TestOnlyName): void {
  const module = name.startsWith(TEST_ONLY_PREFIX) ? name.slice(TEST_ONLY_PREFIX.length) : '';
  if (!MODULE_NAME.test(module)) throw new Error(`测试专用标记要写成 ${TEST_ONLY_PREFIX}<模块名>（小写字母、数字、短横线），收到“${name}”`);
  marks.add(name);
}

/** 目前已登记的测试专用标记（按登记顺序）。 */
export function testOnlyMarks(): readonly string[] {
  return [...marks];
}
