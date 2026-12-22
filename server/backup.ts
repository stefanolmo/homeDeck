import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import type { DimoraDatabase } from '../src/types.ts';

export const BACKUP_FORMAT_VERSION = 1;
export const MAX_BACKUP_UPLOAD_BYTES = 200 * 1024 * 1024; // 200 MB compressed
export const MAX_BACKUP_EXTRACTED_BYTES = 512 * 1024 * 1024; // 512 MB uncompressed
export const MAX_BACKUP_FILES = 2000;
export const MAX_BACKUP_JSON_BYTES = 25 * 1024 * 1024; // 25 MB per JSON file
export const MAX_BACKUP_SINGLE_UPLOAD_BYTES = 25 * 1024 * 1024; // 25 MB per asset

const ALLOWED_UPLOAD_EXTS = new Set(['.pdf', '.jpg', '.jpeg', '.png', '.webp', '.gif']);
const ALLOWED_ROOT_JSON_FILES = new Set(['manifest.json', 'db.json', 'users.json', 'notifications.json', 'vault.json']);

export interface BackupManifest {
  app: 'home-deck';
  formatVersion: number;
  createdAt: string;
  includes: {
    db: boolean;
    users: boolean;
    notifications: boolean;
    vault: boolean;
    uploadsCount: number;
  };
}

export interface ExtractedBackup {
  manifest: BackupManifest | null;
  dbRaw: Buffer;
  usersRaw: Buffer | null;
  notificationsRaw: Buffer | null;
  vaultRaw: Buffer | null;
  uploads: Array<{ fileName: string; data: Buffer }>;
}

function writeOctal(buf: Buffer, offset: number, length: number, value: number): void {
  const safeVal = Math.max(0, Math.floor(value));
  const str = safeVal.toString(8).padStart(length - 1, '0');
  buf.write(str.slice(-(length - 1)), offset, length - 1, 'ascii');
  buf[offset + length - 1] = 0;
}

function readOctal(buf: Buffer, offset: number, length: number): number {
  const slice = buf.subarray(offset, offset + length).toString('ascii').replace(/\0.*$/, '').trim();
  if (!slice) return 0;
  if (!/^[0-7]+$/.test(slice)) {
    throw new Error('Intestazione archivio tar non valida.');
  }
  return parseInt(slice, 8);
}

function readNullTermString(buf: Buffer, offset: number, length: number): string {
  const slice = buf.subarray(offset, offset + length);
  const nullIdx = slice.indexOf(0);
  const trimmed = nullIdx === -1 ? slice : slice.subarray(0, nullIdx);
  return trimmed.toString('utf-8');
}

function buildTarHeader(entryName: string, size: number, mode: number, mtimeSec: number): Buffer {
  const header = Buffer.alloc(512, 0);
  const nameBuf = Buffer.from(entryName, 'utf-8');
  if (nameBuf.length > 100) {
    throw new Error(`Nome file troppo lungo per l’archivio: ${entryName}`);
  }
  nameBuf.copy(header, 0);
  writeOctal(header, 100, 8, mode);
  writeOctal(header, 108, 8, 0); // uid
  writeOctal(header, 116, 8, 0); // gid
  writeOctal(header, 124, 12, size);
  writeOctal(header, 136, 12, mtimeSec);
  header.fill(0x20, 148, 156); // checksum placeholder spaces
  header[156] = 0x30; // '0' regular file
  header.write('ustar\0', 257, 6, 'ascii');
  header.write('00', 263, 2, 'ascii');

  let checksum = 0;
  for (let i = 0; i < 512; i += 1) {
    checksum += header[i];
  }
  const chkStr = checksum.toString(8).padStart(6, '0');
  header.write(chkStr, 148, 6, 'ascii');
  header[154] = 0;
  header[155] = 0x20;
  return header;
}

function appendTarEntry(chunks: Buffer[], entryName: string, data: Buffer, mode: number, mtimeSec: number): void {
  chunks.push(buildTarHeader(entryName, data.length, mode, mtimeSec));
  chunks.push(data);
  const remainder = data.length % 512;
  if (remainder !== 0) {
    chunks.push(Buffer.alloc(512 - remainder, 0));
  }
}

export function createFullBackupArchive(params: {
  dataDir: string;
  uploadsDir: string;
  db: DimoraDatabase;
}): { buffer: Buffer; manifest: BackupManifest } {
  const { dataDir, uploadsDir, db } = params;
  const chunks: Buffer[] = [];
  const nowSec = Math.floor(Date.now() / 1000);

  const usersPath = path.join(dataDir, 'users.json');
  const notificationsPath = path.join(dataDir, 'notifications.json');
  const vaultPath = path.join(dataDir, 'vault.json');
  const hasUsers = fs.existsSync(usersPath);
  const hasNotifications = fs.existsSync(notificationsPath);
  const hasVault = fs.existsSync(vaultPath);

  const uploadEntries: Array<{ fileName: string; fullPath: string }> = [];
  if (fs.existsSync(uploadsDir)) {
    for (const entry of fs.readdirSync(uploadsDir)) {
      if (!entry || entry.startsWith('.') || entry.includes('\0')) continue;
      const base = path.basename(entry);
      if (base !== entry) continue;
      const ext = path.extname(base).toLowerCase();
      if (!ALLOWED_UPLOAD_EXTS.has(ext)) continue;
      const fullPath = path.resolve(uploadsDir, base);
      if (!fullPath.startsWith(uploadsDir + path.sep)) continue;
      try {
        const stat = fs.lstatSync(fullPath);
        if (stat.isFile()) {
          uploadEntries.push({ fileName: base, fullPath });
        }
      } catch {
        // skip vanished files
      }
    }
  }
  uploadEntries.sort((a, b) => a.fileName.localeCompare(b.fileName));

  const manifest: BackupManifest = {
    app: 'home-deck',
    formatVersion: BACKUP_FORMAT_VERSION,
    createdAt: new Date().toISOString(),
    includes: {
      db: true,
      users: hasUsers,
      notifications: hasNotifications,
      vault: hasVault,
      uploadsCount: uploadEntries.length,
    },
  };

  appendTarEntry(chunks, 'manifest.json', Buffer.from(JSON.stringify(manifest, null, 2), 'utf-8'), 0o600, nowSec);
  appendTarEntry(chunks, 'db.json', Buffer.from(JSON.stringify(db, null, 2), 'utf-8'), 0o600, nowSec);

  if (hasUsers) {
    const usersBuf = fs.readFileSync(usersPath);
    appendTarEntry(chunks, 'users.json', usersBuf, 0o600, nowSec);
  }
  if (hasNotifications) {
    const notifBuf = fs.readFileSync(notificationsPath);
    appendTarEntry(chunks, 'notifications.json', notifBuf, 0o600, nowSec);
  }
  if (hasVault) {
    const vaultBuf = fs.readFileSync(vaultPath);
    appendTarEntry(chunks, 'vault.json', vaultBuf, 0o600, nowSec);
  }

  for (const item of uploadEntries) {
    const fileBuf = fs.readFileSync(item.fullPath);
    const stat = fs.statSync(item.fullPath);
    const mtime = Math.floor(stat.mtimeMs / 1000) || nowSec;
    appendTarEntry(chunks, `uploads/${item.fileName}`, fileBuf, 0o644, mtime);
  }

  // Two 512-byte zero blocks terminate a tar archive
  chunks.push(Buffer.alloc(1024, 0));

  const tarBuffer = Buffer.concat(chunks);
  const gzBuffer = zlib.gzipSync(tarBuffer, { level: 6 });
  return { buffer: gzBuffer, manifest };
}

function normalizeArchivePath(rawName: string, prefix: string): string {
  const combined = prefix ? `${prefix}/${rawName}` : rawName;
  const withSlashes = combined.replace(/\\/g, '/').replace(/^(\.\/)+/, '').replace(/\/+/g, '/');
  return withSlashes.replace(/\/$/, '');
}

function isZeroBlock(buf: Buffer, offset: number): boolean {
  for (let i = 0; i < 512; i += 1) {
    if (buf[offset + i] !== 0) return false;
  }
  return true;
}

export function extractAndValidateBackupArchive(gzBuffer: Buffer): ExtractedBackup {
  if (!gzBuffer || gzBuffer.length < 18) {
    throw new Error('File di backup vuoto o non valido.');
  }
  // Verify gzip magic header (1f 8b)
  if (gzBuffer[0] !== 0x1f || gzBuffer[1] !== 0x8b) {
    throw new Error('Formato non supportato: carica un archivio .tar.gz esportato da Home Deck.');
  }

  let tarBuf: Buffer;
  try {
    tarBuf = zlib.gunzipSync(gzBuffer, { maxOutputLength: MAX_BACKUP_EXTRACTED_BYTES });
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (/maxOutputLength/i.test(msg)) {
      throw new Error('Archivio di backup troppo grande dopo la decompressione (limite 512 MB).');
    }
    throw new Error('Archivio .tar.gz danneggiato o non leggibile.');
  }

  if (tarBuf.length < 1024 || tarBuf.length % 512 !== 0) {
    throw new Error('Struttura archivio tar non valida.');
  }

  let manifest: BackupManifest | null = null;
  let dbRaw: Buffer | null = null;
  let usersRaw: Buffer | null = null;
  let notificationsRaw: Buffer | null = null;
  let vaultRaw: Buffer | null = null;
  const uploads: Array<{ fileName: string; data: Buffer }> = [];
  const seenUploads = new Set<string>();

  let fileCount = 0;
  let offset = 0;

  while (offset + 512 <= tarBuf.length) {
    if (isZeroBlock(tarBuf, offset)) {
      break;
    }

    const rawName = readNullTermString(tarBuf, offset, 100);
    const size = readOctal(tarBuf, offset + 124, 12);
    const typeFlagByte = tarBuf[offset + 156];
    const typeFlag = typeFlagByte === 0 ? '0' : String.fromCharCode(typeFlagByte);
    const prefix = readNullTermString(tarBuf, offset + 345, 155);

    const dataStart = offset + 512;
    const paddedSize = Math.ceil(size / 512) * 512;
    const nextOffset = dataStart + paddedSize;

    if (size < 0 || nextOffset > tarBuf.length) {
      throw new Error('Archivio di backup troncato o danneggiato.');
    }

    // Safely skip directories and PAX metadata headers
    if (typeFlag === '5' || typeFlag === 'x' || typeFlag === 'g') {
      offset = nextOffset;
      continue;
    }

    // Reject symlinks, hardlinks, FIFOs, and device nodes
    if (typeFlag !== '0') {
      throw new Error('Archivio non valido: contiene elementi speciali non ammessi.');
    }

    const normalized = normalizeArchivePath(rawName, prefix);
    if (!normalized || normalized.includes('\0')) {
      offset = nextOffset;
      continue;
    }

    // Block absolute paths and path traversal segments
    if (normalized.startsWith('/') || normalized.split('/').some((seg) => seg === '..' || seg === '')) {
      throw new Error('Archivio non valido: rilevato percorso file non sicuro.');
    }

    // Skip macOS metadata artifacts if user repacked on macOS
    const baseName = path.posix.basename(normalized);
    if (baseName.startsWith('._') || baseName === '.DS_Store') {
      offset = nextOffset;
      continue;
    }

    fileCount += 1;
    if (fileCount > MAX_BACKUP_FILES) {
      throw new Error(`Archivio non valido: supera il limite di ${MAX_BACKUP_FILES} file.`);
    }

    const fileData = Buffer.from(tarBuf.subarray(dataStart, dataStart + size));

    if (ALLOWED_ROOT_JSON_FILES.has(normalized)) {
      if (size > MAX_BACKUP_JSON_BYTES) {
        throw new Error(`File ${normalized} troppo grande nell’archivio di backup.`);
      }
      if (normalized === 'manifest.json') {
        try {
          const parsed = JSON.parse(fileData.toString('utf-8')) as BackupManifest;
          if (!parsed || parsed.app !== 'home-deck') {
            throw new Error('Manifest non riconosciuto');
          }
          manifest = parsed;
        } catch {
          throw new Error('File manifest.json del backup non valido.');
        }
      } else if (normalized === 'db.json') {
        dbRaw = fileData;
      } else if (normalized === 'users.json') {
        usersRaw = fileData;
      } else if (normalized === 'notifications.json') {
        notificationsRaw = fileData;
      } else if (normalized === 'vault.json') {
        vaultRaw = fileData;
      } else if (normalized === 'vault.json') {
        vaultRaw = fileData;
      }
    } else if (normalized.startsWith('uploads/')) {
      const rel = normalized.slice('uploads/'.length);
      if (rel.includes('/') || !rel || rel.startsWith('.')) {
        throw new Error('Archivio non valido: struttura cartella uploads non consentita.');
      }
      const ext = path.extname(rel).toLowerCase();
      if (!ALLOWED_UPLOAD_EXTS.has(ext)) {
        throw new Error(`Formato file non supportato nell’archivio: ${rel}`);
      }
      if (size > MAX_BACKUP_SINGLE_UPLOAD_BYTES) {
        throw new Error(`Allegato troppo grande nell’archivio: ${rel}`);
      }
      if (!seenUploads.has(rel)) {
        seenUploads.add(rel);
        uploads.push({ fileName: rel, data: fileData });
      }
    } else if (normalized === 'sessions.json' || normalized === 'password-resets.json') {
      // Silently ignore transient session/reset files if user created a manual tar of /data
    } else {
      throw new Error(`Archivio non valido: file inatteso "${normalized}".`);
    }

    offset = nextOffset;
  }

  if (!dbRaw) {
    throw new Error('Backup non valido: manca il file db.json.');
  }

  return {
    manifest,
    dbRaw,
    usersRaw,
    notificationsRaw,
    vaultRaw,
    uploads,
  };
}
