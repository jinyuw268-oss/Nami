import { app, BrowserWindow } from 'electron';
app.dock.hide(); // expect: CR-23
export const w = new BrowserWindow({});
w.setThumbarButtons([]); // expect: CR-23
