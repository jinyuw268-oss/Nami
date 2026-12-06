// 各组测试共用：一个假本机接口、一个假时钟、内存里的 CredentialStore、接在它们上面的 ApiClient。
import { after } from 'node:test';
import { ApiError, createApiClient, type ApiClientOptions, type CredentialStore } from '../../src/index.js';
import { FakeClock } from './fake-clock.js';
import { FakeLocalApi } from './fake-local-api.js';

after(() => FakeLocalApi.closeAll());

export interface Harness { api: FakeLocalApi; clock: FakeClock; credentials: CredentialStore; client: ReturnType<typeof createApiClient> }

export function memoryCredentials(): CredentialStore {
  let token: string | null = null;
  return {
    get: () => token,
    set: (value) => {
      token = value;
    },
    clear: () => {
      token = null;
    },
  };
}

/** 命令编号按 1、2、3 递增（cmd_ 加 26 位），测试里看得出哪次是重试。 */
export function sequentialCommandIds(): () => `cmd_${string}` {
  let next = 0;
  return () => {
    next += 1;
    return `cmd_${String(next).padStart(26, '0')}`;
  };
}

export async function withClient(run: (harness: Harness) => Promise<void>, options: Partial<ApiClientOptions> = {}): Promise<void> {
  const api = await FakeLocalApi.start();
  const clock = new FakeClock();
  const credentials = memoryCredentials();
  try {
    const client = createApiClient({ baseUrl: api.url, credentials, clock, newCommandId: sequentialCommandIds(), ...options });
    await run({ api, clock, credentials, client });
  } finally {
    await api.close();
  }
}

export async function signIn({ api, client }: Harness): Promise<void> {
  const code = api.mint('lgc');
  api.loginCodes.add(code);
  await client.login(code);
}

export function isApiError(error: unknown, code: string, status?: number): boolean {
  return error instanceof ApiError && error.code === code && (status === undefined || error.status === status);
}

export function reasonOf(error: unknown): unknown {
  return error instanceof ApiError ? error.details?.['reason'] : undefined;
}
