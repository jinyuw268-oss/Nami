import { app } from 'electron';
import os from 'node:os';
// In Comment /Users/alice and process.platform Not really.
const platform = 'not the os';
export const label = `platform=${platform}`;
export const home = os.homedir();
export const eol = os.EOL;
export const cwd = process.cwd();
export const env = process.env['X'];
export const ua = navigator.userAgent;
export const header = { userAgent: navigator.userAgent };
export const lower = '/users/alice';
export const route = 'https://example.com/Users';
export const other = { dock: 1 }.dock;
export const name = app.getName();
export const t1 = 'ABC:\\d+';
export const t2 = 'a:b';
export const t3 = 'launch';
export const config = { platform: 'x' }.platform;
