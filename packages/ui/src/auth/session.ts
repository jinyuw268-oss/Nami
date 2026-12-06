// 登录与会话（07 第 3.1 节第 1 条；08 第 9.4 节）。桌面窗口的地址片段带 `login=` 时，用 client.login 换桌面会话，
// 随即把它从地址里抹掉（登录码是一次性的，成功失败都抹）；没有登录码就用已有的凭据问一次 whoami；都不行就进登录说明页。
// 手机的配对页（13.4）随阶段 7。
import { ApiError } from '@product/client';
import type { ApiClient } from '@product/client';
import { describeError } from '../text/errors.js';
import { parseFragment, withoutLogin } from '../store/fragment.js';
import type { FragmentPort } from '../store/store.js';

export type AuthPhase =
  | { kind: 'logging_in' }
  | { kind: 'needs_login'; failure?: string }
  | { kind: 'ready' };

export interface AuthState {
  get(): AuthPhase;
  set(phase: AuthPhase): void;
  subscribe(fn: () => void): () => void;
}

export function createAuthState(): AuthState {
  let phase: AuthPhase = { kind: 'logging_in' };
  const listeners = new Set<() => void>();
  return {
    get: () => phase,
    set(next) {
      phase = next;
      for (const fn of [...listeners]) fn();
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => { listeners.delete(fn); };
    },
  };
}

export interface SessionDeps {
  readonly client: ApiClient;
  readonly fragment: FragmentPort;
  readonly auth: AuthState;
}

/** 弄清楚有没有登录，把结果写进 auth。预期失败（ApiError）都翻成状态；其余是缺陷，照常抛出。 */
export async function beginSession(deps: SessionDeps): Promise<void> {
  const { client, fragment, auth } = deps;
  const hash = fragment.read();
  const { login } = parseFragment(hash);
  if (login !== undefined) {
    // 先抹再换：登录码一次性，留在地址里只会被复制、被历史记录留下。
    fragment.write(withoutLogin(hash));
    try {
      await client.login(login);
    } catch (error) {
      // 预期失败：登录码无效、过期、已用过，或连不上本机服务（ApiError）。
      if (!(error instanceof ApiError)) throw error;
      auth.set({ kind: 'needs_login', failure: describeError(error).text });
      return;
    }
    auth.set({ kind: 'ready' });
    return;
  }
  try {
    await client.whoami();
  } catch (error) {
    // 预期失败：没登录（401）；连不上等别的 ApiError 先放行，让状态容器显示“已断开”并按退避重连。
    if (!(error instanceof ApiError)) throw error;
    if (error.status === 401) {
      auth.set({ kind: 'needs_login' });
      return;
    }
  }
  auth.set({ kind: 'ready' });
}
