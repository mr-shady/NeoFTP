import net from 'node:net';
import { ProxyConfig } from '../types.js';

export function resolveEffectiveProxy(
  siteProxy?: ProxyConfig,
  globalProxy?: ProxyConfig
): ProxyConfig | null {
  if (!siteProxy || siteProxy.type === 'global') {
    if (globalProxy && globalProxy.type !== 'none' && globalProxy.type !== 'global' && globalProxy.host) {
      return globalProxy;
    }
    return null;
  }
  if (siteProxy.type === 'none' || !siteProxy.host) return null;
  return siteProxy;
}

function readExact(socket: net.Socket, len: number, timeoutMs: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error('Proxy handshake timed out'));
    }, timeoutMs);

    const onData = (d: Buffer) => {
      chunks.push(d);
      total += d.length;
      if (total >= len) {
        const joined = Buffer.concat(chunks);
        const exact = joined.subarray(0, len);
        const extra = joined.subarray(len);
        cleanup();
        if (extra.length > 0) socket.unshift(extra);
        resolve(exact);
      }
    };
    const onError = (err: Error) => {
      cleanup();
      reject(err);
    };
    const onClose = () => {
      cleanup();
      reject(new Error('Proxy closed connection during handshake'));
    };
    const cleanup = () => {
      clearTimeout(timer);
      socket.off('data', onData);
      socket.off('error', onError);
      socket.off('close', onClose);
    };

    socket.on('data', onData);
    socket.on('error', onError);
    socket.on('close', onClose);
  });
}

function readUntilHeaderEnd(socket: net.Socket, timeoutMs: number): Promise<string> {
  return new Promise((resolve, reject) => {
    let buf = Buffer.alloc(0);
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error('HTTP proxy handshake timed out'));
    }, timeoutMs);

    const onData = (d: Buffer) => {
      buf = Buffer.concat([buf, d]);
      const idx = buf.indexOf('\r\n\r\n');
      if (idx >= 0) {
        const header = buf.subarray(0, idx).toString('utf8');
        const extra = buf.subarray(idx + 4);
        cleanup();
        if (extra.length > 0) socket.unshift(extra);
        resolve(header);
      } else if (buf.length > 16384) {
        cleanup();
        reject(new Error('HTTP proxy response header too large'));
      }
    };
    const onError = (err: Error) => {
      cleanup();
      reject(err);
    };
    const onClose = () => {
      cleanup();
      reject(new Error('HTTP proxy closed connection'));
    };
    const cleanup = () => {
      clearTimeout(timer);
      socket.off('data', onData);
      socket.off('error', onError);
      socket.off('close', onClose);
    };

    socket.on('data', onData);
    socket.on('error', onError);
    socket.on('close', onClose);
  });
}

// Opens a connected TCP socket tunneled through SOCKS5, SOCKS4a, or HTTP CONNECT proxy.
export async function openProxiedSocket(
  proxy: ProxyConfig,
  targetHost: string,
  targetPort: number,
  timeoutMs = 15000
): Promise<net.Socket> {
  if (!proxy.host) throw new Error('Proxy host is required');
  const proxyPort =
    proxy.port || (proxy.type === 'http' ? 8080 : 1080);

  const socket = await new Promise<net.Socket>((resolve, reject) => {
    const s = net.connect({ host: proxy.host!, port: proxyPort });
    const timer = setTimeout(() => {
      s.destroy();
      reject(new Error(`Timed out connecting to proxy ${proxy.host}:${proxyPort}`));
    }, timeoutMs);
    s.once('connect', () => {
      clearTimeout(timer);
      resolve(s);
    });
    s.once('error', (err) => {
      clearTimeout(timer);
      reject(new Error(`Proxy connection failed (${proxy.host}:${proxyPort}): ${err.message}`));
    });
  });

  try {
    if (proxy.type === 'http') {
      const lines = [
        `CONNECT ${targetHost}:${targetPort} HTTP/1.1`,
        `Host: ${targetHost}:${targetPort}`,
      ];
      if (proxy.username) {
        const creds = Buffer.from(
          `${proxy.username}:${proxy.password || ''}`,
          'utf8'
        ).toString('base64');
        lines.push(`Proxy-Authorization: Basic ${creds}`);
      }
      lines.push('', '');
      socket.write(lines.join('\r\n'));
      const header = await readUntilHeaderEnd(socket, timeoutMs);
      const statusLine = header.split('\r\n')[0] || '';
      if (!/^HTTP\/1\.[01]\s+200\b/.test(statusLine)) {
        throw new Error(`HTTP proxy rejected CONNECT: ${statusLine}`);
      }
      return socket;
    }

    if (proxy.type === 'socks4') {
      // SOCKS4a supports domain resolution on the proxy server
      const isIp4 = net.isIPv4(targetHost);
      const ipBytes = isIp4
        ? Buffer.from(targetHost.split('.').map((n) => Number(n)))
        : Buffer.from([0, 0, 0, 1]);
      const userBuf = Buffer.from(proxy.username || '', 'utf8');
      const portBuf = Buffer.alloc(2);
      portBuf.writeUInt16BE(targetPort, 0);
      const parts = [
        Buffer.from([0x04, 0x01]),
        portBuf,
        ipBytes,
        userBuf,
        Buffer.from([0x00]),
      ];
      if (!isIp4) {
        parts.push(Buffer.from(targetHost, 'utf8'), Buffer.from([0x00]));
      }
      socket.write(Buffer.concat(parts));
      const resp = await readExact(socket, 8, timeoutMs);
      if (resp[1] !== 0x5a) {
        throw new Error(`SOCKS4 proxy rejected connection (code 0x${resp[1].toString(16)})`);
      }
      return socket;
    }

    if (proxy.type === 'socks5') {
      const hasAuth = Boolean(proxy.username);
      socket.write(Buffer.from(hasAuth ? [0x05, 0x02, 0x00, 0x02] : [0x05, 0x01, 0x00]));
      const greeting = await readExact(socket, 2, timeoutMs);
      if (greeting[0] !== 0x05) throw new Error('Invalid SOCKS5 server greeting');
      if (greeting[1] === 0xff) throw new Error('SOCKS5 proxy rejected auth methods');

      if (greeting[1] === 0x02) {
        const u = Buffer.from(proxy.username || '', 'utf8');
        const p = Buffer.from(proxy.password || '', 'utf8');
        socket.write(
          Buffer.concat([Buffer.from([0x01, u.length]), u, Buffer.from([p.length]), p])
        );
        const authResp = await readExact(socket, 2, timeoutMs);
        if (authResp[1] !== 0x00) throw new Error('SOCKS5 proxy authentication failed');
      }

      const hostBuf = Buffer.from(targetHost, 'utf8');
      const portBuf = Buffer.alloc(2);
      portBuf.writeUInt16BE(targetPort, 0);
      let addrPayload: Buffer;
      if (net.isIPv4(targetHost)) {
        addrPayload = Buffer.concat([
          Buffer.from([0x01]),
          Buffer.from(targetHost.split('.').map((n) => Number(n))),
        ]);
      } else {
        addrPayload = Buffer.concat([Buffer.from([0x03, hostBuf.length]), hostBuf]);
      }

      socket.write(Buffer.concat([Buffer.from([0x05, 0x01, 0x00]), addrPayload, portBuf]));
      const head = await readExact(socket, 4, timeoutMs);
      if (head[1] !== 0x00) {
        throw new Error(`SOCKS5 CONNECT failed (reply code 0x${head[1].toString(16)})`);
      }
      const atyp = head[3];
      if (atyp === 0x01) await readExact(socket, 6, timeoutMs);
      else if (atyp === 0x04) await readExact(socket, 18, timeoutMs);
      else if (atyp === 0x03) {
        const lenBuf = await readExact(socket, 1, timeoutMs);
        await readExact(socket, lenBuf[0] + 2, timeoutMs);
      }
      return socket;
    }

    throw new Error(`Unsupported proxy type: ${proxy.type}`);
  } catch (err) {
    socket.destroy();
    throw err;
  }
}
