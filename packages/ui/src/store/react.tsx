// Get the status container.React (07 Section 2.3): Use React I brought it with me.useSyncExternalStore Subscriptions, no status management library.
// Component does not read clocks by itself: the time of this frame is snapshot.now ri(3.2). Service-end snapshot parameters are with the client, so the same component is capable of Node Rendering to string.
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

/** Select a small piece: the snapshot is not recalculated; the same thing is calculated as the last one (the same quote by default) and is returned to the last one, so that the component is not revalued.*/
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
