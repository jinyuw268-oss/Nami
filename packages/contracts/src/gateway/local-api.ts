// 本机接口位置的契约 LocalApi（08 第 1.2 节）：只含宿主调担任者的四个方法，名字和参数与 08 第 9.2 节的管道消息一一对应。
// 整个位置的契约还包括路由表（08 第 6 节）与推送流（08 第 8 节）：担任者自己监听端口对外提供，由 11 的路由表测试和路由一致性测试核对。
import type { EpochMs } from '@product/protocol';

/** 线上名 call.gateway.<方法>（08 第 6.6 节 ①）。 */
export interface LocalApi {
  /** 回环监听建立后返回；对应 9.2 的 ready 里的同名字段。 */
  start(req: { dataDir: string; mode: 'desktop' | 'standalone' }): Promise<{ apiVersion: number; port: number }>;
  /** 对应 9.2 的 boot；登记为一次性登录码。 */
  registerBootSecret(secret: string): Promise<void>;
  /** 对应 9.2 的 mint_login_code 和 login_code；holder 缺省 window，ttlSec 缺省 60 秒（单位的换算见 9.2）。 */
  mintLoginCode(req: { holder?: 'window' | 'shell'; ttlSec?: number }): Promise<{ code: string; expiresAt: EpochMs }>;
  /** 对应 9.2 的 stop。 */
  stop(req: { reason: 'user' | 'shell' | 'signal'; graceMs?: number }): Promise<void>;
}
