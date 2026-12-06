// 整页的静态说明（07 第 12.1 节）：正在连接、需要登录、登录失效、界面与本机服务版本不一致。没有转圈，只有静态文字（07 第 2.4 节）。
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

/** 不知道自己是桌面窗口还是单独运行（holder 要登录后才知道），所以两种办法都写出来（计划第 2 节第 7 条）。 */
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
