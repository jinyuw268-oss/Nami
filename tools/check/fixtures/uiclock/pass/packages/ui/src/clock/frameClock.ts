// Video clock catalogue: The clock and frame-by-frame is here, and it's all written.
export function schedule(fn: () => void): number {
  requestAnimationFrame(fn);
  requestIdleCallback(fn);
  window.setTimeout(fn, 0);
  const { setInterval: every } = globalThis;
  return every(fn, 1000);
}

export const timer = setTimeout;
