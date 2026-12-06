// markTestOnly: Test the special entrance (release server, FaultProxy The control channel) calls it at the top of the file and registers "I'll only give you the test" (11 § 3.3, second track, SR-82).
// Usage: Write a line at the top of the module of that document (must be a top-level truncation, the word must be written directly in the parameters):
//   markTestOnly('@@test-only@@/fault-proxy');
// check:release Search all the files that wrap up the product @test-only@@/This prefix, it's a failure to find it.tools/check/test-only.json Lists the source files that must be marked,
// The top-level calls missing on the source side have failed.... Names only write lowercase letters, numbers and short-wire lines (module names, e.g.)fault-proxy, control-channel, replay-server).
// This function does not change any behavior by itself, but is recorded in a collection. The test is used.testOnlyMarks () Check; placed accept Division, don't move.core Division (%2)A- The wire.
export const TEST_ONLY_PREFIX = '@@test-only@@/';
export type TestOnlyName = `@@test-only@@/${string}`;

const MODULE_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const marks = new Set<string>();

export function markTestOnly(name: TestOnlyName): void {
  const module = name.startsWith(TEST_ONLY_PREFIX) ? name.slice(TEST_ONLY_PREFIX.length) : '';
  if (!MODULE_NAME.test(module)) throw new Error(`测试专用标记要写成 ${TEST_ONLY_PREFIX}<模块名>（小写字母、数字、短横线），收到“${name}”`);
  marks.add(name);
}

/** Test-specific markings currently registered (in order of registration).*/
export function testOnlyMarks(): readonly string[] {
  return [...marks];
}
