// check:catalog"Adoption" example: catalogues and documents are sub-sets; code of decommissioned type is still in the code; v2 Yes.upcast and test; in combination, in arrays ModelText (a) The path is clear;
// string | ModelText Section 2.1 TextField I'm not sure.ModelText Fields.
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
