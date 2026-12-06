// 场景记录的规范化（11 第 5.6 节）：碰真实文件的场景两次运行之间允许不同的东西在这里抹平，其余逐行比；黄金文件存的就是它的输出。
// 去掉 ts、id、hash、seq；不同 Agent 之间的先后不比：按 scope.agentId 分组（组按原标识排，SeededIds 两次给的一样），组内保持原顺序；
// 标识按分组后第一次出现的先后重编成 agt_1、tsk_2…；cause 换成被指的那条在输出里的位置 #n；
// 数据里指向某条事件的序号（fromSeq、toSeq、seq、lastWriteSeq 等）换成同一套输出位置。交错会改原始序号，不换的话两次对不上。
// 对不上任何一条的数字保持原样。单独一个 Agent、序号连续时，位置和原始序号相同，已有黄金文件不变。
// 路径换成 ${WS}、${TMP}、${DATA}；目录里 volatile 的字段只比有没有；大块内容按规范化路径后的内容算摘要（长度随路径变，不比）。
import { createHash } from 'node:crypto';
import { coreEventCatalog, ID_PREFIXES, json, parseJson, type BlobRef, type EventEnvelope } from '@product/protocol';

export interface NormalizeInput {
  events: readonly EventEnvelope[];
  dirs: Readonly<Record<'WS' | 'TMP' | 'DATA', string>>;
  /** 读大块内容的文字；二进制或读不到给 undefined，按原摘要比。 */
  blobText(ref: BlobRef): Promise<string | undefined>;
}

const ID = new RegExp(`\\b(${ID_PREFIXES.join('|')})_[0-9A-HJKMNP-TV-Z]{26}\\b`, 'g');
const VOLATILE = '<volatile>';
/** 数据里指向某一条事件的序号。cause 在信封上，已经另写成 #n。 */
const SEQ_REF = new Set(['fromSeq', 'toSeq', 'seq', 'lastWriteSeq', 'trigger', 'prevLastSeq', 'atSeq', 'lastSeq']);
/**
 * 大块内容（上下文清单、发送清单）里按文字长度估出来的数，路径一变就变，只比有没有。事件数据里不比的字段只认目录的 volatile；
 * 大块内容里的字段不是事件字段，目录的字段路径写不到它们。
 * TODO(P1-18-8): 大块内容里不比的字段也只在一处登记，登记在哪等架构师定。
*/
const BLOB_LENGTH_DERIVED: ReadonlySet<string> = new Set(['estTokens']);

const isBlobRef = (v: unknown): v is BlobRef => typeof v === 'object' && v !== null && !Array.isArray(v)
  && typeof Reflect.get(v, 'hash') === 'string' && typeof Reflect.get(v, 'size') === 'number' && typeof Reflect.get(v, 'mime') === 'string';

class Normalizer {
  readonly #aliases = new Map<string, string>();
  readonly #paths: [string, string][];
  readonly #blobText: NormalizeInput['blobText'];
  readonly #digests = new Map<string, string>();
  readonly #seqAt: (raw: number) => number | undefined;
  #count = 0;

  constructor(dirs: NormalizeInput['dirs'], blobText: NormalizeInput['blobText'], seqAt: (raw: number) => number | undefined) {
    const entries = Object.entries(dirs).map(([name, dir]) => [dir, `\${${name}}`] as [string, string]);
    // 场景根是工作文件夹的上一级（…/ws）。写到工作文件夹旁边的路径也含这次运行的目录名，要换成 ${BASE}。
    // 工作文件夹就是 /ws 时上一级是根目录，不换，免得把所有绝对路径都抹掉。
    const slash = dirs.WS.lastIndexOf('/');
    if (slash > 0 && dirs.WS.endsWith('/ws')) entries.push([dirs.WS.slice(0, slash), '${BASE}']);
    this.#paths = entries.sort(([a], [b]) => b.length - a.length);
    this.#blobText = blobText;
    this.#seqAt = seqAt;
  }

  text(s: string): string {
    return this.#pathsOnly(s).replace(ID, (whole, prefix: string) => {
      const known = this.#aliases.get(whole);
      if (known !== undefined) return known;
      this.#count += 1;
      const alias = `${prefix}_${String(this.#count)}`;
      this.#aliases.set(whole, alias);
      return alias;
    });
  }

  /**
 * 大块内容按规范化后的内容取摘要：JSON 的先解析，里面嵌着的大块内容引用递归地换成它们规范化后的摘要，
 * 随文字长度变的估算（BLOB_LENGTH_DERIVED）只比有没有；不是 JSON 的只换路径和标识。
*/
  async blob(ref: BlobRef): Promise<unknown> {
    let digest = this.#digests.get(ref.hash);
    if (digest === undefined) {
      const text = await this.#blobText(ref);
      const parsed = text === undefined || !/json/.test(ref.mime) ? undefined : parseJson(text, json());
      const content = text === undefined ? undefined : parsed?.ok === true ? JSON.stringify(await this.value(parsed.value, true)) : this.text(text);
      digest = content === undefined ? ref.hash : createHash('sha256').update(content).digest('hex');
      this.#digests.set(ref.hash, digest);
    }
    return { blob: digest.slice(0, 16), mime: ref.mime, ...(ref.name === undefined ? {} : { name: this.text(ref.name) }), ...(ref.containsSecret ? { containsSecret: true } : {}) };
  }

  /** inBlob：v 是大块内容（JSON）里的值，不是事件数据。 */
  async value(v: unknown, inBlob = false): Promise<unknown> {
    if (typeof v === 'string') return this.text(v);
    if (Array.isArray(v)) {
      const out: unknown[] = [];
      for (const x of v) out.push(await this.value(x, inBlob));
      return out;
    }
    if (isBlobRef(v)) return this.blob(v);
    if (typeof v !== 'object' || v === null) return v;
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) {
      const at = SEQ_REF.has(k) && typeof x === 'number' ? this.#seqAt(x) ?? x : x;
      out[this.text(k)] = inBlob && BLOB_LENGTH_DERIVED.has(k) && typeof at === 'number' ? VOLATILE : await this.value(at, inBlob);
    }
    // 端口进了配置摘要。抹平端口后再算一次，两次听的端口才对得上；没有端口的摘要保持原样。
    if (!inBlob && typeof out['configHash'] === 'string' && JSON.stringify(out).includes('127.0.0.1:<port>')) {
      const rest = { ...out };
      delete rest['configHash'];
      out['configHash'] = createHash('sha256').update(JSON.stringify(rest)).digest('hex');
    }
    return out;
  }

  #pathsOnly(s: string): string {
    let out = s;
    for (const [dir, name] of this.#paths) out = out.split(dir).join(name);
    // 11 第 5.6 节：端口不比。回环地址的端口每次听的都不一样，主机和路径仍比。
    return out.replace(/127\.0\.0\.1:\d+/g, '127.0.0.1:<port>');
  }
}

/** 字段路径（catalog 的写法，段尾 [] 是数组每个元素）上的值换成 <volatile>；没有的不补。 */
function mask(data: unknown, path: string): unknown {
  const [head = '', ...rest] = path.split('.');
  const each = head.endsWith('[]');
  const key = each ? head.slice(0, -2) : head;
  if (typeof data !== 'object' || data === null || Array.isArray(data) || !Object.hasOwn(data, key)) return data;
  const record = data as Record<string, unknown>;
  const at = record[key];
  const inner = (x: unknown): unknown => (rest.length === 0 ? VOLATILE : mask(x, rest.join('.')));
  return { ...record, [key]: each ? (Array.isArray(at) ? at.map(inner) : at) : inner(at) };
}

function groupKey(e: EventEnvelope): string {
  const agent = Reflect.get(e.scope, 'agentId');
  return typeof agent === 'string' ? agent : '';
}

/** 规范化输出的先后：按 scope.agentId 分组，组按原标识排，组内保持原顺序（replay-check diff-run 据此把第 n 行对回序号）。 */
export function normalizedOrder(events: readonly EventEnvelope[]): EventEnvelope[] {
  const groups = new Map<string, EventEnvelope[]>();
  for (const e of events) groups.set(groupKey(e), [...(groups.get(groupKey(e)) ?? []), e]);
  return [...groups.keys()].sort().flatMap((k) => groups.get(k) ?? []);
}

/** 一条事件一行 JSON，键按固定顺序。 */
export async function normalize(input: NormalizeInput): Promise<string[]> {
  const ordered = normalizedOrder(input.events);
  const position = new Map(ordered.map((e, i) => [e.seq, i + 1]));
  const n = new Normalizer(input.dirs, input.blobText, (raw) => position.get(raw));
  const lines: string[] = [];
  for (const e of ordered) {
    const data = (coreEventCatalog.get(e.type)?.volatile ?? []).reduce<unknown>((d, p) => mask(d, p), e.data);
    const line = {
      type: e.type, v: e.v, provenance: e.provenance, source: e.source.plugin, actor: await n.value(e.actor), scope: await n.value(e.scope),
      ...(e.corr === undefined ? {} : { corr: n.text(e.corr) }),
      ...(e.cause === undefined ? {} : { cause: `#${String(position.get(e.cause) ?? `?${String(e.cause)}`)}` }),
      data: await n.value(data),
      ...(e.blobs === undefined ? {} : { blobs: await n.value(e.blobs) }),
    };
    lines.push(JSON.stringify(line));
  }
  return lines;
}
