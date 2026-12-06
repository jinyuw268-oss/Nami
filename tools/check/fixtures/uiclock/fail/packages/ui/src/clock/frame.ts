// 画面时钟目录里：计时和逐帧回调放行，PixiJS 的逐帧循环和样式里的动画照报（见同目录的 tick.css）。
export function schedule(fn: () => void): number {
  requestAnimationFrame(fn);
  window.setTimeout(fn, 0);
  return setInterval(fn, 1000);
}

export const loop = { autoStart: true }; // expect: E-02
