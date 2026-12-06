// 画面时钟目录：计时和逐帧回调只在这里，怎么写都放行。
export function schedule(fn: () => void): number {
  requestAnimationFrame(fn);
  requestIdleCallback(fn);
  window.setTimeout(fn, 0);
  const { setInterval: every } = globalThis;
  return every(fn, 1000);
}

export const timer = setTimeout;
