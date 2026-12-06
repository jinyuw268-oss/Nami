// I-19 来源性质受限（01 第 2.2 第 4 条、第 10 节；02 第 4.1 节 D-14）。
// 第三方与写入时 seal 的 producerOf 同一认法：插件标识不是 builtin.、test. 开头（01 第 2.1 节、02 第 2.1 节）。
// 例外只认最近一次合格的 service.started 组件报告：trust 为 trusted、protected、state 为 active（02 第 9.2 节）。
// 没看到这份报告，就不知道是不是例外，按“看不到的不报”不查第三方这一条。model 只对目录里该类型允许的来源性质；类型没登记是 I-02 的事。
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
