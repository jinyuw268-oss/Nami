// check:catalog"Register" sample: one type per line, the first line in the type name.
import { obj, text } from './schema.js';

const base = { v: 1, owner: '01', producers: ['journal'], provenance: ['observed'], scope: [], corr: 'none', modelText: [], blobs: 'none', durable: true };

export const CORE_EVENT_SPECS = [
  { ...base, type: 'demo.started', payload: obj({ at: text }) }, // expect: CR-11 (Registered again below)
  { ...base, type: 'demo.extra', payload: obj({}) }, // expect: CR-11 (not in document)
  { ...base, type: 'demo.stopped', v: 2, payload: obj({ at: text }) }, // expect: CR-11, CR-11 (No, I'm not.upcast No tests.
  { ...base, type: 'note.taken', producers: ['runtime'], payload: obj({ text }), modelText: ['text', 'missing'] }, // expect: CR-11, CR-11 No, it's not.ModelText;can't get through)
  { ...base, type: 'Note.Bad', payload: obj({}) }, // expect: CR-11, CR-11 (name not in line 01 Section 5.1; not in document)
  { ...base, type: 'other.thing', payload: obj({}) }, // expect: CR-11, CR-11 (area not in 3.1 section; not in document)
  { ...base, type: 'ext.com.example.crm.synced', payload: obj({}) }, // expect: CR-11"There should be no third party type in the core catalogue."
  { ...base, type: 'demo.paused', owner: '07', producers: ['nobody'], provenance: [], payload: obj({}) }, // expect: CR-11, CR-11, CR-11
  { ...base, type: 'demo.resumed', scope: ['room'], corr: 'sometimes', blobs: 'many', durable: 'yes', payload: { name: 'x' } }, // expect: CR-11, CR-11, CR-11, CR-11, CR-11
  { ...base, type: 'demo.started', payload: obj({}) },
];
