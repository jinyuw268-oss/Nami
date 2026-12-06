// collab/ 下几个文件共用的写法。只由 collab/ 下的文件引用，不从包里转出；和别的领域共用的（TextField、AgentRole 等）在 shared.ts。
import { id, type AgentId } from '../../ids.js';
import { integer, literal, object, string, union, type Schema } from '../../schema.js';

export const nonEmpty = string({ minLength: 1 });
export const count = integer({ min: 0 });
/** 方案的修订号、委派的第几次：从 1 起。 */
export const positive = integer({ min: 1 });

/** 结果回传给谁：AssignmentCreatedData.requester 与 AssignmentReport.to 同一写法（04b 第 2.3 节）。 */
export type Principal = { kind: 'user' } | { kind: 'agent'; agentId: AgentId };
export const principal: Schema<Principal> = union(object({ kind: literal('user') }), object({ kind: literal('agent'), agentId: id('agt') }));
