// gateway♪ You're gonna have to take care of your own path (08 Section 3.2, 6.2): Change the session, log out, then cast the login, whoami.
import type { AuthFailure, ConnContext, Principal } from '@product/contracts';
import { API_VERSION, type CommandId, type EpochMs, type JsonValue, type RouteSpec } from '@product/protocol';
import type { DesktopAuth } from '../auth/desktop.js';
import { failure, jsonResponse, type ApiResponse } from './respond.js';

const WINDOW_CODE_TTL_MS = 60_000;   // 3.1: Login code for windows 60 seconds

export interface LocalCall {
  readonly route: RouteSpec;
  readonly params: Record<string, JsonValue>;
  readonly principal: Principal | undefined;
  readonly conn: ConnContext;
  readonly commandId: CommandId | undefined;
  readonly now: EpochMs;
}

function exchangeFailed(fail: AuthFailure['fail']): ApiResponse {
  if (fail === 'locked_out') return failure('locked_out', '登录码错得太多，请稍后再试', { retryAfterMs: 60_000 });
  if (fail === 'wrong_listener') return failure('credential_not_allowed_here', '登录码只能在本机使用');
  return failure('invalid_login_code', '登录码不对、过期或已用过');
}

function applied(commandId: CommandId | undefined, data?: JsonValue): ApiResponse {
  if (commandId === undefined) throw new Error('桌面命令到这里时幂等键已经查过');
  return jsonResponse(200, data === undefined ? { commandId, status: 'applied' } : { commandId, status: 'applied', data });
}

export function handleLocal(auth: DesktopAuth, call: LocalCall): ApiResponse {
  const { route, params, principal, conn } = call;
  switch (route.name) {
    case 'session.exchange': {
      const code = params['loginCode'];
      if (typeof code !== 'string') throw new Error('loginCode 已按 SessionExchangeRequest 校验过');
      const result = auth.exchangeLoginCode(code, conn);
      if ('fail' in result) return exchangeFailed(result.fail);
      return jsonResponse(200, { sessionId: result.sessionId, token: result.token, holder: result.holder, apiVersion: API_VERSION });
    }
    case 'session.end':
      if (principal?.kind === 'desktop') auth.endSession(principal.sessionId, 'logout');
      return applied(call.commandId);
    case 'session.mintLoginCode': {
      const minted = auth.mintLoginCode('window', WINDOW_CODE_TTL_MS);
      return applied(call.commandId, { code: minted.code, expiresAt: minted.expiresAt });
    }
    case 'whoami':
      if (principal === undefined) throw new Error('whoami 不是公开路由，到这里时已认过人');
      return jsonResponse(200, principal.kind === 'desktop'
        ? { scope: 'desktop', sessionId: principal.sessionId, holder: principal.holder, listener: conn.listener, serverTime: call.now, apiVersion: API_VERSION }
        : { scope: 'device', deviceId: principal.deviceId, listener: conn.listener, serverTime: call.now, apiVersion: API_VERSION });
    default:
      throw new Error(`${route.name} 不在 gateway 自己处理的路由里（handling.ts）`);
  }
}
