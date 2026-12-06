// Error in first tier tool: tape 06b Error code of section 13.1 (ExecToolErrorCode Including full backstage process process_limit) The tool layer maps it ToolOutcome.error or tool.call_failed.error.kind.
import type { ExecToolErrorCode } from '@product/contracts';
import type { BlobRef } from '@product/protocol';

/** Entire set of contract error codes; previously locally supplemented process_limit We're in the contract, and the aliases are left to keep the export.*/
export type ExecErrorCode = ExecToolErrorCode;

export class ExecToolError extends Error {
  readonly code: ExecErrorCode;
  /** Output received before failure when starting failed (large pieces stored); background process writing computer.process_exited It's for the use.*/
  readonly output?: BlobRef;
  /** The packaging process is gone.sandbox_wrapper_lost Time: Number of orphans collected and those not collected (report only); as is tool.call_failed (04 Section 5.7)*/
  readonly reaped?: number;
  readonly leftovers?: readonly { pid: number; command: string }[];

  constructor(code: ExecErrorCode, message: string, output?: BlobRef, effects: { reaped?: number; leftovers?: readonly { pid: number; command: string }[] } = {}) {
    super(message);
    this.name = 'ExecToolError';
    this.code = code;
    if (output !== undefined) this.output = output;
    if (effects.reaped !== undefined) this.reaped = effects.reaped;
    if (effects.leftovers !== undefined) this.leftovers = effects.leftovers;
  }
}
