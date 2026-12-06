// defineContract (11) Section 4.4; E-12): one example each of the same set of contracts registered to multiple realizations (inline, double, general agent)node:test Test,
// Test name with a numbering label for the example group (CR-18... everymericularmericity,useout, andfailure.
import { describe, test } from 'node:test';
import { FakeClock, FAKE_CLOCK_START } from './fake-clock.js';
import { SeededIds, SeededRandom } from './seeded.js';
import { tempDir } from './temp-dir.js';

export type ContractVia = 'direct' | 'generic_proxy';

/** Each example is given: clocks, markings, random numbers are new, and established (the same set of parameters is the same string).11 Only names are given, and the content is provisional.*/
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
/** Document written () = >Promise...;one more.env It's not going to work.*/
export type ContractMake<T> = (env: ContractEnv) => Promise<ContractSubject<T>>;
/** label Distinguishing multiple realizations of the same contract (document not written, provisional).*/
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
    // Registration will be sufficient: node:test Run it in the order of registration, and it reports the results, not here.
    void describe(parts.filter((part) => part !== undefined).join(' · '), () => {
      for (const contractCase of spec.cases) void test(`${tags} ${contractCase.title}`, () => runContractCase(contractCase, make, via));
    });
  };
}
