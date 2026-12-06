// The video clock directory: Time and frame-by-frame release, PixiJS Animated images of the frame-by-scope cycle and style (see table of contents)tick.css).
export function schedule(fn: () => void): number {
  requestAnimationFrame(fn);
  window.setTimeout(fn, 0);
  return setInterval(fn, 1000);
}

export const loop = { autoStart: true }; // expect: E-02
