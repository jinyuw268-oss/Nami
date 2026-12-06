// Outside the image clock directory: no information is reported using the same name method, attributes and statements of the same name on the object, type location, comment and string.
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
    // setTimeout (In notes only; Ticker, AnimatedSprite, autoStart: true Yeah.
  }
}

export const text = 'setTimeout(requestAnimationFrame) Ticker AnimatedSprite autoStart: true';
export const quiet = { autoStart: false };
