// FaultProxy 的 stream_error 要在回复体里插字节，得先认出响应头的结尾、解开分块编码（RFC 9112 第 7.1 节）。只给测试用，不追求完整。
const HEAD_END = Buffer.from('\r\n\r\n');
const DROPPED = new Set(['transfer-encoding', 'content-length', 'connection', 'keep-alive']);

export interface ResponseHead {
  readonly rewritten: Buffer;   // 去掉分块编码与长度、改为读到连接关闭的响应头（含结尾空行）
  readonly chunked: boolean;
  readonly rest: Buffer;        // 响应头之后已收到的字节
}

/** 响应头还没收全时返回 undefined。 */
export function readResponseHead(seen: Buffer): ResponseHead | undefined {
  const end = seen.indexOf(HEAD_END);
  if (end < 0) return undefined;
  const [statusLine = '', ...fields] = seen.subarray(0, end).toString('latin1').split('\r\n');
  const name = (field: string): string => field.slice(0, Math.max(0, field.indexOf(':'))).trim().toLowerCase();
  const chunked = fields.some((field) => name(field) === 'transfer-encoding' && /chunked/i.test(field));
  const kept = fields.filter((field) => !DROPPED.has(name(field)));
  const rewritten = Buffer.from(`${[statusLine, ...kept, 'connection: close'].join('\r\n')}\r\n\r\n`, 'latin1');
  return { rewritten, chunked, rest: seen.subarray(end + HEAD_END.length) };
}

/** 增量解开分块编码；收到长度为 0 的块后的字节（尾部字段）丢掉。 */
export class ChunkedDecoder {
  private pending = Buffer.alloc(0);
  private left = -1;   // 当前块还差几个数据字节；-1 表示在读块长那一行
  private finished = false;

  push(piece: Buffer): Buffer {
    this.pending = Buffer.concat([this.pending, piece]);
    const out: Buffer[] = [];
    while (!this.finished) {
      if (this.left < 0) {
        const lineEnd = this.pending.indexOf('\r\n');
        if (lineEnd < 0) break;
        const size = Number.parseInt(this.pending.subarray(0, lineEnd).toString('latin1').split(';')[0] ?? '', 16);
        if (Number.isNaN(size)) throw new Error('分块编码的块长不是十六进制数');
        this.pending = this.pending.subarray(lineEnd + 2);
        this.finished = size === 0;
        this.left = size;
      } else {
        if (this.pending.length < this.left + 2) {
          const take = Math.min(this.left, this.pending.length);
          out.push(this.pending.subarray(0, take));
          this.pending = this.pending.subarray(take);
          this.left -= take;
          break;
        }
        out.push(this.pending.subarray(0, this.left));
        this.pending = this.pending.subarray(this.left + 2);
        this.left = -1;
      }
    }
    return Buffer.concat(out);
  }
}
