// Push stream test sharing: the writing end in memory (which simulates a buffer and separates the other side) and leaves the writing SSE Text to frame.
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

  /** Synopsis of frame types: events and caught_up With a serial number.*/
  kinds(): string[] {
    return this.frames().map((frame) => (frame.kind === 'event' ? `event:${frame.event.seq}` : frame.kind === 'caught_up' ? `caught_up:${frame.seq}` : frame.kind));
  }
}
