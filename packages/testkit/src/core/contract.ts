// defineContract（11 第 4.4 节；E-12）：同一组契约用例注册到多个实现上（内置实现、替身、经通用代理），每条用例一个 node:test 测试，
// 测试名带用例组的编号标签（CR-18）。每条用例新建实现、用完关掉，用例失败也关。
import { describe, test } from 'node:test';
import { FakeClock, FAKE_CLOCK_START } from './fake-clock.js';
import { SeededIds, SeededRandom } from './seeded.js';
import { tempDir } from './temp-dir.js';

export type ContractVia = 'direct' | 'generic_proxy';

/** 每条用例一份：时钟、标识、随机数都是新的、确定的（同一组参数同一串）。11 只给了名字，内容暂定。 */
export interface ContractEnv {
  readonly via: ContractVia;
  readonly clock: FakeClock;
  readonly ids: SeededIds;
  readonly random: SeededRandom;
  tempDir(label?: string): string;
}

export interface ContractCase<T> { title: string; run(impl: T, env: ContractEnv): Promise<void> }
export interface ContractSpec<T> { name: string; ids: string[]; cases: ContractCase<T>[] }
export interface ContractSubject<T> { impl: T; close(): Promise<void> }
/** 文档写的是 () => Promise<…>；多给一个 env，不用它的实现照样能传进来。 */
export type ContractMake<T> = (env: ContractEnv) => Promise<ContractSubject<T>>;
/** label 区分同一契约的多个实现（文档没写，暂定）。 */
export interface ContractOptions { via?: ContractVia; label?: string }

const ENV_SEED = 1;

export function makeContractEnv(via: ContractVia): ContractEnv {
  const clock = new FakeClock(FAKE_CLOCK_START);
  return { via, clock, ids: new SeededIds({ seed: ENV_SEED, clock }), random: new SeededRandom(ENV_SEED), tempDir: (label) => tempDir(label) };
}

export async function runContractCase<T>(contractCase: ContractCase<T>, make: ContractMake<T>, via: ContractVia): Promise<void> {
  const env = makeContractEnv(via);
  const subject = await make(env);
  try {
    await contractCase.run(subject.impl, env);
  } finally {
    await subject.close();
  }
}

export function defineContract<T>(spec: ContractSpec<T>): (make: ContractMake<T>, opts?: ContractOptions) => void {
  const tags = spec.ids.map((id) => `[${id}]`).join(' ');
  return (make, opts = {}) => {
    const via = opts.via ?? 'direct';
    const parts = [spec.name, opts.label, via === 'generic_proxy' ? '经通用代理' : undefined];
    // 注册即可：node:test 按注册先后逐个跑，结果由它汇报，这里不等。
    void describe(parts.filter((part) => part !== undefined).join(' · '), () => {
      for (const contractCase of spec.cases) void test(`${tags} ${contractCase.title}`, () => runContractCase(contractCase, make, via));
    });
  };
}
