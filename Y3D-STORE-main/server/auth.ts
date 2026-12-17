import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { NextFunction, Request, Response } from 'express';
import { DATA_DIR, dbGet, dbRun, ensureDbReady, isRemoteDatabase } from './db.ts';
import type { User, UserRole } from '../src/lib/types.ts';

const COOKIE_NAME = 'store_session';
const SECRET_FILE = path.join(DATA_DIR, '.session_secret');

let cachedSecret: string | null = null;

async function getSessionSecret(): Promise<string> {
  if (cachedSecret) return cachedSecret;
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16) {
    cachedSecret = process.env.SESSION_SECRET;
    return cachedSecret;
  }

  // Prefer database-backed app_config so serverless deployments share the same secret without disk
  await ensureDbReady();
  const row = await dbGet("SELECT value FROM app_config WHERE key = 'session_secret'");
  if (row && typeof row.value === 'string' && row.value.length >= 16) {
    cachedSecret = row.value;
    return cachedSecret;
  }

  let secret = '';
  if (!isRemoteDatabase && !process.env.VERCEL && fs.existsSync(SECRET_FILE)) {
    secret = fs.readFileSync(SECRET_FILE, 'utf8').trim();
  }
  if (!secret || secret.length < 16) {
    secret = crypto.randomBytes(32).toString('hex');
  }

  await dbRun(
    "INSERT OR IGNORE INTO app_config (key, value) VALUES ('session_secret', ?)",
    [secret]
  );
  if (!isRemoteDatabase && !process.env.VERCEL) {
    try {
      fs.mkdirSync(path.dirname(SECRET_FILE), { recursive: true });
      fs.writeFileSync(SECRET_FILE, secret, { mode: 0o600 });
    } catch {
      // ignore if read-only fs
    }
  }

  const persisted = await dbGet("SELECT value FROM app_config WHERE key = 'session_secret'");
  cachedSecret =
    persisted && typeof persisted.value === 'string' && persisted.value.length >= 16
      ? persisted.value
      : secret;
  return cachedSecret;
}

interface SessionPayload {
  uid: number;
  role: UserRole;
  exp: number;
}

export async function signSessionToken(userId: number, role: UserRole): Promise<string> {
  const secret = await getSessionSecret();
  const payload: SessionPayload = {
    uid: userId,
    role,
    exp: Date.now() + 30 * 24 * 60 * 60 * 1000,
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signature = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');
  return `${encoded}.${signature}`;
}

export async function verifySessionToken(token: string): Promise<SessionPayload | null> {
  if (!token || !token.includes('.')) return null;
  const [encoded, providedSig] = token.split('.');
  if (!encoded || !providedSig) return null;

  const secret = await getSessionSecret();
  const expectedSig = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');
  const a = Buffer.from(providedSig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionPayload;
    if (!parsed.uid || !parsed.exp || parsed.exp < Date.now()) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function isHttpsRequest(req?: Request): boolean {
  if (!req) return process.env.NODE_ENV === 'production';
  const forwardedProto = String(req.headers['x-forwarded-proto'] ?? '').toLowerCase();
  const origin = String(req.headers.origin ?? '').toLowerCase();
  return req.secure || forwardedProto.includes('https') || origin.startsWith('https://');
}

export function setSessionCookie(res: Response, token: string, req?: Request): void {
  const secure = isHttpsRequest(req);
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: secure ? 'none' : 'lax',
    secure,
    path: '/',
    maxAge: 30 * 24 * 60 * 60 * 1000,
  });
}

export function clearSessionCookie(res: Response, req?: Request): void {
  const secure = isHttpsRequest(req);
  res.clearCookie(COOKIE_NAME, {
    path: '/',
    sameSite: secure ? 'none' : 'lax',
    secure,
  });
}

export interface AuthenticatedRequest extends Request {
  user?: User;
}

export function mapUserRow(row: Record<string, unknown>): User {
  return {
    id: Number(row.id),
    email: String(row.email),
    role: row.role as UserRole,
    displayName: String(row.display_name),
    location: String(row.location ?? ''),
    createdAt: String(row.created_at),
  };
}

function extractRequestToken(req: Request): string | null {
  const cookieToken = req.cookies?.[COOKIE_NAME];
  if (typeof cookieToken === 'string' && cookieToken.trim()) {
    return cookieToken.trim();
  }
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string') {
    const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
    if (match && match[1]) {
      return match[1].trim();
    }
  }
  return null;
}

export async function attachUser(
  req: AuthenticatedRequest,
  _res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const token = extractRequestToken(req);
    if (token) {
      const payload = await verifySessionToken(token);
      if (payload) {
        const row = await dbGet(
          'SELECT id, email, role, display_name, location, created_at FROM users WHERE id = ?',
          [payload.uid]
        );
        if (row) {
          req.user = mapUserRow(row);
        }
      }
    }
    next();
  } catch (err) {
    next(err);
  }
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  next();
}

export function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  if (req.user.role !== 'administrator') {
    res.status(403).json({ error: 'Administrator access required' });
    return;
  }
  next();
}

export function requireCustomer(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  if (req.user.role !== 'customer') {
    res.status(403).json({ error: 'Customer access required' });
    return;
  }
  next();
}
