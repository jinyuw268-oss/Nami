// macOS Only when you're in a shell: when you point the icon in a programyard.Electron Let's go.`app`It's...`activate`Event (only)macOS Yes.
// Official documents https://www.electronjs.org/docs/latest/api/app#event-activate-macos).
// The system-related code is in the middle of the list.platform/In this catalogue, the rest of the shell does not appear to have the name of the event;
// tools/check/electron-platform-apis.json It's registered.activate, check:platform When checking string event names, this is the only file to be named.
// No, I don't.electron: The entrance to the app Pass it in. Test double.

export interface ActivationSource {
  on(event: 'activate', listener: () => void): unknown;
}

/** PointBook Icon: There are windows that refer to the front and no new one (by onActivate Decision*/
export function registerMacosActivation(source: ActivationSource, onActivate: () => void): void {
  source.on('activate', onActivate);
}
