import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defineContract, makeContractEnv, runContractCase, type ContractEnv } from '../../src/core/contract.js';
import { FakeClock } from '../../src/core/fake-clock.js';

interface Counter { value(): number; bump(): Promise<void> }

const log: string[] = [];

const counterContract = defineContract<Counter>({
  name: 'Counter',
  ids: ['E-12'],
  cases: [
    {
      title: '新建时为 0',
      async run(impl) {
        log.push('case:zero');
        assert.equal(impl.value(), 0);
      },
    },
    {
      title: 'bump 加一',
      async run(impl, env) {
        log.push(`case:bump:${env.via}`);
        await impl.bump();
        assert.equal(impl.value(), 1);
        assert.ok(env.clock instanceof FakeClock);
      },
    },
  ],
});

function makeCounter(label: string) {
  return async (env: ContractEnv) => {
    log.push(`make:${label}:${env.via}`);
    let n = 0;
    const impl: Counter = { value: () => n, bump: async () => { n += 1; } };
    return { impl, close: async () => { log.push(`close:${label}`); } };
  };
}

counterContract(makeCounter('a'));
counterContract(makeCounter('b'), { via: 'generic_proxy', label: '代理' });

test('[E-12] defineContract：每个实现的每条用例各跑一次，每次新建、用完关掉，via 传给实现和用例', () => {
  assert.deepEqual(log, [
    'make:a:direct', 'case:zero', 'close:a', 'make:a:direct', 'case:bump:direct', 'close:a',
    'make:b:generic_proxy', 'case:zero', 'close:b', 'make:b:generic_proxy', 'case:bump:generic_proxy', 'close:b',
  ]);
});

test('[E-12] runContractCase：用例失败也关掉实现，失败照样抛出', async () => {
  const closed: string[] = [];
  const failing = { title: '失败的用例', run: async () => { throw new Error('用例失败'); } };
  await assert.rejects(
    runContractCase(failing, async () => ({ impl: {}, close: async () => { closed.push('closed'); } }), 'direct'),
    /用例失败/,
  );
  assert.deepEqual(closed, ['closed']);
});

test('[E-12] makeContractEnv：时钟、标识、随机数每次都是新的，同一组参数得到同一串', () => {
  const one = makeContractEnv('direct');
  const two = makeContractEnv('direct');
  assert.notEqual(one.clock, two.clock);
  assert.equal(one.clock.now(), two.clock.now());
  assert.equal(one.ids.next('tsk'), two.ids.next('tsk'));
  assert.equal(one.random.next(), two.random.next());
  assert.equal(makeContractEnv('generic_proxy').via, 'generic_proxy');
});
