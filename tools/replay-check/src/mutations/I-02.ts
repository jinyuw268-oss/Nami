// I-02 的坏记录（11 第 6.3 节）：未知类型；不在名单里的产生者；缺必填关联。按目录挑能改的那条，目录加了领域也不用改。
import { coreEventCatalog, PRODUCER_MODULES, type EventCatalog, type EventEnvelope } from '@product/protocol';
import { reseal, type Mutation } from '../../mutate.js';
import { assemblyModules, producerOf } from '../invariants/I-02.js';

function replaceAt(good: readonly EventEnvelope[], i: number, event: EventEnvelope): { events: EventEnvelope[]; at: number } {
  const events = [...good];
  events[i] = event;
  return { events: reseal(events, i), at: event.seq };
}

function pick(good: readonly EventEnvelope[], ok: (event: EventEnvelope) => boolean, what: string): number {
  const i = good.findIndex(ok);
  if (i < 0) throw new Error(`好记录里没有能造“${what}”的事件`);
  return i;
}

export function mutationsFor(catalog: EventCatalog): readonly Mutation[] {
  return [
    {
      name: '未知类型',
      apply(good) {
        const i = pick(good, () => true, '未知类型');
        const event = good[i];
        if (event === undefined) throw new Error('取不到事件');
        return replaceAt(good, i, { ...event, type: 'unknown.not_in_catalog' });
      },
    },
    {
      name: '不在名单里的产生者',
      apply(good) {
        const modules = assemblyModules(good);
        const outsider = (event: EventEnvelope): string | undefined => {
          const producers = catalog.get(event.type)?.producers ?? [];
          return PRODUCER_MODULES.find((module) => !producers.includes(module) && module !== producerOf(event.source.plugin, modules));
        };
        const i = pick(good, (event) => catalog.get(event.type) !== undefined && outsider(event) !== undefined, '不在名单里的产生者');
        const event = good[i];
        const module = event === undefined ? undefined : outsider(event);
        if (event === undefined || module === undefined) throw new Error('取不到事件');
        return replaceAt(good, i, { ...event, source: { ...event.source, plugin: `builtin.${module}` } });
      },
    },
    {
      name: '缺必填关联',
      apply(good) {
        const i = pick(good, (event) => (catalog.get(event.type)?.scope.length ?? 0) > 0, '缺必填关联');
        const event = good[i];
        const key = event === undefined ? undefined : catalog.get(event.type)?.scope[0];
        if (event === undefined || key === undefined) throw new Error('取不到事件');
        const scope = Object.fromEntries(Object.entries(event.scope).filter(([k]) => k !== key));
        return replaceAt(good, i, { ...event, scope });
      },
    },
  ];
}

/** 核心目录现在没有带必填关联的类型，“缺必填关联”对现有的好记录造不出来，先不放进这一组（测试里用加了类型的目录核）。 */
export const mutations: readonly Mutation[] = mutationsFor(coreEventCatalog).filter((m) => m.name !== '缺必填关联');
