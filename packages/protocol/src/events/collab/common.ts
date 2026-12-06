// collab/The next few files will be shared.collab/Quoted in the following document, not transferred out of the package; shared with other fields (TextField, AgentRole Wait shared.ts.
import { id, type AgentId } from '../../ids.js';
import { integer, literal, object, string, union, type Schema } from '../../schema.js';

export const nonEmpty = string({ minLength: 1 });
export const count = integer({ min: 0 });
/** Programme revision number, first assignment: from 1...*/
export const positive = integer({ min: 1 });

/** To whom do we report the results: AssignmentCreatedData.requester and AssignmentReport.to Same (same)04b Section 2.3.*/
export type Principal = { kind: 'user' } | { kind: 'agent'; agentId: AgentId };
export const principal: Schema<Principal> = union(object({ kind: literal('user') }), object({ kind: literal('agent'), agentId: id('agt') }));
