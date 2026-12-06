// I-02 Each match list of events (01 § 10; 11 § 6.3): used EventCatalog.checkDraft Re-check each article - the type is registered, the version is known,
// Data are valid (upgraded in the old version), the nature of the source is fully linked to the generator ' s list, and the link numbers are consistent with the large content references.
// Generater and on writing seal It's...producerOf Same recognition: check assembly module tables first (beginning)models It's...test.fake-model Yes.models No, it's not.fake-model)
// I'm not gonna press anything else in the form.builtin.The name.test.Name of the name, third party identification with plugin. Form service.started The component report is restored: sandbox- Where is it?exec, the remaining same name (01 Section 2.5, end of section).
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

/** The assembly module table in the record: the plugin that serves a certain position → the name of the module at this location. The last start covered the previous time.*/
export function assemblyModules(events: readonly EventEnvelope[]): Readonly<Record<string, string>> {
  const modules: Record<string, string> = {};
  for (const event of events) {
    if (!isStarted(event)) continue;
    for (const entry of event.data.components.components) modules[entry.plugin] = SLOT_MODULE[entry.slot];
  }
  return modules;
}

/** Plugin identification, → module name, check and intercept.seal It's...producerOf No other names.*/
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
