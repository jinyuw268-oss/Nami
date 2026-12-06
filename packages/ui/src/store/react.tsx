// 把状态容器接给 React（07 第 2.3 节）：用 React 自带的 useSyncExternalStore 订阅，不引入状态管理库。
// 组件不自己读时钟：本帧的时间在 snapshot.now 里（3.2）。服务端快照参数同客户端，所以同一份组件能在 Node 里渲染成字符串来测。
import { createContext, useContext, useRef, useSyncExternalStore, type ReactNode } from 'react';
import type { StoreSnapshot, UiStore } from './store.js';

const StoreContext = createContext<UiStore<unknown> | null>(null);

export function StoreProvider({ store, children }: { readonly store: UiStore<unknown>; readonly children?: ReactNode }) {
  return <StoreContext.Provider value={store}>{children}</StoreContext.Provider>;
}

export function useStore(): UiStore<unknown> {
  const store = useContext(StoreContext);
  if (store === null) throw new TypeError('组件要放在 StoreProvider 里面');
  return store;
}

/** 选一小块：快照没换就不重算；算出来的东西与上次相等（默认同一个引用）就还给上次那一个，免得组件白重渲。 */
export function useStoreSelector<T>(select: (snapshot: StoreSnapshot<unknown>) => T, equal: (a: T, b: T) => boolean = Object.is): T {
  const store = useStore();
  const cache = useRef<{ snapshot: StoreSnapshot<unknown>; value: T } | null>(null);
  const read = (): T => {
    const snapshot = store.getSnapshot();
    const previous = cache.current;
    if (previous !== null && previous.snapshot === snapshot) return previous.value;
    const computed = select(snapshot);
    const value = previous !== null && equal(previous.value, computed) ? previous.value : computed;
    cache.current = { snapshot, value };
    return value;
  };
  return useSyncExternalStore(store.subscribe, read, read);
}
