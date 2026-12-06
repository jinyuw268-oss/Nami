// FaultProxy It's...stream_error To insert bytes in the response, you have to recognize the end of the response head and uncodify the partitions (in the end of the response).RFC Section 7.1.. for testing only, not for completeness.
const HEAD_END = Buffer.from('\r\n\r\n');
const DROPPED = new Set(['transfer-encoding', 'content-length', 'connection', 'keep-alive']);

export interface ResponseHead {
  readonly rewritten: Buffer;   // Remove the partition code and length and read the response header for the connection to the closed (with empty end lines)
  readonly chunked: boolean;
  readonly rest: Buffer;        // Bytes received after responding head
}

/** The response head also confiscated full-time return undefined. */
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

/** Incremental decodering of partitions; bytes (end field) lost after receipt of a block with zero length.*/
export class ChunkedDecoder {
  private pending = Buffer.alloc(0);
  private left = -1;   // The current block is still several data bytes;1 indicates the line in the length of the reading block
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
