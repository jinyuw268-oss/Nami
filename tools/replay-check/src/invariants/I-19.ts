// I-19 Limitation of origin (01 Art. 2.2 Art. 4, § 10; 02 Art. 4.1 D-14).
// Third party and writing seal It's...producerOf Same recognition: Plugin identifier not builtin., test.(01 Section 2.1, 02 Section 2.1).
// Exception only last qualified.service.started Component report: trust Yes trusted, protected, state Yes active (02 Section 9.2)
// I don't know if it's an exception without seeing the report, but I don't want to check with third parties.model Only the nature of the permitted source for this type in the directory; the type is not registered I-02 About what.
import { producerOf } from '@product/journal';
import { coreEventCatalog, isPlainObject, pluginId, type EventEnvelope } from '@product/protocol';
import type { InvariantCheck } from '../../invariant.js';
import type { Violation } from '../../verify-report.js';

function isThirdParty(plugin: string): boolean | undefined {
  const checked = pluginId.check(plugin);
  if (!checked.ok) return undefined;
  return !producerOf({ plugin: checked.value, version: '0.0.0' }, {}).trusted;
}

interface Assembly { readonly at: number; readonly excused: ReadonlySet<string> }

function assemblyOf(event: EventEnvelope): Assembly | undefined {
  if (event.type !== 'service.started' || !isPlainObject(event.data)) return undefined;
  const report = event.data['components'];
  if (!isPlainObject(report) || !Array.isArray(report['components'])) return undefined;
  const excused = new Set<string>();
  for (const entry of report['components']) {
    if (!isPlainObject(entry) || typeof entry['plugin'] !== 'string') continue;
    if (entry['trust'] === 'trusted' && entry['protected'] === true && entry['state'] === 'active') excused.add(entry['plugin']);
  }
  return { at: event.seq, excused };
}

export const invariant: InvariantCheck = {
  id: 'I-19',
  check(record) {
    const violations: Violation[] = [];
    let assembly: Assembly | undefined;
    for (const event of record.events) {
      const next = assemblyOf(event);
      if (next !== undefined) assembly = next;
      if (event.provenance === 'model') {
        const spec = coreEventCatalog.get(event.type);
        if (spec !== undefined && !spec.provenance.includes('model')) {
          violations.push({ seq: event.seq, message: `${event.type} 的来源性质是 model，目录允许的是 ${spec.provenance.join('、')}`, basis: [] });
        }
      }
      const third = isThirdParty(event.source.plugin);
      if (third !== true || assembly === undefined || event.provenance === 'external' || assembly.excused.has(event.source.plugin)) continue;
      violations.push({
        seq: event.seq,
        message: `第三方插件 ${event.source.plugin} 写了 ${event.provenance}，不是 external（没有担任受保护位置的受信身份）`,
        basis: [assembly.at],
      });
    }
    return { checked: record.events.length, violations };
  },
};
