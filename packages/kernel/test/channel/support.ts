// 通道测试共用的假输入输出：把写出去的行解析回 ServiceToShell，处理方记下收到的请求。
import assert from 'node:assert/strict';
import { encodePipeLine, parseServiceToShellLine, type RunMode, type ServiceToShell, type ShellToService } from '@product/protocol';
import { FakeClock } from '@product/testkit';
import { Channel, type ChannelHandlers, type ChannelProblem } from '../../src/channel/channel.js';
import type { ConfirmOutcome } from '../../src/channel/dialogs.js';

// 假的口令和登录码：正文以 FAKE- 开头（提交钩子只放行这种写法）。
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


/** 确认结果的形状：种类，加上有没有标识（本机服务自己编的标识每次不同，测试只问有没有）。 */
export const shape = (outcome: ConfirmOutcome | undefined): { kind?: ConfirmOutcome['kind']; hasId: boolean } => ({
  ...(outcome === undefined ? {} : { kind: outcome.kind }), hasId: outcome?.confirmId !== undefined && outcome.confirmId.length > 0,
});
