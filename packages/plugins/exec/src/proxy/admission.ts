// 一条连接能不能连、连哪个地址（06 第 4.3 节）：解析主机名、把规范地址交给 05 的 decideSite、按放行 / 拒绝 / 先问处理。
// 网站怎么匹配（SiteRule、matchSite、解析到本机和内网的怎么判）归 05：这里不另写一份规则，只保证“判的地址就是连的地址”（10 SR-18）——
// 一个连接只解析一次，候选地址先全部规范化再逐个交给 05，之后只连判过放行的地址，连的时候不再解析。
import net from 'node:net';
import type { Logger } from '@product/contracts';
import type { PolicyDecision } from '@product/protocol';
import { canonicalAddress, relaxForPublic } from './address.js';
import { DenialLog, describeError } from './events.js';
import { HoldTable, type Hold } from './hold.js';
import { systemResolver } from './resolver.js';
import type { EgressProxyDeps, ProxyOwner } from './types.js';

const MAX_CANDIDATES = 8;

/** 拒绝的原因：决定回什么状态码和一句话（egress-proxy.ts）。 */
export type Refusal = 'denied' | 'declined' | 'abandoned' | 'no_run' | 'unknown' | 'dns' | 'bad_request' | 'unsupported' | 'unreachable' | 'internal';

export type Admission = { verdict: 'go'; addresses: readonly string[] } | { verdict: 'refuse'; reason: Refusal };

export interface Attempt {
  readonly owner: ProxyOwner;
  /** 交给 05 的协议：CONNECT 记 https（多数是 TLS，05 不按协议区分 http 和 https），绝对地址的明文请求记 http。 */
  readonly scheme: 'http' | 'https';
  readonly host: string;
  readonly port: number;
  /** 客户端断开时触发。 */
  readonly gone: AbortSignal;
}

const refuse = (reason: Refusal): Admission => ({ verdict: 'refuse', reason });

export class Admitter {
  readonly #deps: EgressProxyDeps;
  readonly #log: Logger;
  readonly #denials: DenialLog;
  readonly #holds: HoldTable;

  constructor(parts: { deps: EgressProxyDeps; denials: DenialLog; holds: HoldTable }) {
    this.#deps = parts.deps;
    this.#log = parts.deps.log;
    this.#denials = parts.denials;
    this.#holds = parts.holds;
  }

  async admit(attempt: Attempt): Promise<Admission> {
    const joined = this.#holds.find(attempt.owner, attempt.host, attempt.port);
    if (joined !== undefined) return this.#await(attempt, joined);
    const candidates = await this.#candidates(attempt.host);
    if (candidates.length === 0) return refuse('dns');
    if (attempt.gone.aborted) return refuse('abandoned');
    // 解析的时候别的连接可能已经为同一个站点挂起了：并进去，不为同一个站点发两份审批。
    const raced = this.#holds.find(attempt.owner, attempt.host, attempt.port);
    if (raced !== undefined) return this.#await(attempt, raced);
    const [first = ''] = candidates;
    switch (this.#judge(attempt, first)) {
      case 'allow': return this.#allow(attempt, candidates);
      case 'ask': return this.#hold(attempt, first);
      default: return this.#deny(attempt, first);
    }
  }

  /** 主机名解析成规范地址（交给 05 判的和去连的都是这个写法）；IP 字面量不解析；解析不了或没有可用的地址给空表。 */
  async #candidates(host: string): Promise<string[]> {
    if (net.isIP(host) !== 0) return [host];
    try {
      const found = await (this.#deps.resolve ?? systemResolver)(host);
      const usable = [...new Set(found.flatMap((address) => canonicalAddress(address) ?? []))];
      if (usable.length === 0) this.#log.info('过滤代理解析到的地址一个也不能用', { host });
      return usable.slice(0, MAX_CANDIDATES);
    } catch (error) {
      this.#log.info('过滤代理解析不了这个主机名', { host, reason: describeError(error) });
      return [];
    }
  }

  /** 问 05 的 decideSite；“命令访问公网网站不再逐个问”打开时，公网地址上的“先问”当放行。判定出错一律按拒绝，不放行。 */
  #judge(attempt: Attempt, address: string): PolicyDecision {
    try {
      const decision = this.#deps.policy.decideSite({
        agentId: attempt.owner.agentId, rootTaskId: attempt.owner.rootTaskId, channel: 'proxy',
        scheme: attempt.scheme, host: attempt.host, port: attempt.port, resolved: address,
      });
      return this.#deps.netAllowAll?.(attempt.owner) === true ? relaxForPublic(decision, address) : decision;
    } catch (error) {
      this.#log.error('过滤代理问 05 的 decideSite 时出错，按拒绝处理', { host: attempt.host, port: attempt.port, reason: describeError(error) });
      return 'deny';
    }
  }

  /** 放行：第一个地址是判过放行的；后面的候选地址各判一次，放行的才留下，供第一个连不上时依次试（只在放行时才回退，挂起批准后只连判过的那一个）。 */
  #allow(attempt: Attempt, candidates: readonly string[]): Admission {
    const [first = '', ...others] = candidates;
    const addresses = [first, ...others.filter((address) => this.#judge(attempt, address) === 'allow')];
    for (const run of attempt.owner.runs) run.recordHost(attempt.host);
    return { verdict: 'go', addresses };
  }

  /** 拒绝：写 sandbox.denied（held=false），记录写进去以后才回 403，让记录总在这次调用结束之前。 */
  async #deny(attempt: Attempt, address: string): Promise<Admission> {
    const run = attempt.owner.runs[0];
    if (run === undefined) {
      this.#log.info('被拒绝的联网连接没有正在运行的命令可归，没有写 sandbox.denied', { host: attempt.host, port: attempt.port });
      return refuse('no_run');
    }
    await this.#denials.denied({ owner: attempt.owner, run, host: attempt.host, port: attempt.port, address, held: false });
    return refuse('denied');
  }

  /** 挂起：登记（同步）、等结果。没有正在运行的命令就没有地方可问，按拒绝处理。 */
  #hold(attempt: Attempt, address: string): Promise<Admission> {
    const run = attempt.owner.runs[0];
    if (run === undefined) {
      this.#log.info('要问的联网连接没有正在运行的命令可归，按拒绝处理', { host: attempt.host, port: attempt.port });
      return Promise.resolve(refuse('no_run'));
    }
    const hold = this.#holds.open({ owner: attempt.owner, host: attempt.host, port: attempt.port, address }, run);
    return this.#await(attempt, hold);
  }

  async #await(attempt: Attempt, hold: Hold): Promise<Admission> {
    const verdict = await this.#holds.join(hold, attempt.gone);
    if (verdict.kind === 'refused') return refuse(verdict.reason === 'failed' ? 'internal' : verdict.reason);
    for (const run of attempt.owner.runs) run.recordHost(attempt.host);
    return { verdict: 'go', addresses: [hold.request.address] };
  }
}
