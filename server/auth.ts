import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import type { Request, Response } from 'express';
import type { UserPublic, UserRole } from '../src/types.ts';

export interface StoredUser extends UserPublic {
  passwordHash: string;
}

interface StoredSession {
  tokenHash: string;
  userId: string;
  createdAt: number;
  expiresAt: number;
}

interface StoredPasswordReset {
  tokenHash: string;
  userId: string;
  createdAt: number;
  expiresAt: number;
}

const SESSION_COOKIE_NAME = 'homedeck_session';
const SESSION_TTL_MS = 14 * 24 * 60 * 60 * 1000; // 14 days
const LOGIN_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const LOGIN_MAX_ATTEMPTS = 10;
const RESET_TTL_MS = 30 * 60 * 1000; // 30 minutes
const RESET_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const RESET_MAX_REQUESTS_PER_IP = 5;
const RESET_USER_COOLDOWN_MS = 60 * 1000; // 60 seconds

export class AuthStore {
  private readonly usersPath: string;
  private readonly sessionsPath: string;
  private readonly passwordResetsPath: string;
  private readonly dataDir: string;
  private users: StoredUser[] = [];
  private sessions: StoredSession[] = [];
  private passwordResets: StoredPasswordReset[] = [];
  private loginAttempts = new Map<string, { count: number; resetAt: number }>();
  private resetRequests = new Map<string, { count: number; resetAt: number }>();

  constructor(dataDir: string) {
    this.dataDir = dataDir;
    this.usersPath = path.join(dataDir, 'users.json');
    this.sessionsPath = path.join(dataDir, 'sessions.json');
    this.passwordResetsPath = path.join(dataDir, 'password-resets.json');
    this.load();
  }

  private ensureDir(): void {
    fs.mkdirSync(this.dataDir, { recursive: true });
  }

  private writeAtomic(filePath: string, data: unknown): void {
    this.ensureDir();
    const tmp = `${filePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), { encoding: 'utf-8', mode: 0o600 });
    fs.renameSync(tmp, filePath);
  }

  private load(): void {
    this.ensureDir();
    if (fs.existsSync(this.usersPath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(this.usersPath, 'utf-8'));
        this.users = Array.isArray(parsed) ? parsed : [];
      } catch {
        this.users = [];
      }
    }
    if (fs.existsSync(this.sessionsPath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(this.sessionsPath, 'utf-8'));
        this.sessions = Array.isArray(parsed) ? parsed : [];
      } catch {
        this.sessions = [];
      }
    }
    if (fs.existsSync(this.passwordResetsPath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(this.passwordResetsPath, 'utf-8'));
        this.passwordResets = Array.isArray(parsed) ? parsed : [];
      } catch {
        this.passwordResets = [];
      }
    }
    this.pruneExpiredSessions();
    this.pruneExpiredPasswordResets();
  }

  private pruneExpiredSessions(): void {
    const now = Date.now();
    const before = this.sessions.length;
    this.sessions = this.sessions.filter((s) => s.expiresAt > now && this.users.some((u) => u.id === s.userId));
    if (this.sessions.length !== before) {
      this.writeAtomic(this.sessionsPath, this.sessions);
    }
  }

  private pruneExpiredPasswordResets(): void {
    const now = Date.now();
    const before = this.passwordResets.length;
    this.passwordResets = this.passwordResets.filter(
      (r) => r.expiresAt > now && this.users.some((u) => u.id === r.userId),
    );
    if (this.passwordResets.length !== before) {
      this.writeAtomic(this.passwordResetsPath, this.passwordResets);
    }
  }

  private saveUsers(): void {
    this.writeAtomic(this.usersPath, this.users);
  }

  private saveSessions(): void {
    this.writeAtomic(this.sessionsPath, this.sessions);
  }

  private savePasswordResets(): void {
    this.writeAtomic(this.passwordResetsPath, this.passwordResets);
  }

  hashPassword(password: string): string {
    const salt = crypto.randomBytes(16).toString('hex');
    const derived = crypto.scryptSync(password, salt, 64).toString('hex');
    return `scrypt$${salt}$${derived}`;
  }

  verifyPassword(password: string, storedHash: string): boolean {
    const parts = storedHash.split('$');
    if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
    const [, salt, hashHex] = parts;
    const expected = Buffer.from(hashHex, 'hex');
    const actual = crypto.scryptSync(password, salt, expected.length);
    if (actual.length !== expected.length) return false;
    return crypto.timingSafeEqual(actual, expected);
  }

  private hashToken(rawToken: string): string {
    return crypto.createHash('sha256').update(rawToken).digest('hex');
  }

  toPublic(user: StoredUser): UserPublic {
    return {
      id: user.id,
      name: user.name,
      lastName: user.lastName,
      email: user.email,
      role: user.role,
      createdAt: user.createdAt,
    };
  }

  needsSetup(): boolean {
    return this.users.length === 0;
  }

  listPublicUsers(): UserPublic[] {
    return this.users.map((u) => this.toPublic(u));
  }

  findById(id: string): StoredUser | undefined {
    return this.users.find((u) => u.id === id);
  }

  findByEmail(email: string): StoredUser | undefined {
    const norm = email.trim().toLowerCase();
    return this.users.find((u) => u.email.toLowerCase() === norm);
  }

  countAdmins(): number {
    return this.users.filter((u) => u.role === 'admin').length;
  }

  createUser(input: { name: string; lastName?: string; email: string; password: string; role: UserRole }): StoredUser {
    const emailNorm = input.email.trim().toLowerCase();
    if (this.findByEmail(emailNorm)) {
      throw new Error('Esiste già un utente con questa email');
    }
    const user: StoredUser = {
      id: `usr-${crypto.randomBytes(6).toString('hex')}`,
      name: input.name.trim(),
      lastName: input.lastName?.trim() || undefined,
      email: emailNorm,
      role: input.role,
      passwordHash: this.hashPassword(input.password),
      createdAt: new Date().toISOString(),
    };
    this.users.push(user);
    this.saveUsers();
    return user;
  }

  updateUser(
    id: string,
    updates: { name?: string; lastName?: string; email?: string; role?: UserRole; password?: string },
  ): StoredUser {
    const idx = this.users.findIndex((u) => u.id === id);
    if (idx === -1) throw new Error('Utente non trovato');
    const current = this.users[idx];

    if (updates.email !== undefined) {
      const emailNorm = updates.email.trim().toLowerCase();
      const conflict = this.users.find((u) => u.email.toLowerCase() === emailNorm && u.id !== id);
      if (conflict) throw new Error('Email già utilizzata da un altro utente');
      current.email = emailNorm;
    }
    if (updates.name !== undefined) {
      current.name = updates.name.trim();
    }
    if (updates.lastName !== undefined) {
      current.lastName = updates.lastName.trim() || undefined;
    }
    if (updates.role !== undefined) {
      if (current.role === 'admin' && updates.role !== 'admin' && this.countAdmins() <= 1) {
        throw new Error('Deve rimanere almeno un amministratore');
      }
      current.role = updates.role;
    }
    if (updates.password !== undefined) {
      current.passwordHash = this.hashPassword(updates.password);
      // Invalidate existing sessions and any pending reset tokens when password changes
      this.revokeUserSessions(id);
      this.revokeUserPasswordResets(id);
    }
    this.users[idx] = current;
    this.saveUsers();
    return current;
  }

  deleteUser(id: string): void {
    const target = this.findById(id);
    if (!target) throw new Error('Utente non trovato');
    if (target.role === 'admin' && this.countAdmins() <= 1) {
      throw new Error('Impossibile eliminare l’unico amministratore');
    }
    this.users = this.users.filter((u) => u.id !== id);
    this.sessions = this.sessions.filter((s) => s.userId !== id);
    this.passwordResets = this.passwordResets.filter((r) => r.userId !== id);
    this.saveUsers();
    this.saveSessions();
    this.savePasswordResets();
  }

  replaceUsersFromBackup(rawUsers: StoredUser[]): void {
    if (!Array.isArray(rawUsers) || rawUsers.length === 0) {
      throw new Error('File users.json nel backup vuoto o non valido.');
    }
    const adminCount = rawUsers.filter((u) => u.role === 'admin').length;
    if (adminCount === 0) {
      throw new Error('File users.json nel backup privo di amministratori.');
    }
    const seenIds = new Set<string>();
    const seenEmails = new Set<string>();
    const normalized: StoredUser[] = rawUsers.map((u) => {
      const emailNorm = u.email.trim().toLowerCase();
      if (seenIds.has(u.id) || seenEmails.has(emailNorm)) {
        throw new Error('File users.json nel backup contiene utenti duplicati.');
      }
      seenIds.add(u.id);
      seenEmails.add(emailNorm);
      return {
        id: u.id,
        name: u.name.trim(),
        lastName: u.lastName?.trim() || undefined,
        email: emailNorm,
        role: u.role,
        passwordHash: u.passwordHash,
        createdAt: u.createdAt,
      };
    });
    this.users = normalized;
    this.sessions = [];
    this.passwordResets = [];
    this.saveUsers();
    this.saveSessions();
    this.savePasswordResets();
  }

  createSession(userId: string): string {
    const rawToken = crypto.randomBytes(32).toString('hex');
    const now = Date.now();
    this.sessions.push({
      tokenHash: this.hashToken(rawToken),
      userId,
      createdAt: now,
      expiresAt: now + SESSION_TTL_MS,
    });
    this.pruneExpiredSessions();
    this.saveSessions();
    return rawToken;
  }

  revokeSession(rawToken: string): void {
    const hash = this.hashToken(rawToken);
    const before = this.sessions.length;
    this.sessions = this.sessions.filter((s) => s.tokenHash !== hash);
    if (this.sessions.length !== before) {
      this.saveSessions();
    }
  }

  revokeUserSessions(userId: string, exceptToken?: string): void {
    const keepHash = exceptToken ? this.hashToken(exceptToken) : null;
    this.sessions = this.sessions.filter(
      (s) => s.userId !== userId || (keepHash !== null && s.tokenHash === keepHash),
    );
    this.saveSessions();
  }

  resolveSessionUser(rawToken: string): StoredUser | null {
    if (!rawToken || rawToken.length < 32) return null;
    const hash = this.hashToken(rawToken);
    const now = Date.now();
    const session = this.sessions.find((s) => s.tokenHash === hash);
    if (!session || session.expiresAt <= now) return null;
    return this.findById(session.userId) || null;
  }

  // Basic in-memory login rate limiter
  isRateLimited(ipKey: string): boolean {
    const now = Date.now();
    const rec = this.loginAttempts.get(ipKey);
    if (!rec || rec.resetAt <= now) return false;
    return rec.count >= LOGIN_MAX_ATTEMPTS;
  }

  recordLoginFailure(ipKey: string): void {
    const now = Date.now();
    const rec = this.loginAttempts.get(ipKey);
    if (!rec || rec.resetAt <= now) {
      this.loginAttempts.set(ipKey, { count: 1, resetAt: now + LOGIN_WINDOW_MS });
      return;
    }
    rec.count += 1;
  }

  clearLoginFailures(ipKey: string): void {
    this.loginAttempts.delete(ipKey);
  }

  // Password reset token management (SHA-256 hashed, single-use, 30m TTL)
  getPasswordResetTtlMinutes(): number {
    return Math.round(RESET_TTL_MS / 60_000);
  }

  canRequestResetForUser(userId: string): boolean {
    const now = Date.now();
    const recent = this.passwordResets.find(
      (r) => r.userId === userId && r.expiresAt > now && now - r.createdAt < RESET_USER_COOLDOWN_MS,
    );
    return !recent;
  }

  createPasswordResetToken(userId: string): string {
    const rawToken = crypto.randomBytes(32).toString('hex');
    const now = Date.now();
    // Invalidate any previous reset tokens for this user
    this.passwordResets = this.passwordResets.filter((r) => r.userId !== userId && r.expiresAt > now);
    this.passwordResets.push({
      tokenHash: this.hashToken(rawToken),
      userId,
      createdAt: now,
      expiresAt: now + RESET_TTL_MS,
    });
    this.savePasswordResets();
    return rawToken;
  }

  revokeUserPasswordResets(userId: string): void {
    const before = this.passwordResets.length;
    this.passwordResets = this.passwordResets.filter((r) => r.userId !== userId);
    if (this.passwordResets.length !== before) {
      this.savePasswordResets();
    }
  }

  consumePasswordResetToken(rawToken: string): StoredUser | null {
    if (!rawToken || !/^[a-f0-9]{64}$/i.test(rawToken)) return null;
    const targetHash = Buffer.from(this.hashToken(rawToken.toLowerCase()), 'hex');
    const now = Date.now();
    this.pruneExpiredPasswordResets();
    const matched = this.passwordResets.find((r) => {
      const candidate = Buffer.from(r.tokenHash, 'hex');
      if (candidate.length !== targetHash.length) return false;
      return crypto.timingSafeEqual(candidate, targetHash);
    });
    if (!matched || matched.expiresAt <= now) return null;
    // Consume immediately (single-use) and invalidate any other reset token for this user
    this.passwordResets = this.passwordResets.filter((r) => r.userId !== matched.userId);
    this.savePasswordResets();
    return this.findById(matched.userId) || null;
  }

  isPasswordResetRateLimited(ipKey: string): boolean {
    const now = Date.now();
    const rec = this.resetRequests.get(ipKey);
    if (!rec || rec.resetAt <= now) return false;
    return rec.count >= RESET_MAX_REQUESTS_PER_IP;
  }

  recordPasswordResetRequest(ipKey: string): void {
    const now = Date.now();
    const rec = this.resetRequests.get(ipKey);
    if (!rec || rec.resetAt <= now) {
      this.resetRequests.set(ipKey, { count: 1, resetAt: now + RESET_WINDOW_MS });
      return;
    }
    rec.count += 1;
  }
}

export function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  return header.slice(7).trim() || null;
}

export function parseCookies(req: Request): Record<string, string> {
  const raw = req.headers.cookie;
  const result: Record<string, string> = {};
  if (!raw) return result;
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    try {
      result[k] = decodeURIComponent(v);
    } catch {
      result[k] = v;
    }
  }
  return result;
}

export function extractSessionToken(req: Request): { token: string | null; source: 'bearer' | 'cookie' | null } {
  const bearer = extractBearerToken(req);
  if (bearer) return { token: bearer, source: 'bearer' };
  const cookies = parseCookies(req);
  if (cookies[SESSION_COOKIE_NAME]) {
    return { token: cookies[SESSION_COOKIE_NAME], source: 'cookie' };
  }
  return { token: null, source: null };
}

function isHttpsRequest(req: Request): boolean {
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  return req.secure || proto === 'https';
}

export function setAuthCookie(req: Request, res: Response, rawToken: string): void {
  const maxAgeSec = Math.floor(SESSION_TTL_MS / 1000);
  if (isHttpsRequest(req)) {
    res.setHeader(
      'Set-Cookie',
      `${SESSION_COOKIE_NAME}=${encodeURIComponent(rawToken)}; HttpOnly; Secure; SameSite=None; Partitioned; Path=/; Max-Age=${maxAgeSec}`,
    );
  } else {
    res.setHeader(
      'Set-Cookie',
      `${SESSION_COOKIE_NAME}=${encodeURIComponent(rawToken)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAgeSec}`,
    );
  }
}

export function clearAuthCookie(req: Request, res: Response): void {
  if (isHttpsRequest(req)) {
    res.setHeader(
      'Set-Cookie',
      `${SESSION_COOKIE_NAME}=; HttpOnly; Secure; SameSite=None; Partitioned; Path=/; Max-Age=0`,
    );
  } else {
    res.setHeader(
      'Set-Cookie',
      `${SESSION_COOKIE_NAME}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`,
    );
  }
}

export function isCookieCsrfSafe(req: Request): boolean {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method.toUpperCase())) return true;
  if (String(req.headers['x-requested-with'] || '') === 'HomeDeck') return true;
  const origin = req.headers.origin;
  if (!origin) return false;
  try {
    const originHost = new URL(origin).host.toLowerCase();
    const expectedHost = String(req.headers['x-forwarded-host'] || req.headers.host || '')
      .split(',')[0]
      .trim()
      .toLowerCase();
    return Boolean(expectedHost) && originHost === expectedHost;
  } catch {
    return false;
  }
}
