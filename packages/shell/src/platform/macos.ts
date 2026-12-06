// macOS 才有的外壳行为：点程序坞里的图标时 Electron 发 `app` 的 `activate` 事件（只在 macOS 有
// 官方文档 https://www.electronjs.org/docs/latest/api/app#event-activate-macos）。
// 系统相关的代码集中写在 platform/ 这一个目录里，外壳其余部分不出现这个事件名；
// tools/check/electron-platform-apis.json 登记了 activate，check:platform 对字符串事件名的检查放行时，这里是唯一该被点名的文件。
// 不碰 electron：入口把 app 传进来，测试用替身。

export interface ActivationSource {
  on(event: 'activate', listener: () => void): unknown;
}

/** 点程序坞图标：有窗口提到前面，没有就新开一个（由 onActivate 决定）。 */
export function registerMacosActivation(source: ActivationSource, onActivate: () => void): void {
  source.on('activate', onActivate);
}
