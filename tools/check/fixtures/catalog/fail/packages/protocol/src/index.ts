// check:catalog 的“应报”样例：每行一种类型，问题报在类型名第一次出现的那一行。
import { obj, text } from './schema.js';

const base = { v: 1, owner: '01', producers: ['journal'], provenance: ['observed'], scope: [], corr: 'none', modelText: [], blobs: 'none', durable: true };

export const CORE_EVENT_SPECS = [
  { ...base, type: 'demo.started', payload: obj({ at: text }) }, // expect: CR-11（下面又登记了一次）
  { ...base, type: 'demo.extra', payload: obj({}) }, // expect: CR-11（文档里没有）
  { ...base, type: 'demo.stopped', v: 2, payload: obj({ at: text }) }, // expect: CR-11, CR-11（没有 upcast，也没有测试）
  { ...base, type: 'note.taken', producers: ['runtime'], payload: obj({ text }), modelText: ['text', 'missing'] }, // expect: CR-11, CR-11（不是 ModelText；走不通）
  { ...base, type: 'Note.Bad', payload: obj({}) }, // expect: CR-11, CR-11（名字不合 01 第 5.1 节；文档里没有）
  { ...base, type: 'other.thing', payload: obj({}) }, // expect: CR-11, CR-11（领域不在 3.1 节；文档里没有）
  { ...base, type: 'ext.com.example.crm.synced', payload: obj({}) }, // expect: CR-11（核心目录里不该有第三方类型）
  { ...base, type: 'demo.paused', owner: '07', producers: ['nobody'], provenance: [], payload: obj({}) }, // expect: CR-11, CR-11, CR-11
  { ...base, type: 'demo.resumed', scope: ['room'], corr: 'sometimes', blobs: 'many', durable: 'yes', payload: { name: 'x' } }, // expect: CR-11, CR-11, CR-11, CR-11, CR-11
  { ...base, type: 'demo.started', payload: obj({}) },
];
