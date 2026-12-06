// 断开、重新同步、连接被拒绝时，会发出命令的按钮停用（07 第 12.1 节）。
// 看哪一页、改草稿、收起确认不算发命令，不在这里停。
import type { ConnectionState } from '@product/client';
import { useStoreSelector } from '../store/react.js';

export function commandsFrozen(kind: ConnectionState['kind']): boolean {
  return kind === 'disconnected' || kind === 'resyncing' || kind === 'rejected';
}

export function useCommandsFrozen(): boolean {
  return useStoreSelector((snapshot) => commandsFrozen(snapshot.connection.kind));
}
