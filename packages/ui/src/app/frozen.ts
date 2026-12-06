// Disconnect, resynchronize, and when the connection is rejected, the button that gives the command is disabled (07 Section 12.1).
// Look at that page, change the draft, close the confirmation and not stop here.
import type { ConnectionState } from '@product/client';
import { useStoreSelector } from '../store/react.js';

export function commandsFrozen(kind: ConnectionState['kind']): boolean {
  return kind === 'disconnected' || kind === 'resyncing' || kind === 'rejected';
}

export function useCommandsFrozen(): boolean {
  return useStoreSelector((snapshot) => commandsFrozen(snapshot.connection.kind));
}
