// 起点：把画面时钟、服务器时钟、状态容器、登录接起来，交给 render 画（07 第 2.2、3.1 节）。
// 真实的环境（浏览器的时钟、定时器、随机数，location.hash，localStorage，react-dom 的 createRoot）全由调用方注入：
// 它们读系统时间和随机数，要 check:injected 的豁免，豁免用户还没同意（P1-25 计划第 3 节），所以这里不碰。
import type { ReactElement, ReactNode } from 'react';
import type { ApiClient, ClientClock } from '@product/client';
import type { Projected, WorldState } from '@product/projection';
import type { CommandId, EpochMs, MessageId, TaskId } from '@product/protocol';
import { Root } from './app/Root.js';
import { createDisplayStateProbe, probeRequested, type DisplayStateProbe, type RunningProbe } from './probe/probe.js';
import { beginSession, createAuthState } from './auth/session.js';
import { createFrameClock, type ClockEnv } from './clock/frameClock.js';
import { createServerClock } from './clock/serverTime.js';
import type { ViewKind } from './store/local.js';
import type { KeyValueStorage } from './store/persist.js';
import { createUiStore, type FragmentPort, type UiStore } from './store/store.js';
import type { WorldModel } from './store/world.js';

export interface AppDeps<S> {
  /** 客户端要用画面时钟给的本地时钟（超时、退避、命令编号），所以由它来造。 */
  readonly createClient: (clock: ClientClock) => ApiClient;
  readonly world: WorldModel<S>;
  readonly env: ClockEnv;
  readonly newCommandId: () => CommandId;
  readonly newTaskId: () => TaskId;
  readonly newMessageId: () => MessageId;
  readonly fragment: FragmentPort;
  readonly storage?: KeyValueStorage;
  readonly formatTime: (at: EpochMs) => string;
  readonly renderView?: (view: ViewKind) => ReactNode;
  /** 显示状态导出（07 第 15 节）：只有地址片段带 probe=1 才造，造出来交给 expose 挂到页面上；不给就什么都不做。 */
  readonly probe?: {
    readonly expose: (probe: DisplayStateProbe) => void;
    readonly worldOf: (world: Readonly<Projected<S>>) => WorldState;
  };
  /** 状态容器造好后立刻交给调用方（预览入口用它按地址参数打开面板；正式入口不传）。 */
  readonly onStore?: (store: UiStore<S>) => void;
  /** 把根元素画到页面上（浏览器里是 createRoot(...).render）。 */
  readonly render: (element: ReactElement) => void;
}

export interface RunningApp { stop(): void }

export function startApp<S>(deps: AppDeps<S>): RunningApp {
  const server = createServerClock();
  const clock = createFrameClock(deps.env, server);
  const client = deps.createClient(clock.clientClock());
  const store = createUiStore<S>({
    client, world: deps.world, clock, server, newCommandId: deps.newCommandId, newTaskId: deps.newTaskId, newMessageId: deps.newMessageId, fragment: deps.fragment,
    ...(deps.storage === undefined ? {} : { storage: deps.storage }),
  });
  deps.onStore?.(store);
  let probe: RunningProbe | undefined;
  if (deps.probe !== undefined && probeRequested(deps.fragment.read())) {
    probe = createDisplayStateProbe({ store, clock, env: deps.env, worldOf: deps.probe.worldOf, formatTime: deps.formatTime });
    // 页面上只挂读的方法；stop 留给应用自己（stop() 时撤掉订阅）。
    const { version, current, next, settled, motions, chatEntries } = probe;
    deps.probe.expose({ version, current, next, settled, motions, chatEntries });
  }
  const auth = createAuthState();
  let storeStarted = false;
  const offAuth = auth.subscribe(() => {
    if (auth.get().kind === 'ready' && !storeStarted) {
      storeStarted = true;
      store.start();
    }
  });
  // 回到前台立即检查连接（08 第 8.4 节第 4 条）；画面时钟自己会在回到前台时画一帧。
  const offVisibility = deps.env.onVisibilityChange(() => {
    if (deps.env.isVisible() && storeStarted) store.wake();
  });
  deps.render(<Root auth={auth} store={store} formatTime={deps.formatTime} {...(deps.renderView === undefined ? {} : { renderView: deps.renderView })} />);
  // void：beginSession 把预期失败翻成状态；抛出来的只会是缺陷，让它成为未处理的拒绝。
  void beginSession({ client, fragment: deps.fragment, auth });
  return {
    stop() {
      offAuth();
      offVisibility();
      probe?.stop();
      store.stop();
      clock.dispose();
    },
  };
}
