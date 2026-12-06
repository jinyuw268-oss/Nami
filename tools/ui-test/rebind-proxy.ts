// E4 Yes.Firefox, WebKit Re-couping of the super-simulator domain name: none of these engines Chrome It's...host-resolver-rules.
// Only one domain name.HTTP Request to go to target port 127.0.0.1, Host Still that domain name.hosts File, no other host.
import http from 'node:http';
import net from 'node:net';

export interface RebindProxy { readonly port: number; close(): Promise<void> }

function requestPath(url: string, hostHeader: string | undefined, host: string, port: number): string | undefined {
  if (url.startsWith('http://')) {
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch (error: unknown) {
      if (!(error instanceof Error)) throw error;
      return undefined;
    }
    if (parsed.hostname !== host || Number(parsed.port) !== port) return undefined;
    return `${parsed.pathname}${parsed.search}`;
  }
  const header = (hostHeader ?? '').toLowerCase();
  if (header !== `${host}:${port}`) return undefined;
  if (!url.startsWith('/')) return undefined;
  return url;
}

function forwardHeaders(source: http.IncomingHttpHeaders, host: string, port: number): http.OutgoingHttpHeaders {
  const headers: http.OutgoingHttpHeaders = {};
  for (const name of Object.keys(source).sort()) {
    if (name === 'host' || name === 'connection' || name === 'proxy-connection' || name === 'keep-alive' || name === 'transfer-encoding') continue;
    const value = source[name];
    if (value !== undefined) headers[name] = value;
  }
  headers['host'] = `${host}:${port}`;
  return headers;
}

function responseHeaders(source: http.IncomingHttpHeaders): http.OutgoingHttpHeaders {
  const headers: http.OutgoingHttpHeaders = {};
  for (const name of Object.keys(source).sort()) {
    if (name === 'connection' || name === 'transfer-encoding' || name === 'keep-alive') continue;
    const value = source[name];
    if (value !== undefined) headers[name] = value;
  }
  return headers;
}

/** 127.0.0.1 Listen to one forward only host:port The agent. The other hosts are returning 403.*/
export function serveRebindProxy(host: string, targetPort: number): Promise<RebindProxy> {
  const server = http.createServer((req, res) => {
    const target = requestPath(req.url ?? '', req.headers.host, host, targetPort);
    if (target === undefined) {
      res.writeHead(403);
      res.end('refused');
      return;
    }
    const upstream = http.request({
      host: '127.0.0.1',
      port: targetPort,
      method: req.method ?? 'GET',
      path: target,
      headers: forwardHeaders(req.headers, host, targetPort),
    }, (up) => {
      res.writeHead(up.statusCode ?? 502, responseHeaders(up.headers));
      up.pipe(res);
    });
    upstream.on('error', (error: unknown) => {
      if (!(error instanceof Error)) throw error;
      if (!res.headersSent) res.writeHead(502);
      res.end();
    });
    req.pipe(upstream);
  });
  server.on('connect', (_req, socket) => {
    if (socket instanceof net.Socket) socket.end('HTTP/1.1 403 Forbidden\r\n\r\n');
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (address === null || typeof address === 'string') {
        reject(new Error('重绑定代理没拿到端口'));
        return;
      }
      resolve({
        port: address.port,
        close: () => new Promise<void>((done, fail) => {
          server.closeAllConnections();
          server.close((error) => { if (error === undefined) done(); else fail(error); });
        }),
      });
    });
  });
}
