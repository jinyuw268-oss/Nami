// The regularization of scene records (11, sect. 5.6): The scenes of touching the real file allow for the different things to be leveled out here, the rest to be compared; the gold file is stored in the output.
// Get rid of it.ts, id, hash, seq;different Agent No order of precedence: press scope.agentId Group (groups lined with original markings, SeededIds (ii) The same twice) in the order in which the group was maintained;
// Renumber the markings by the first appearance after grouping agt_1, tsk_2...; cause Switch to the pointer in the output n;
// Serial number of the data pointing to an event (in the fromSeq, toSeq, seq, lastWriteSeq The same output position. The staggering changes the original number.
// The number is the same for any one.Agent The original serial number is the same as the original one, and the gold file is the same.
// Path to ${)WS},${TMP},${DATA};in the directory volatile; large pieces of content are summarized by content following a standardized path (long, no comparison).
import { createHash } from 'node:crypto';
import { coreEventCatalog, ID_PREFIXES, json, parseJson, type BlobRef, type EventEnvelope } from '@product/protocol';

export interface NormalizeInput {
  events: readonly EventEnvelope[];
  dirs: Readonly<Record<'WS' | 'TMP' | 'DATA', string>>;
  /** reading text in large pieces; binary or unable to read to undefined And then, by the original summary...*/
  blobText(ref: BlobRef): Promise<string | undefined>;
}

const ID = new RegExp(`\\b(${ID_PREFIXES.join('|')})_[0-9A-HJKMNP-TV-Z]{26}\\b`, 'g');
const VOLATILE = '<volatile>';
/** The data points to the serial number of an event.cause On the envelope, it's written in another form#n. */
const SEQ_REF = new Set(['fromSeq', 'toSeq', 'seq', 'lastWriteSeq', 'trigger', 'prevLastSeq', 'atSeq', 'lastSeq']);
/**
 * Numbers of large pieces (text, dispatch list) estimated by text length change path, only as opposed to the availability of...incidental fields in event data volatile;
 * Fields in large fields are not event fields, and fields in directories do not have them.
 * TODO (P1-18-8 The fields in the big pieces are registered in only one place, where the register is determined by the architect.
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
    // The root is the upper level of the work folder (.../ws). The path to the working folder also contains the directory name of the operation, which is to be replaced by ${)BASE}.
    // _Other Organiser ws The top one is a root directory, and it's not gonna change, so it's gonna wipe out all the absolute paths.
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
 * The following is a summary of the large sections: JSON The first analysis, the big, embedded quotes of the retrogression, is replaced by their normative summary.
 * Estimates with text lengths (BLOB_LENGTH_DERIVED) Only if there is no; no JSON The only way to change paths and markings.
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

  /** inBlob: v It's a big piece.JSON) Value in, not event data.*/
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
    // Ports are configured. The filtering of the port is calculated once and the two-hearing port is correct; no port summary remains as it is.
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
    // Section 5.6: Ports are no different than... Ports at return address are not the same, hosts and paths are still the same.
    return out.replace(/127\.0\.0\.1:\d+/g, '127.0.0.1:<port>');
  }
}

/** Field Path (catalog, the value on the end of the paragraph [[ ] is each element of the array] is replaced by <volatile>;no completed.*/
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

/** Normalization of output order: Press scope.agentId Group, group in line with original markings, and keep the order in the group (in the order)replay-check diff-run And so, I'm gonna put it in the middle of the day.n Lines back to serial number.*/
export function normalizedOrder(events: readonly EventEnvelope[]): EventEnvelope[] {
  const groups = new Map<string, EventEnvelope[]>();
  for (const e of events) groups.set(groupKey(e), [...(groups.get(groupKey(e)) ?? []), e]);
  return [...groups.keys()].sort().flatMap((k) => groups.get(k) ?? []);
}

/** One event in line JSON, press the fixed order.*/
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
