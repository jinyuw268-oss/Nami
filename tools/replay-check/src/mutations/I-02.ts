// I-02 Bad record.(11 I'm sorry 6.3 Section):Unknown type;The creators who are not on the list.;Fill in the missing link.Pick the one that can be changed by clicking on the directory.,The catalogue adds a field and doesn't have to change it..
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

/** The core catalogue now does not contain the type of required connection, and the missing link cannot be created for the existing good record, but not for the group.*/
export const mutations: readonly Mutation[] = mutationsFor(coreEventCatalog).filter((m) => m.name !== '缺必填关联');
