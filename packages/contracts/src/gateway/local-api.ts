// The contract for the location of the interface LocalApi (08 Section 1.2): Only four methods, with names and parameters corresponding to the conduit message of Section 9.2.
// The contract for the entire location also includes route chart (Section 8): the monitor is provided by the incumbent's own listening port, which is checked by the route chart test and route consistency test.
import type { EpochMs } from '@product/protocol';

/** Online name call.gateway.< Methodology > (Section 6.6 (1).*/
export interface LocalApi {
  /** Back after the loop is set up; corresponding to 9.2 ready It's the same name section.*/
  start(req: { dataDir: string; mode: 'desktop' | 'standalone' }): Promise<{ apiVersion: number; port: number }>;
  /** Counterpart 9.2 boot;registered as one-time login.*/
  registerBootSecret(secret: string): Promise<void>;
  /** Counterpart 9.2 mint_login_code and login_code; holder Default window, ttlSec Default 60 seconds (converted in 9.2).*/
  mintLoginCode(req: { holder?: 'window' | 'shell'; ttlSec?: number }): Promise<{ code: string; expiresAt: EpochMs }>;
  /** Counterpart 9.2 stop. */
  stop(req: { reason: 'user' | 'shell' | 'signal'; graceMs?: number }): Promise<void>;
}
