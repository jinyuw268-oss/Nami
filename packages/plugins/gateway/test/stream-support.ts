// 推送流测试共用：内存里的写端（能模拟写缓冲满和对方断开）、把写出的 SSE 文本解回帧。
import { parseJson, streamFrame, type StreamFrame } from '@product/protocol';
import type { FrameWriter } from '../src/index.js';

export class MemoryWriter implements FrameWriter {
  readonly chunks: string[] = [];
  full = false;
  ended = false;
  #drains: (() => void)[] = [];
  #closes: (() => void)[] = [];

  write(text: string): boolean {
    this.chunks.push(text);
    return !this.full;
  }

  onDrain(fn: () => void): void {
    this.#drains.push(fn);
  }

  onClose(fn: () => void): void {
    this.#closes.push(fn);
  }

  end(): void {
    this.ended = true;
  }

  drain(): void {
    this.full = false;
    for (const fn of this.#drains.splice(0)) fn();
  }

  hangUp(): void {
    for (const fn of this.#closes.splice(0)) fn();
  }

  frames(): StreamFrame[] {
    return this.chunks.join('').split('\n').filter((line) => line.startsWith('data: ')).map((line) => {
      const parsed = parseJson(line.slice('data: '.length), streamFrame);
      if (!parsed.ok) throw new Error(`帧不合格：${line}`);
      return parsed.value;
    });
  }

  /** 帧种类的简写：事件和 caught_up 带序号。 */
  kinds(): string[] {
    return this.frames().map((frame) => (frame.kind === 'event' ? `event:${frame.event.seq}` : frame.kind === 'caught_up' ? `caught_up:${frame.seq}` : frame.kind));
  }
}
