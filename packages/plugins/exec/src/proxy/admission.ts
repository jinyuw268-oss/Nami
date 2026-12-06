// Could a connection be connected and which address (06 Section 4.3): decipher the host name and give the standard address to 05 decideSite Press release / refuse / deal with first.
// How does the website match (in the past)SiteRule, matchSite And the answer to this is 05: there's no rule here, but only the word "the address of the company."SR-18)--
// One connection is only to be deciphered once, the candidate addresses are standardized and handed over to 05, then only the release address is judged, and the company is not deciphered.
import net from 'node:net';
import type { Logger } from '@product/contracts';
import type { PolicyDecision } from '@product/protocol';
import { canonicalAddress, relaxForPublic } from './address.js';
import { DenialLog, describeError } from './events.js';
import { HoldTable, type Hold } from './hold.js';
import { systemResolver } from './resolver.js';
import type { EgressProxyDeps, ProxyOwner } from './types.js';

const MAX_CANDIDATES = 8;

/** Reason for rejection: Decision on the status code and one sentence (in the case of the egress-proxy.ts). */
export type Refusal = 'denied' | 'declined' | 'abandoned' | 'no_run' | 'unknown' | 'dns' | 'bad_request' | 'unsupported' | 'unreachable' | 'internal';

export type Admission = { verdict: 'go'; addresses: readonly string[] } | { verdict: 'refuse'; reason: Refusal };

export interface Attempt {
  readonly owner: ProxyOwner;
  /** Agreements to 05: CONNECT Remember https (Most of them are)TLS 05 Not by protocol http and https), an express request for absolute address http. */
  readonly scheme: 'http' | 'https';
  readonly host: string;
  readonly port: number;
  /** Trigger when client is disconnected.*/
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
    // Other connections may have been hung for the same station at the time of the analysis: go inside, not issue two approvals for the same station.
    const raced = this.#holds.find(attempt.owner, attempt.host, attempt.port);
    if (raced !== undefined) return this.#await(attempt, raced);
    const [first = ''] = candidates;
    switch (this.#judge(attempt, first)) {
      case 'allow': return this.#allow(attempt, candidates);
      case 'ask': return this.#hold(attempt, first);
      default: return this.#deny(attempt, first);
    }
  }

  /** The host name is interpreted to the standard address (this is the way it was given to the 05 and the missing); IP No textual resolution; no addresses available or available to empty table.*/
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

  /** Question 05 decideSite"Order to access the Internet website without asking" and "first to ask" on the Internet address when it's open.*/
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

  /** Release: the first address was a release; the latter is a one-time decision, and the latter is left behind for the first failure (only the one that is returned at the release and only that has been suspended after the approval).*/
  #allow(attempt: Attempt, candidates: readonly string[]): Admission {
    const [first = '', ...others] = candidates;
    const addresses = [first, ...others.filter((address) => this.#judge(attempt, address) === 'allow')];
    for (const run of attempt.owner.runs) run.recordHost(attempt.host);
    return { verdict: 'go', addresses };
  }

  /** Reject: Write sandbox.denied (held=false The record is written in and returned to 403, so that it always ends before this call is made.*/
  async #deny(attempt: Attempt, address: string): Promise<Admission> {
    const run = attempt.owner.runs[0];
    if (run === undefined) {
      this.#log.info('被拒绝的联网连接没有正在运行的命令可归，没有写 sandbox.denied', { host: attempt.host, port: attempt.port });
      return refuse('no_run');
    }
    await this.#denials.denied({ owner: attempt.owner, run, host: attempt.host, port: attempt.port, address, held: false });
    return refuse('denied');
  }

  /** Hang up: register (sync), and so forth. There's no place to ask if there's no running order, and you can't deal with it as you refuse.*/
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
