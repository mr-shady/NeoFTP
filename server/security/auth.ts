import crypto from 'node:crypto';
import type { IncomingMessage } from 'node:http';

// Generates a per-boot UI token injected into the SPA HTML and validates both UI & AI tokens.
export class LocalAuthGuard {
  private readonly uiToken: string;

  constructor() {
    this.uiToken = crypto.randomBytes(24).toString('hex');
  }

  getUiToken(): string {
    return this.uiToken;
  }

  private safeEqual(a: string, b: string): boolean {
    const ab = Buffer.from(a, 'utf8');
    const bb = Buffer.from(b, 'utf8');
    if (ab.length !== bb.length) return false;
    return crypto.timingSafeEqual(ab, bb);
  }

  // Prevents DNS rebinding and cross-site requests from untrusted browser tabs.
  isAllowedHost(req: IncomingMessage): boolean {
    const host = (req.headers.host || '').toLowerCase();
    if (!host) return false;
    return (
      host.startsWith('127.0.0.1:') ||
      host === '127.0.0.1' ||
      host.startsWith('localhost:') ||
      host === 'localhost' ||
      host.startsWith('[::1]:')
    );
  }

  isAllowedOrigin(req: IncomingMessage): boolean {
    const origin = req.headers.origin;
    if (!origin) return true; // non-browser / same-origin / CLI / MCP
    try {
      const u = new URL(origin);
      return (
        u.hostname === '127.0.0.1' ||
        u.hostname === 'localhost' ||
        u.hostname === '::1'
      );
    } catch {
      return false;
    }
  }

  extractToken(req: IncomingMessage, url?: URL): string | null {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.toLowerCase().startsWith('bearer ')) {
      return authHeader.slice(7).trim();
    }
    const headerToken = req.headers['x-neoftp-token'];
    if (typeof headerToken === 'string' && headerToken.trim()) {
      return headerToken.trim();
    }
    const queryToken = url?.searchParams.get('token');
    if (queryToken) return queryToken;
    return null;
  }

  authenticate(
    req: IncomingMessage,
    aiToken: string,
    url?: URL
  ): { ok: true; role: 'ui' | 'ai' } | { ok: false; reason: string } {
    if (!this.isAllowedHost(req)) {
      return { ok: false, reason: 'Disallowed Host header' };
    }
    if (!this.isAllowedOrigin(req)) {
      return { ok: false, reason: 'Disallowed Origin header' };
    }
    const provided = this.extractToken(req, url);
    if (!provided) {
      return { ok: false, reason: 'Missing authentication token' };
    }
    if (this.safeEqual(provided, this.uiToken)) {
      return { ok: true, role: 'ui' };
    }
    if (this.safeEqual(provided, aiToken)) {
      return { ok: true, role: 'ai' };
    }
    return { ok: false, reason: 'Invalid authentication token' };
  }
}
