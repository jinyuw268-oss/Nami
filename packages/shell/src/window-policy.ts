// Window hardening and navigation rules (11 § 9.6, SR-32, SR-43, SR-45... are pure data and pure functions, and windows are actually created in assembly,
// Write it down to the value here; so "Is it open?"nodeIntegration"and so on and so forth.Electron Checking in the tests.
//
// No preloading scripts ()preload: The page does not have any interfaces to the shell, and what the shell has to show you is only the system dialogue box and window title.
// `partition`No, I don't.`persist:`Prefix is a memory session, which the browser does not store on disk (in the case of a memory session).SR-45).

export const SESSION_PARTITION = 'product-window';

export const HARDENED_WEB_PREFERENCES = Object.freeze({
  nodeIntegration: false,
  nodeIntegrationInWorker: false,
  nodeIntegrationInSubFrames: false,
  contextIsolation: true,
  sandbox: true,
  webSecurity: true,
  allowRunningInsecureContent: false,
  webviewTag: false,
  experimentalFeatures: false,
});

export function serviceOrigin(port: number): string {
  return `http://127.0.0.1:${port}`;
}

/** 08 Section 9.1 step 4: The password is placed in the address section and the page is used for desktop sessions.*/
export function loginAddress(port: number, code: string): string {
  return `${serviceOrigin(port)}/#login=${code}`;
}

/** The window is only allowed to stay at the source of the machine service; no other address is opened in the window.*/
export function isServiceNavigation(url: string, port: number): boolean {
  try {
    return new URL(url).origin === serviceOrigin(port);
  } catch {
    // Expected failure: Not a legitimate web site, using "no navigation".
    return false;
  }
}

export type ExternalLink = { ok: true; display: string; href: string } | { ok: false };

/** Web links only (in thousands of United States dollars)http, https The system browser is the only one that can be sent to the system when you confirm it.`display`It's a standardized version.punycode Wait, that's what I'm showing you.*/
export function externalLink(url: string): ExternalLink {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return { ok: false };
    return { ok: true, display: parsed.href, href: parsed.href };
  } catch {
    // Expected failure: Not a legitimate site, on "not a web link".
    return { ok: false };
  }
}
