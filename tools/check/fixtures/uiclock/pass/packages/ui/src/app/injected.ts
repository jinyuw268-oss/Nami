// 画面时钟目录以外：用注入对象上的同名方法、同名的属性和声明、类型位置、注释与字符串，都不报。
export interface Env {
  setTimeout(fn: () => void, ms: number): number;
  requestFrame(fn: () => void): number;
}

export function useEnv(env: Env, clock: { setTimeout: Env['setTimeout'] }): void {
  env.setTimeout(() => undefined, 5);
  clock.setTimeout(() => undefined, 5);
  env.requestFrame(() => undefined);
}

export const named = { setTimeout: 1, requestAnimationFrame: 2 };
export type Handle = ReturnType<typeof setTimeout>;

export class Timer {
  setTimeout(): void {
    // setTimeout( 只出现在注释里；Ticker、AnimatedSprite、autoStart: true 也是
  }
}

export const text = 'setTimeout(requestAnimationFrame) Ticker AnimatedSprite autoStart: true';
export const quiet = { autoStart: false };
