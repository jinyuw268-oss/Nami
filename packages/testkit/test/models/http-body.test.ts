import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ChunkedDecoder, readResponseHead } from '../../src/models/http-body.js';

const ENCODED = '4;ext=1\r\nabcd\r\n6\r\nef\r\ngh\r\n0\r\ntrailer: x\r\n\r\n';

test('ChunkedDecoder：一次给全与逐字节给出解出同样的回复体，块扩展与尾部字段丢掉', () => {
  assert.equal(new ChunkedDecoder().push(Buffer.from(ENCODED)).toString('latin1'), 'abcdef\r\ngh');
  const decoder = new ChunkedDecoder();
  const pieces = [...Buffer.from(ENCODED)].map((byte) => decoder.push(Buffer.from([byte])));
  assert.equal(Buffer.concat(pieces).toString('latin1'), 'abcdef\r\ngh');
});

test('ChunkedDecoder：块长不是十六进制数是坏数据，抛错', () => {
  assert.throws(() => new ChunkedDecoder().push(Buffer.from('zz\r\n')), /十六进制/);
});

test('readResponseHead：没收全返回 undefined；收全后去掉分块编码、长度与连接头，改为 connection: close', () => {
  assert.equal(readResponseHead(Buffer.from('HTTP/1.1 200 OK\r\ncontent-type: text/event-stream\r\n')), undefined);
  const head = readResponseHead(Buffer.from('HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nTransfer-Encoding: chunked\r\nConnection: keep-alive\r\nKeep-Alive: timeout=5\r\n\r\n4\r\nab'));
  assert.ok(head !== undefined);
  assert.equal(head.chunked, true);
  assert.equal(head.rewritten.toString('latin1'), 'HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nconnection: close\r\n\r\n');
  assert.equal(head.rest.toString('latin1'), '4\r\nab');
});
