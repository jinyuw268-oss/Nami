// The entire page of static statements (07 Section 12.1): Connecting, requiring login, login invalid, interface inconsistent with the version of the machine service... No loop, only static text (07 Section 2.4).
import type { UnauthenticatedReason } from '@product/protocol';
import { unauthenticatedText } from '../text/errors.js';
import { TEXTS } from '../text/texts.js';
import { TEST_IDS } from '../text/testIds.js';
import type { StoreFault } from '../store/store.js';

export function ConnectingPage() {
  return (
    <main className="c-page" data-test={TEST_IDS.connectingPage}>
      <p className="c-page__title">{TEXTS.connecting}</p>
    </main>
  );
}

/** Do not know if you are a desktop window or whether you run alone (holder It's not until we log in, so both ways are written.*/
function LoginHints() {
  return (
    <ul className="c-page__hints">
      <li>{TEXTS.loginDesktop}</li>
      <li>{TEXTS.loginStandalone}</li>
    </ul>
  );
}

export function LoginPage({ working, failure }: { readonly working?: boolean; readonly failure?: string }) {
  return (
    <main className="c-page" data-test={TEST_IDS.loginPage}>
      <h1 className="c-page__title">{TEXTS.loginTitle}</h1>
      {working === true ? <p>{TEXTS.loginInProgress}</p> : <LoginHints />}
      {failure === undefined ? null : <p className="c-page__error" role="alert">{`${TEXTS.loginFailed}：${failure}`}</p>}
    </main>
  );
}

export function UnauthorizedPage({ reason }: { readonly reason: UnauthenticatedReason }) {
  return (
    <main className="c-page" data-test={TEST_IDS.unauthorizedPage}>
      <h1 className="c-page__title">{unauthenticatedText(reason)}</h1>
      <LoginHints />
    </main>
  );
}

function faultText(fault: StoreFault): string {
  switch (fault.kind) {
    case 'projection_mismatch': return TEXTS.faultVersionMismatch;
    case 'bad_snapshot': return TEXTS.faultBadSnapshot;
    case 'projection_error': return TEXTS.faultProjectionError;
  }
}

export function FaultPage({ fault }: { readonly fault: StoreFault }) {
  return (
    <main className="c-page" data-test={TEST_IDS.faultPage} role="alert">
      <p className="c-page__title">{faultText(fault)}</p>
    </main>
  );
}
