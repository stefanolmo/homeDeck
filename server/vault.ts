import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import type { VaultAccountCategory, VaultEntryPublic, VaultSecretPayload } from '../src/types.ts';

interface EncryptedBlob {
  iv: string; // hex 12 bytes
  tag: string; // hex 16 bytes
  ciphertext: string; // hex
}

interface StoredVaultEntry {
  id: string;
  title: string;
  category: VaultAccountCategory;
  systemId?: string;
  roomId?: string;
  hostOrUrl?: string;
  username?: string;
  ssid?: string;
  wifiSecurity?: 'WPA' | 'WEP' | 'nopass';
  passwordEnc?: EncryptedBlob;
  pinEnc?: EncryptedBlob;
  secretNotesEnc?: EncryptedBlob;
  createdAt: string;
  updatedAt: string;
}

export interface StoredVaultFile {
  version: 1;
  kdf: 'scrypt';
  salt: string; // hex 32 bytes
  n: number;
  r: number;
  p: number;
  verifier: EncryptedBlob;
  entries: StoredVaultEntry[];
}

interface UnlockedSession {
  key: Buffer;
  userId: string;
  expiresAt: number;
}

const VERIFIER_PLAINTEXT = 'home-deck-vault-v1';
const UNLOCK_TTL_MS = 10 * 60 * 1000; // 10 minutes inactivity timeout
const UNLOCK_WINDOW_MS = 15 * 60 * 1000; // 15 minutes rate-limit window
const UNLOCK_MAX_FAILURES = 6;
const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const KEY_LEN = 32;

const VALID_CATEGORIES = new Set<VaultAccountCategory>([
  'Router / Gateway',
  'Switch / AP',
  'Wi-Fi',
  'Inverter / FV',
  'Pompa di calore / Caldaia',
  'Domotica / Hub',
  'Allarme / Telecamere',
  'Account cloud / App',
  'Altro',
]);

function hashToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

function deriveKey(masterPassword: string, saltHex: string, n = SCRYPT_N, r = SCRYPT_R, p = SCRYPT_P): Buffer {
  const salt = Buffer.from(saltHex, 'hex');
  return crypto.scryptSync(masterPassword, salt, KEY_LEN, { N: n, r, p, maxmem: 64 * 1024 * 1024 });
}

function encryptText(key: Buffer, plaintext: string): EncryptedBlob {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf-8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    iv: iv.toString('hex'),
    tag: tag.toString('hex'),
    ciphertext: encrypted.toString('hex'),
  };
}

function decryptText(key: Buffer, blob: EncryptedBlob): string {
  const iv = Buffer.from(blob.iv, 'hex');
  const tag = Buffer.from(blob.tag, 'hex');
  const ciphertext = Buffer.from(blob.ciphertext, 'hex');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return decrypted.toString('utf-8');
}

function isEncryptedBlob(val: unknown): val is EncryptedBlob {
  if (!val || typeof val !== 'object') return false;
  const o = val as Record<string, unknown>;
  return (
    typeof o.iv === 'string' &&
    /^[a-f0-9]{24}$/i.test(o.iv) &&
    typeof o.tag === 'string' &&
    /^[a-f0-9]{32}$/i.test(o.tag) &&
    typeof o.ciphertext === 'string' &&
    /^[a-f0-9]*$/i.test(o.ciphertext)
  );
}

export function isValidStoredVaultFile(raw: unknown): raw is StoredVaultFile {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  const o = raw as Record<string, unknown>;
  if (o.version !== 1 || o.kdf !== 'scrypt') return false;
  if (typeof o.salt !== 'string' || !/^[a-f0-9]{64}$/i.test(o.salt)) return false;
  if (typeof o.n !== 'number' || typeof o.r !== 'number' || typeof o.p !== 'number') return false;
  if (!isEncryptedBlob(o.verifier)) return false;
  if (!Array.isArray(o.entries)) return false;
  for (const e of o.entries) {
    if (!e || typeof e !== 'object') return false;
    const item = e as Record<string, unknown>;
    if (typeof item.id !== 'string' || !item.id) return false;
    if (typeof item.title !== 'string' || !item.title) return false;
    if (typeof item.category !== 'string' || !VALID_CATEGORIES.has(item.category as VaultAccountCategory)) return false;
    if (item.passwordEnc !== undefined && !isEncryptedBlob(item.passwordEnc)) return false;
    if (item.pinEnc !== undefined && !isEncryptedBlob(item.pinEnc)) return false;
    if (item.secretNotesEnc !== undefined && !isEncryptedBlob(item.secretNotesEnc)) return false;
  }
  return true;
}

export class VaultStore {
  private readonly filePath: string;
  private readonly dataDir: string;
  private data: StoredVaultFile | null = null;
  private unlocked = new Map<string, UnlockedSession>();
  private unlockFailures = new Map<string, { count: number; resetAt: number }>();

  constructor(dataDir: string) {
    this.dataDir = dataDir;
    this.filePath = path.join(dataDir, 'vault.json');
    this.load();
  }

  private ensureDir(): void {
    fs.mkdirSync(this.dataDir, { recursive: true });
  }

  private save(): void {
    if (!this.data) return;
    this.ensureDir();
    const tmp = `${this.filePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2), { encoding: 'utf-8', mode: 0o600 });
    fs.renameSync(tmp, this.filePath);
    try {
      fs.chmodSync(this.filePath, 0o600);
    } catch {
      // ignore on filesystems without POSIX perms
    }
  }

  private load(): void {
    this.ensureDir();
    if (!fs.existsSync(this.filePath)) {
      this.data = null;
      return;
    }
    try {
      const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf-8'));
      this.data = isValidStoredVaultFile(parsed) ? parsed : null;
    } catch {
      this.data = null;
    }
  }

  reload(): void {
    this.lockAllSessions();
    this.load();
  }

  replaceFromBackup(parsed: StoredVaultFile): void {
    if (!isValidStoredVaultFile(parsed)) {
      throw new Error('File vault.json nel backup non valido o corrotto.');
    }
    this.lockAllSessions();
    this.data = parsed;
    this.save();
  }

  getFileSizeBytes(): { exists: boolean; sizeBytes: number } {
    if (!fs.existsSync(this.filePath)) return { exists: false, sizeBytes: 0 };
    try {
      return { exists: true, sizeBytes: fs.statSync(this.filePath).size };
    } catch {
      return { exists: false, sizeBytes: 0 };
    }
  }

  isInitialized(): boolean {
    return this.data !== null;
  }

  private pruneExpired(): void {
    const now = Date.now();
    for (const [hash, rec] of this.unlocked.entries()) {
      if (rec.expiresAt <= now) {
        rec.key.fill(0);
        this.unlocked.delete(hash);
      }
    }
  }

  lockSession(rawToken: string): void {
    const hash = hashToken(rawToken);
    const rec = this.unlocked.get(hash);
    if (rec) {
      rec.key.fill(0);
      this.unlocked.delete(hash);
    }
  }

  lockUserSessions(userId: string): void {
    for (const [hash, rec] of this.unlocked.entries()) {
      if (rec.userId === userId) {
        rec.key.fill(0);
        this.unlocked.delete(hash);
      }
    }
  }

  lockAllSessions(): void {
    for (const rec of this.unlocked.values()) {
      rec.key.fill(0);
    }
    this.unlocked.clear();
  }

  isUnlockRateLimited(ipKey: string): boolean {
    const now = Date.now();
    const rec = this.unlockFailures.get(ipKey);
    if (!rec || rec.resetAt <= now) return false;
    return rec.count >= UNLOCK_MAX_FAILURES;
  }

  recordUnlockFailure(ipKey: string): void {
    const now = Date.now();
    const rec = this.unlockFailures.get(ipKey);
    if (!rec || rec.resetAt <= now) {
      this.unlockFailures.set(ipKey, { count: 1, resetAt: now + UNLOCK_WINDOW_MS });
      return;
    }
    rec.count += 1;
  }

  clearUnlockFailures(ipKey: string): void {
    this.unlockFailures.delete(ipKey);
  }

  private getSessionKey(rawToken: string, userId: string): { key: Buffer; expiresAt: number } | null {
    this.pruneExpired();
    const hash = hashToken(rawToken);
    const rec = this.unlocked.get(hash);
    if (!rec || rec.userId !== userId) return null;
    // Slide inactivity expiry forward on active use
    rec.expiresAt = Date.now() + UNLOCK_TTL_MS;
    return { key: rec.key, expiresAt: rec.expiresAt };
  }

  getUnlockExpiry(rawToken: string, userId: string): number | null {
    this.pruneExpired();
    const rec = this.unlocked.get(hashToken(rawToken));
    if (!rec || rec.userId !== userId) return null;
    return rec.expiresAt;
  }

  initialize(masterPassword: string, rawToken: string, userId: string): number {
    if (this.data !== null) {
      throw new Error('La cassaforte è già stata configurata.');
    }
    if (masterPassword.length < 10) {
      throw new Error('La Master Password deve avere almeno 10 caratteri.');
    }
    const salt = crypto.randomBytes(32).toString('hex');
    const key = deriveKey(masterPassword, salt, SCRYPT_N, SCRYPT_R, SCRYPT_P);
    const verifier = encryptText(key, VERIFIER_PLAINTEXT);
    this.data = {
      version: 1,
      kdf: 'scrypt',
      salt,
      n: SCRYPT_N,
      r: SCRYPT_R,
      p: SCRYPT_P,
      verifier,
      entries: [],
    };
    this.save();

    const expiresAt = Date.now() + UNLOCK_TTL_MS;
    this.unlocked.set(hashToken(rawToken), { key, userId, expiresAt });
    return expiresAt;
  }

  unlock(masterPassword: string, rawToken: string, userId: string): number {
    if (!this.data) {
      throw new Error('Configura prima la Master Password della cassaforte.');
    }
    const candidateKey = deriveKey(masterPassword, this.data.salt, this.data.n, this.data.r, this.data.p);
    let ok = false;
    try {
      const check = decryptText(candidateKey, this.data.verifier);
      const a = Buffer.from(check, 'utf-8');
      const b = Buffer.from(VERIFIER_PLAINTEXT, 'utf-8');
      ok = a.length === b.length && crypto.timingSafeEqual(a, b);
    } catch {
      ok = false;
    }
    if (!ok) {
      candidateKey.fill(0);
      throw new Error('Master Password non corretta.');
    }
    // Replace any previous key for this session safely
    this.lockSession(rawToken);
    const expiresAt = Date.now() + UNLOCK_TTL_MS;
    this.unlocked.set(hashToken(rawToken), { key: candidateKey, userId, expiresAt });
    return expiresAt;
  }

  changeMasterPassword(currentPassword: string, newPassword: string, rawToken: string, userId: string): number {
    if (!this.data) {
      throw new Error('Cassaforte non inizializzata.');
    }
    if (newPassword.length < 10) {
      throw new Error('La nuova Master Password deve avere almeno 10 caratteri.');
    }
    const oldKey = deriveKey(currentPassword, this.data.salt, this.data.n, this.data.r, this.data.p);
    try {
      const check = decryptText(oldKey, this.data.verifier);
      if (check !== VERIFIER_PLAINTEXT) {
        throw new Error('Master Password attuale non corretta.');
      }

      const newSalt = crypto.randomBytes(32).toString('hex');
      const newKey = deriveKey(newPassword, newSalt, SCRYPT_N, SCRYPT_R, SCRYPT_P);

      const reencryptedEntries: StoredVaultEntry[] = this.data.entries.map((entry) => {
        const next: StoredVaultEntry = { ...entry };
        if (entry.passwordEnc) {
          next.passwordEnc = encryptText(newKey, decryptText(oldKey, entry.passwordEnc));
        }
        if (entry.pinEnc) {
          next.pinEnc = encryptText(newKey, decryptText(oldKey, entry.pinEnc));
        }
        if (entry.secretNotesEnc) {
          next.secretNotesEnc = encryptText(newKey, decryptText(oldKey, entry.secretNotesEnc));
        }
        return next;
      });

      this.data = {
        version: 1,
        kdf: 'scrypt',
        salt: newSalt,
        n: SCRYPT_N,
        r: SCRYPT_R,
        p: SCRYPT_P,
        verifier: encryptText(newKey, VERIFIER_PLAINTEXT),
        entries: reencryptedEntries,
      };
      this.save();

      // Lock all other sessions and keep only this session unlocked with the new key
      this.lockAllSessions();
      const expiresAt = Date.now() + UNLOCK_TTL_MS;
      this.unlocked.set(hashToken(rawToken), { key: newKey, userId, expiresAt });
      return expiresAt;
    } catch {
      throw new Error('Master Password attuale non corretta.');
    } finally {
      oldKey.fill(0);
    }
  }

  private toPublic(entry: StoredVaultEntry): VaultEntryPublic {
    return {
      id: entry.id,
      title: entry.title,
      category: entry.category,
      systemId: entry.systemId,
      roomId: entry.roomId,
      hostOrUrl: entry.hostOrUrl,
      username: entry.username,
      ssid: entry.ssid,
      wifiSecurity: entry.wifiSecurity,
      hasPassword: Boolean(entry.passwordEnc),
      hasPin: Boolean(entry.pinEnc),
      hasSecretNotes: Boolean(entry.secretNotesEnc),
      createdAt: entry.createdAt,
      updatedAt: entry.updatedAt,
    };
  }

  listPublicEntries(): VaultEntryPublic[] {
    if (!this.data) return [];
    return this.data.entries.map((e) => this.toPublic(e));
  }

  listLinkedSystemMetadata(systemId?: string): VaultEntryPublic[] {
    if (!this.data) return [];
    return this.data.entries
      .filter((e) => (systemId ? e.systemId === systemId : Boolean(e.systemId)))
      .map((e) => this.toPublic(e));
  }

  createEntry(
    rawToken: string,
    userId: string,
    input: {
      title: string;
      category: VaultAccountCategory;
      systemId?: string;
      roomId?: string;
      hostOrUrl?: string;
      username?: string;
      ssid?: string;
      wifiSecurity?: 'WPA' | 'WEP' | 'nopass';
      password?: string;
      pin?: string;
      secretNotes?: string;
    },
  ): VaultEntryPublic {
    const sess = this.getSessionKey(rawToken, userId);
    if (!this.data || !sess) {
      throw new Error('Sblocca prima la cassaforte con la Master Password.');
    }
    const now = new Date().toISOString();
    const entry: StoredVaultEntry = {
      id: `vlt-${crypto.randomBytes(6).toString('hex')}`,
      title: input.title.trim(),
      category: input.category,
      systemId: input.systemId || undefined,
      roomId: input.roomId || undefined,
      hostOrUrl: input.hostOrUrl?.trim() || undefined,
      username: input.username?.trim() || undefined,
      ssid: input.ssid?.trim() || undefined,
      wifiSecurity: input.category === 'Wi-Fi' ? input.wifiSecurity || 'WPA' : undefined,
      passwordEnc: input.password ? encryptText(sess.key, input.password) : undefined,
      pinEnc: input.pin ? encryptText(sess.key, input.pin) : undefined,
      secretNotesEnc: input.secretNotes ? encryptText(sess.key, input.secretNotes) : undefined,
      createdAt: now,
      updatedAt: now,
    };
    this.data.entries.push(entry);
    this.save();
    return this.toPublic(entry);
  }

  updateEntry(
    rawToken: string,
    userId: string,
    id: string,
    input: {
      title?: string;
      category?: VaultAccountCategory;
      systemId?: string | null;
      roomId?: string | null;
      hostOrUrl?: string | null;
      username?: string | null;
      ssid?: string | null;
      wifiSecurity?: 'WPA' | 'WEP' | 'nopass';
      password?: string;
      clearPassword?: boolean;
      pin?: string;
      clearPin?: boolean;
      secretNotes?: string;
      clearSecretNotes?: boolean;
    },
  ): VaultEntryPublic {
    const sess = this.getSessionKey(rawToken, userId);
    if (!this.data || !sess) {
      throw new Error('Sblocca prima la cassaforte con la Master Password.');
    }
    const idx = this.data.entries.findIndex((e) => e.id === id);
    if (idx === -1) {
      throw new Error('Voce non trovata nella cassaforte.');
    }
    const cur = this.data.entries[idx];
    const nextCategory = input.category ?? cur.category;
    const updated: StoredVaultEntry = {
      ...cur,
      title: input.title !== undefined ? input.title.trim() : cur.title,
      category: nextCategory,
      systemId: input.systemId === null ? undefined : input.systemId ?? cur.systemId,
      roomId: input.roomId === null ? undefined : input.roomId ?? cur.roomId,
      hostOrUrl: input.hostOrUrl === null ? undefined : input.hostOrUrl !== undefined ? input.hostOrUrl.trim() || undefined : cur.hostOrUrl,
      username: input.username === null ? undefined : input.username !== undefined ? input.username.trim() || undefined : cur.username,
      ssid: input.ssid === null ? undefined : input.ssid !== undefined ? input.ssid.trim() || undefined : cur.ssid,
      wifiSecurity: nextCategory === 'Wi-Fi' ? input.wifiSecurity || cur.wifiSecurity || 'WPA' : undefined,
      updatedAt: new Date().toISOString(),
    };
    if (input.clearPassword) {
      updated.passwordEnc = undefined;
    } else if (input.password !== undefined && input.password !== '') {
      updated.passwordEnc = encryptText(sess.key, input.password);
    }
    if (input.clearPin) {
      updated.pinEnc = undefined;
    } else if (input.pin !== undefined && input.pin !== '') {
      updated.pinEnc = encryptText(sess.key, input.pin);
    }
    if (input.clearSecretNotes) {
      updated.secretNotesEnc = undefined;
    } else if (input.secretNotes !== undefined && input.secretNotes !== '') {
      updated.secretNotesEnc = encryptText(sess.key, input.secretNotes);
    }
    this.data.entries[idx] = updated;
    this.save();
    return this.toPublic(updated);
  }

  revealEntry(rawToken: string, userId: string, id: string): { entry: VaultEntryPublic; secrets: VaultSecretPayload; expiresAt: number } {
    const sess = this.getSessionKey(rawToken, userId);
    if (!this.data || !sess) {
      throw new Error('Cassaforte bloccata. Inserisci la Master Password.');
    }
    const entry = this.data.entries.find((e) => e.id === id);
    if (!entry) {
      throw new Error('Voce non trovata nella cassaforte.');
    }
    const secrets: VaultSecretPayload = {};
    if (entry.passwordEnc) secrets.password = decryptText(sess.key, entry.passwordEnc);
    if (entry.pinEnc) secrets.pin = decryptText(sess.key, entry.pinEnc);
    if (entry.secretNotesEnc) secrets.secretNotes = decryptText(sess.key, entry.secretNotesEnc);
    return { entry: this.toPublic(entry), secrets, expiresAt: sess.expiresAt };
  }

  deleteEntry(rawToken: string, userId: string, id: string): void {
    const sess = this.getSessionKey(rawToken, userId);
    if (!this.data || !sess) {
      throw new Error('Sblocca prima la cassaforte con la Master Password.');
    }
    const before = this.data.entries.length;
    this.data.entries = this.data.entries.filter((e) => e.id !== id);
    if (this.data.entries.length === before) {
      throw new Error('Voce non trovata nella cassaforte.');
    }
    this.save();
  }

  clearSystemReferences(systemId: string): void {
    if (!this.data) return;
    let changed = false;
    this.data.entries = this.data.entries.map((e) => {
      if (e.systemId === systemId) {
        changed = true;
        return { ...e, systemId: undefined };
      }
      return e;
    });
    if (changed) this.save();
  }

  clearRoomReferences(roomId: string): void {
    if (!this.data) return;
    let changed = false;
    this.data.entries = this.data.entries.map((e) => {
      if (e.roomId === roomId) {
        changed = true;
        return { ...e, roomId: undefined };
      }
      return e;
    });
    if (changed) this.save();
  }
}
