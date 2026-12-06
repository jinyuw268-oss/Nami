// I-02 每条合乎事件目录（01 第 10 节；11 第 6.3 节）：用 EventCatalog.checkDraft 对每条重新校验——类型已登记、版本已知、
// 数据合格（旧版本先升级）、来源性质与产生者在名单里、必填关联齐全、关联号与大块内容引用合乎目录。
// 产生者与写入时 seal 的 producerOf 同一认法：先查装配模块表（担任 models 的 test.fake-model 是 models，不是 fake-model）
// 表里没有的再按 builtin.<名字>、test.<名字> 取名字，第三方用插件标识。表从 service.started 的组件报告还原：sandbox 位置是 exec，其余同名（01 第 2.5 节末条）。
import { producerOf as sealProducer } from '@product/journal';
import { coreEventCatalog, pluginId, type EventCatalog, type EventDraft, type EventEnvelope, type SlotId } from '@product/protocol';
import type { InvariantCheck } from '../../invariant.js';
import type { Violation } from '../../verify-report.js';

const SLOT_MODULE: Readonly<Record<SlotId, string>> = {
  journal: 'journal', secrets: 'secrets', policy: 'policy', sandbox: 'exec',
  gateway: 'gateway', models: 'models', runtime: 'runtime', orchestrator: 'orchestrator',
};

function isStarted(event: EventEnvelope): event is EventEnvelope<'service.started'> {
  return event.type === 'service.started';
}

/** 记录里的装配模块表：担任某个位置的插件 → 这个位置的模块名。后一次启动覆盖前一次。 */
export function assemblyModules(events: readonly EventEnvelope[]): Readonly<Record<string, string>> {
  const modules: Record<string, string> = {};
  for (const event of events) {
    if (!isStarted(event)) continue;
    for (const entry of event.data.components.components) modules[entry.plugin] = SLOT_MODULE[entry.slot];
  }
  return modules;
}

/** 插件标识 → 模块名。查表和截取都走 seal 的 producerOf，不另起一套名字。 */
export function producerOf(plugin: string, modules: Readonly<Record<string, string>> = {}): string {
  const checked = pluginId.check(plugin);
  if (!checked.ok) return plugin;
  return sealProducer({ plugin: checked.value, version: '0.0.0' }, modules).module;
}

function draftOf(event: EventEnvelope): EventDraft {
  const { type, v, provenance, actor, scope, corr, cause, data, blobs, via } = event;
  return {
    type, v, provenance, actor, scope, data,
    ...(corr === undefined ? {} : { corr }), ...(cause === undefined ? {} : { cause }),
    ...(blobs === undefined ? {} : { blobs }), ...(via === undefined ? {} : { via }),
  };
}

export function catalogInvariant(catalog: EventCatalog): InvariantCheck {
  return {
    id: 'I-02',
    check(record) {
      const modules = assemblyModules(record.events);
      const violations: Violation[] = [];
      for (const event of record.events) {
        const checked = catalog.checkDraft(draftOf(event), producerOf(event.source.plugin, modules));
        if (!checked.ok) {
          const text = checked.issues.map((issue) => (issue.path === '' ? issue.message : `${issue.path}：${issue.message}`)).join('；');
          violations.push({ seq: event.seq, message: `${event.type} 不合目录 ${catalog.version}：${text}`, basis: [] });
        }
      }
      return { checked: record.events.length, violations };
    },
  };
}

export const invariant: InvariantCheck = catalogInvariant(coreEventCatalog);
