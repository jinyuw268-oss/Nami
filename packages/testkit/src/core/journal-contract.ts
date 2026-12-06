// Journal, JournalStore* The present document was not edited before being sent to the United Nations translation services.MemoryJournal With built-in execution records (plugins/journal Run for the same team.
// To be achieved by CONTRACT_CATALOG Verify, press CONTRACT_PROJECTION Debit, press CONTRACT_MODULES The first time I saw the video was in the video.make ( ) Take care of this match and hand it over.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { access, writeFile } from 'node:fs/promises';
import type { Journal, JournalStore } from '@product/contracts';
import {
  createEventCatalog, integer, object, string, type EventCatalog, type EventDraft, type EventEnvelope, type EventTypeSpec, type SourceRef,
} from '@product/protocol';
import { defineContract } from './contract.js';
import { chainHash } from './hash-chain.js';

/** Debiting status of the contract: number of entries by type, last one noted It's...n. */
export interface ContractState { readonly headSeq: number; readonly counts: Readonly<Record<string, number>>; readonly lastN: number | null }

export const CONTRACT_PROJECTION = {
  projectionVersion: 'contract@1',
  initial: (): ContractState => ({ headSeq: 0, counts: {}, lastN: null }),
  apply(state: ContractState, event: EventEnvelope): ContractState {
    const counts = { ...state.counts, [event.type]: (state.counts[event.type] ?? 0) + 1 };
    const data = event.data;
    const n = event.type === 'contract.noted' && typeof data === 'object' && data !== null && 'n' in data && typeof data.n === 'number' ? data.n : state.lastN;
    return { headSeq: event.seq, counts, lastN: n };
  },
};

const spec = (type: 'contract.noted' | 'contract.blobbed', blobs: EventTypeSpec['blobs']): EventTypeSpec => ({
  type, v: 1, owner: '01', producers: ['orchestrator'], provenance: ['observed'], scope: [], corr: 'optional',
  payload: type === 'contract.noted' ? object({ n: integer() }) : object({ note: string() }), modelText: [], blobs, durable: true,
});

/** Two types of events for contractual purposes only; the creation module is orchestrator. */
export const CONTRACT_CATALOG: EventCatalog = createEventCatalog('contract-1', [spec('contract.noted', 'none'), spec('contract.blobbed', 'required')]);
export const CONTRACT_SOURCE: SourceRef = { plugin: 'builtin.orchestrator', version: '0.1.0' };
export const CONTRACT_MODULES: Readonly<Record<string, string>> = { 'builtin.orchestrator': 'orchestrator' };

export const noted = (n: number, extra: Partial<EventDraft> = {}): EventDraft => ({
  type: 'contract.noted', provenance: 'observed', actor: { kind: 'system', module: 'test' }, scope: {}, data: { n }, ...extra,
});

async function collect<T>(items: AsyncIterable<T>): Promise<T[]> {
  const out: T[] = [];
  for await (const item of items) out.push(item);
  return out;
}

async function rejection(promise: Promise<unknown>): Promise<{ name: string; reason: unknown; message: string }> {
  try {
    await promise;
  } catch (error) {
    // Expected failure: the contract requires a whole batch of rejections, and here it is wrongly checked out its shape.
    if (error instanceof Error) return { name: error.name, reason: 'reason' in error ? error.reason : undefined, message: error.message };
    throw error;
  }
  throw new assert.AssertionError({ message: '应当整批拒绝，却写进去了' });
}

/** Type of unqualified draft function (in writing)async, returns not arrays: type can block TypeScript Caller, unstoppable compiled plugins, and run with no.*/
const untyped = (make: (firstSeq: number) => unknown): ((firstSeq: number) => EventDraft[]) => make as (firstSeq: number) => EventDraft[];

export const journalContract = defineContract<Journal<ContractState>>({
  name: 'Journal',
  ids: ['E-12', 'I-01', 'I-02', 'I-03', 'I-18', 'I-21'],
  cases: [
    {
      title: 'append 盖章：序号从 1 起连续、标识带 evt_ 前缀、ts 取当前时钟，head 跟着走',
      async run(journal, env) {
        const [a, b] = await journal.append([noted(1), noted(2)]);
        assert.ok(a !== undefined && b !== undefined);
        assert.deepEqual([a.seq, b.seq], [1, 2]);
        assert.match(a.id, /^evt_[0-9A-HJKMNP-TV-Z]{26}$/);
        assert.equal(a.ts, env.clock.now());
        assert.deepEqual(a.source, CONTRACT_SOURCE);
        assert.equal(a.v, 1);
        assert.equal(journal.head(), 2);
      },
    },
    {
      title: '哈希链：第一条接空串，之后每条接上一条（01 第 6.3 节）',
      async run(journal) {
        const events = await journal.append([noted(1), noted(2), noted(3)]);
        let prev = '';
        for (const event of events) {
          assert.match(event.hash, /^[0-9a-f]{64}$/);
          assert.equal(event.hash, chainHash(prev, event));
          prev = event.hash;
        }
      },
    },
    {
      title: '时钟回拨时 ts 停在原值，不倒退（I-21）',
      async run(journal, env) {
        const [first] = await journal.append([noted(1)]);
        env.clock.jump(-60_000);
        const [second] = await journal.append([noted(2)]);
        assert.ok(first !== undefined && second !== undefined);
        assert.equal(second.ts, first.ts);
      },
    },
    {
      title: '一批里有一条不合格就整批拒绝（invalid），什么都不写',
      async run(journal) {
        await journal.append([noted(1)]);
        const bad = { ...noted(2), data: { n: 'x' } };
        const error = await rejection(journal.append([noted(3), bad]));
        assert.deepEqual([error.name, error.reason], ['JournalAppendError', 'invalid']);
        assert.equal(journal.head(), 1);
        const unknownType = await rejection(journal.append([{ ...noted(4), type: 'contract.unknown' }]));
        assert.equal(unknownType.reason, 'invalid');
        const futureCause = await rejection(journal.append([noted(5, { cause: 2 })]));
        assert.equal(futureCause.reason, 'invalid');
        assert.equal(journal.head(), 1);
      },
    },
    {
      title: 'guard 按最新状态同步判断，不满足就整批放弃（guard），原因带回来',
      async run(journal) {
        await journal.append([noted(7)]);
        const error = await rejection(journal.append([noted(8)], { guard: (state) => (state.lastN === 1 ? true : { reject: '前提不成立' }) }));
        assert.deepEqual([error.name, error.reason, error.message], ['JournalAppendError', 'guard', '前提不成立']);
        assert.equal(journal.head(), 1);
        const [ok] = await journal.append([noted(9)], { guard: (state) => (state.lastN === 7 ? true : { reject: '不该到这里' }) });
        assert.equal(ok?.seq, 2);
      },
    },
    {
      title: '草稿函数（Z-422）：拿到这一批第一条的序号，第二条的 cause 和数据里的序号字段指向第一条，读回来对得上',
      async run(journal) {
        await journal.append([noted(1)]);
        const given: number[] = [];
        const written = await journal.append((firstSeq) => {
          given.push(firstSeq);
          return [noted(0), noted(firstSeq, { cause: firstSeq })];
        });
        assert.deepEqual(given, [2]);
        assert.deepEqual(written.map((e) => [e.seq, e.cause, e.data]), [[2, undefined, { n: 0 }], [3, 2, { n: 2 }]]);
        const [stored] = await journal.get([3]);
        assert.deepEqual([stored?.cause, stored?.data], [2, { n: 2 }]);
        assert.deepEqual(await journal.append(() => []), []);
        assert.equal(journal.head(), 3);
      },
    },
    {
      title: '草稿函数（Z-422）：几批并发写入，各自拿到的 firstSeq 就是实际的序号；前一批被拒绝（不合格、guard）不占序号',
      async run(journal) {
        const given: number[] = [];
        const batch = (size: number) => (firstSeq: number): EventDraft[] => {
          given.push(firstSeq);
          return Array.from({ length: size }, (_, i) => noted(firstSeq + i, i === 0 ? {} : { cause: firstSeq }));
        };
        const results = await Promise.allSettled([
          journal.append([noted(1)]), journal.append(batch(2)), journal.append([{ ...noted(0), data: { n: 'x' } }]),
          journal.append(batch(3)), journal.append([noted(0)], { guard: () => ({ reject: '不要' }) }), journal.append(batch(1)),
        ]);
        assert.deepEqual(results.map((r) => r.status), ['fulfilled', 'fulfilled', 'rejected', 'fulfilled', 'rejected', 'fulfilled']);
        assert.deepEqual(given, [2, 4, 7]);
        for (const [i, first] of [[1, 2], [3, 4], [5, 7]] as const) {
          const r = results[i];
          assert.ok(r?.status === 'fulfilled');
          assert.deepEqual(r.value.map((e) => e.seq), r.value.map((_, k) => first + k));
          assert.deepEqual(r.value.map((e) => e.data), r.value.map((e) => ({ n: e.seq })));
        }
        assert.equal(journal.head(), 7);
      },
    },
    {
      title: '草稿函数（Z-422）：guard 不成立就不调函数；guard 拿到的是调函数之前的最新状态',
      async run(journal) {
        await journal.append([noted(5)]);
        let called = 0;
        const make = (firstSeq: number): EventDraft[] => {
          called += 1;
          return [noted(firstSeq)];
        };
        const error = await rejection(journal.append(make, { guard: (state) => (state.lastN === 1 ? true : { reject: '前提不成立' }) }));
        assert.deepEqual([error.reason, error.message, called], ['guard', '前提不成立', 0]);
        const [ok] = await journal.append(make, { guard: (state) => (state.lastN === 5 ? true : { reject: '不该到这里' }) });
        assert.deepEqual([ok?.seq, called], [2, 1]);
      },
    },
    {
      title: '草稿函数（Z-422）：抛错、返回 Promise、返回的不是数组、cause 指向同批后面的事件，都整批按 invalid 拒绝，之后的序号照样连续',
      async run(journal) {
        await journal.append([noted(1)]);
        const thrown = await rejection(journal.append(() => {
          throw new Error('算不出来');
        }));
        assert.equal(thrown.reason, 'invalid');
        assert.match(thrown.message, /算不出来/);
        const promised = await rejection(journal.append(untyped(async (firstSeq) => [noted(firstSeq)])));
        assert.equal(promised.reason, 'invalid');
        assert.match(promised.message, /函数必须是同步的/);
        const notArray = await rejection(journal.append(untyped(() => noted(0))));
        assert.equal(notArray.reason, 'invalid');
        const forward = await rejection(journal.append((firstSeq) => [noted(0, { cause: firstSeq + 1 }), noted(1)]));
        assert.equal(forward.reason, 'invalid');
        assert.equal(journal.head(), 1);
        const [next] = await journal.append((firstSeq) => [noted(firstSeq)]);
        assert.deepEqual([next?.seq, next?.data], [2, { n: 2 }]);
      },
    },
    {
      title: 'view() 是提交后的实时推算；snapshot(at) 给出那个序号时的状态',
      async run(journal) {
        await journal.append([noted(1), noted(2)]);
        await journal.append([noted(3)]);
        assert.deepEqual(journal.view(), { headSeq: 3, counts: { 'contract.noted': 3 }, lastN: 3 });
        const snap = await journal.snapshot(2);
        assert.deepEqual(snap, { atSeq: 2, projectionVersion: 'contract@1', state: { headSeq: 2, counts: { 'contract.noted': 2 }, lastN: 2 } });
        assert.equal((await journal.snapshot()).atSeq, 3);
      },
    },
    {
      title: 'read 按序号升序，按序号范围、类型、关联号、根任务、Agent、命令编号与条数过滤；get 取指定的几条',
      async run(journal, env) {
        const root = env.ids.next('tsk');
        const agent = env.ids.next('agt');
        const command = env.ids.next('cmd');
        await journal.append([
          noted(1, { corr: 'c1' }), noted(2, { scope: { rootTaskId: root } }), noted(3, { scope: { agentId: agent } }),
          noted(4, { actor: { kind: 'user', commandId: command } }), noted(5, { corr: 'c1' }),
        ]);
        const seqs = async (q: Parameters<typeof journal.read>[0]): Promise<number[]> => (await collect(journal.read(q))).map((e) => e.seq);
        assert.deepEqual(await seqs({}), [1, 2, 3, 4, 5]);
        assert.deepEqual(await seqs({ afterSeq: 1, untilSeq: 4 }), [2, 3, 4]);
        assert.deepEqual(await seqs({ corr: 'c1' }), [1, 5]);
        assert.deepEqual(await seqs({ rootTaskId: root }), [2]);
        assert.deepEqual(await seqs({ agentId: agent }), [3]);
        assert.deepEqual(await seqs({ commandId: command }), [4]);
        assert.deepEqual(await seqs({ types: ['contract.blobbed'] }), []);
        assert.deepEqual(await seqs({ limit: 2 }), [1, 2]);
        assert.deepEqual((await journal.get([4, 2])).map((e) => e.seq), [2, 4]);
      },
    },
    {
      title: 'subscribe 先补发断点之后的、再推新的，按序号不重复；推送时事件已落盘；取消后不再推',
      async run(journal) {
        await journal.append([noted(1), noted(2)]);
        const seen: number[] = [];
        const unsubscribe = journal.subscribe(1, (event) => {
          assert.ok(journal.head() >= event.seq);
          seen.push(event.seq);
        });
        await journal.append([noted(3)]);
        await journal.append([noted(4)]);
        assert.deepEqual(seen, [2, 3, 4]);
        unsubscribe();
        await journal.append([noted(5)]);
        assert.deepEqual(seen, [2, 3, 4]);
      },
    },
    {
      title: '大块内容：put 给出 sha256 与大小，open 读回原样，同样内容去重；stage 写完 commit 与 put 一致；引用不存在的拒绝',
      async run(journal) {
        const bytes = new TextEncoder().encode('笔记内容');
        const ref = await journal.blobs.put(bytes, 'text/plain');
        assert.deepEqual(ref, { hash: createHash('sha256').update(bytes).digest('hex'), size: bytes.length, mime: 'text/plain' });
        const opened = await journal.blobs.open(ref);
        assert.ok(!('purged' in opened));
        assert.deepEqual(Buffer.concat(await collect(opened)), Buffer.from(bytes));
        const staged = await journal.blobs.stage();
        await writeFile(staged.path, bytes);
        assert.deepEqual(await staged.commit('text/plain'), ref);
        const [withBlob] = await journal.append([{ ...noted(0), type: 'contract.blobbed', data: { note: 'x' }, blobs: [ref] }]);
        assert.deepEqual(withBlob?.blobs, [ref]);
        const missing = { ...ref, hash: 'f'.repeat(64) };
        const error = await rejection(journal.append([{ ...noted(0), type: 'contract.blobbed', data: { note: 'y' }, blobs: [missing] }]));
        assert.equal(error.reason, 'invalid');
      },
    },
    {
      title: '大块内容：stage 写了一半 discard，暂存文件删掉、内容不提交；再调一次也不出错（01 第 6.4 节，Z-401）',
      async run(journal) {
        const bytes = new TextEncoder().encode('写了一半不要了');
        const staged = await journal.blobs.stage();
        await writeFile(staged.path, bytes);
        await staged.discard();
        await assert.rejects(access(staged.path));
        const ref = { hash: createHash('sha256').update(bytes).digest('hex'), size: bytes.length, mime: 'text/plain' };
        assert.deepEqual(await journal.blobs.open(ref), { purged: true });
        await staged.discard();
      },
    },
    {
      title: '大块内容：opts.name 原样落进 BlobRef.name，put 与 stage 的 commit 都是；库不清洗（01 第 6.4 节，Z-408）',
      async run(journal) {
        const bytes = new TextEncoder().encode('带名字的内容');
        const name = '../报告 v2.pdf';
        const ref = await journal.blobs.put(bytes, 'application/pdf', { name });
        assert.equal(ref.name, name);
        assert.equal(ref.hash, createHash('sha256').update(bytes).digest('hex'));
        const staged = await journal.blobs.stage();
        await writeFile(staged.path, bytes);
        assert.deepEqual(await staged.commit('application/pdf', { name: '截图.png' }), { ...ref, name: '截图.png' });
        const [withBlob] = await journal.append([{ ...noted(0), type: 'contract.blobbed', data: { note: 'n' }, blobs: [ref] }]);
        assert.deepEqual(withBlob?.blobs, [ref]);
      },
    },
  ],
});

const sealed = (producer: Journal<ContractState>, n: number): Promise<EventEnvelope[]> =>
  producer.append(Array.from({ length: n }, (_, i) => noted(i + 1)));

/**
 * JournalStore (01 § 6.7; 02 § 5.3 R1 to R5).store Empty, the measured, producer It's another one with the same configuration.Journal,
 * It's only for numbering, stamping, and it's a Hussey thing.
 */
export const journalStoreContract = defineContract<{ store: JournalStore; producer: Journal<ContractState> }>({
  name: 'JournalStore',
  ids: ['E-12', 'I-01'],
  cases: [
    {
      title: 'tail 在空记录时为 { seq: 0, hash: "" }；appendSealed 接上之后 tail 是最后一条',
      async run({ store, producer }) {
        assert.deepEqual(await store.tail(), { seq: 0, hash: '' });
        const events = await sealed(producer, 3);
        const last = events.at(-1);
        assert.ok(last !== undefined);
        assert.deepEqual(await store.appendSealed(events), { seq: 3, hash: last.hash });
        assert.deepEqual(await store.tail(), { seq: 3, hash: last.hash });
        assert.deepEqual((await store.readRange({ afterSeq: 1, limit: 10 })).map((e) => e.seq), [2, 3]);
        assert.deepEqual((await store.readRange({ afterSeq: 0, untilSeq: 2, limit: 1 })).map((e) => e.seq), [1]);
      },
    },
    {
      title: 'appendSealed：序号不紧接末尾或哈希接不上就整批拒绝，什么都不写',
      async run({ store, producer }) {
        const events = await sealed(producer, 3);
        await assert.rejects(store.appendSealed(events.slice(1)));
        const forged = events.map((e, i) => (i === 1 ? { ...e, hash: '0'.repeat(64) } : e));
        await assert.rejects(store.appendSealed(forged));
        assert.deepEqual(await store.tail(), { seq: 0, hash: '' });
      },
    },
    {
      title: '大块内容按 base64 分块存取，blobRead 按偏移和长度读回',
      async run({ store }) {
        const { uploadId } = await store.blobBegin('text/plain');
        await store.blobChunk(uploadId, Buffer.from('hello ').toString('base64'));
        await store.blobChunk(uploadId, Buffer.from('world').toString('base64'));
        const ref = await store.blobCommit(uploadId);
        assert.equal(ref.size, 11);
        assert.equal(ref.hash, createHash('sha256').update('hello world').digest('hex'));
        const part = await store.blobRead(ref, 6, 5);
        assert.equal(typeof part === 'string' ? Buffer.from(part, 'base64').toString('utf8') : part, 'world');
      },
    },
  ],
});
