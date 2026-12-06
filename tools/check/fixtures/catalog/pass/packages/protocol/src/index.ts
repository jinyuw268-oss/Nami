// check:catalog 的“通过”样例：目录与文档互为子集；停用的类型代码里还留着；v2 有 upcast 和测试；联合、数组里的 ModelText 路径走得通；
// string | ModelText（04 第 2.1 节的 TextField）也算 ModelText 字段。
import { either, list, modelText, obj, text } from './schema.js';

const base = { v: 1, owner: '01', producers: ['journal'], provenance: ['observed'], scope: [], corr: 'none', modelText: [], blobs: 'none', durable: true };

export const CORE_EVENT_SPECS = [
  { ...base, type: 'demo.started', payload: obj({ at: text }) },
  { ...base, type: 'demo.stopped', v: 2, payload: obj({ at: text }), upcast: { 1: (old: unknown) => old } },
  {
    ...base, type: 'note.taken', owner: '04', producers: ['runtime'], scope: ['agentId'], corr: 'optional',
    payload: obj({ text: modelText, title: either(text, modelText) }), modelText: ['text', 'title'],
  },
  {
    ...base, type: 'note.edited', owner: '04', producers: ['runtime', 'orchestrator'], provenance: ['observed', 'external'], blobs: 'optional',
    payload: obj({ items: list(obj({ diff: either(obj({ why: modelText }), obj({ why: modelText, size: text })) })) }), modelText: ['items[].diff.why'],
  },
  { ...base, type: 'note.archived', owner: '04', producers: ['runtime'], payload: obj({}) },
];
