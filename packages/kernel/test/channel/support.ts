// Channel test common false input output: resolve the line that is written back ServiceToShell And the processing party will take note of the requests received.
import assert from 'node:assert/strict';
import { encodePipeLine, parseServiceToShellLine, type RunMode, type ServiceToShell, type ShellToService } from '@product/protocol';
import { FakeClock } from '@product/testkit';
import { Channel, type ChannelHandlers, type ChannelProblem } from '../../src/channel/channel.js';
import type { ConfirmOutcome } from '../../src/channel/dialogs.js';

// False passwords and login codes: text in FAKE-Start (only this way to submit hooks).
export const BODY = `FAKE-${'D'.repeat(38)}`;
export const BOOT_SECRET = `lgc_${BODY}`;
export const CODE = `lgc_FAKE-${'E'.repeat(38)}`;
export const HELPER_SECRET = `FAKE-${'H'.repeat(20)}`;
export const line = (message: ShellToService): string => encodePipeLine(message);
export const BOOT = line({ type: 'boot', v: 1, bootSecret: BOOT_SECRET });

export interface Rig {
  channel: Channel; clock: FakeClock; problems: ChannelProblem[]; notices: string[]; stops: unknown[]; mints: unknown[];
  written: () => ServiceToShell[];
}

export function rig(mode: RunMode, options: { hasTerminal?: boolean; maxLineChars?: number; mint?: ChannelHandlers['mintLoginCode'] } = {}): Rig {
  const clock = new FakeClock();
  const raw: string[] = [];
  const problems: ChannelProblem[] = [];
  const notices: string[] = [];
  const stops: unknown[] = [];
  const mints: unknown[] = [];
  const handlers: ChannelHandlers = {
    mintLoginCode: options.mint ?? ((request) => {
      mints.push(request);
      return Promise.resolve({ code: CODE, expiresAt: clock.now() + request.ttlMs });
    }),
    stop: (request) => stops.push(request),
    problem: (problem) => problems.push(problem),
  };
  const channel = new Channel({
    mode, clock, hasTerminal: options.hasTerminal ?? true, write: (text) => raw.push(text), notice: (text) => notices.push(text), handlers,
    ...(options.maxLineChars === undefined ? {} : { maxLineChars: options.maxLineChars }),
  });
  const written = (): ServiceToShell[] => raw.flatMap((text) => text.split('\n').filter((l) => l.length > 0)).map((text) => {
    const parsed = parseServiceToShellLine(text);
    assert.ok(parsed.ok, '写出去的每一行都要是合格的 ServiceToShell');
    return parsed.value;
  });
  return { channel, clock, problems, notices, stops, mints, written };
}

export const settle = async (): Promise<void> => {
  await new Promise<void>((resolve) => {
    setImmediate(resolve);
  });
};


/** Confirm the shape of the result: the type, plus the markings (the identification of the unit is different each time, the test only asks if there is any).*/
export const shape = (outcome: ConfirmOutcome | undefined): { kind?: ConfirmOutcome['kind']; hasId: boolean } => ({
  ...(outcome === undefined ? {} : { kind: outcome.kind }), hasId: outcome?.confirmId !== undefined && outcome.confirmId.length > 0,
});
