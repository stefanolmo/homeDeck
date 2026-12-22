import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import multer from 'multer';
import { z } from 'zod';
import { createServer as createViteServer } from 'vite';
import { createSeedDatabase } from './server/seed.ts';
import {
  AuthStore,
  clearAuthCookie,
  extractSessionToken,
  isCookieCsrfSafe,
  setAuthCookie,
  type StoredUser,
} from './server/auth.ts';
import { NotificationStore, buildDigestDetails, type StoredNotificationConfig } from './server/notifications.ts';
import {
  MAX_BACKUP_UPLOAD_BYTES,
  createFullBackupArchive,
  extractAndValidateBackupArchive,
} from './server/backup.ts';
import { VaultStore, isValidStoredVaultFile, type StoredVaultFile } from './server/vault.ts';
import {
  downloadAndSaveCoverImage,
  isLookupRateLimited,
  lookupByBarcode,
  recordLookupRequest,
  searchCatalogByText,
} from './server/catalogLookup.ts';
import type { DimoraDatabase, MaintenanceFrequency, StorageStats } from './src/types.ts';

const notificationInputSchema = z.object({
  enabled: z.boolean().optional(),
  preset: z.enum(['gmail', 'custom']).optional(),
  smtpHost: z
    .string()
    .max(255)
    .refine(
      (v) => v === '' || /^[a-zA-Z0-9.-]+$/.test(v.trim()),
      'Host SMTP non valido',
    )
    .optional(),
  smtpPort: z.number().int().min(1).max(65535).optional(),
  smtpSecure: z.boolean().optional(),
  smtpUser: z
    .string()
    .max(200)
    .refine((v) => v === '' || z.string().email().safeParse(v.trim()).success || /^[a-zA-Z0-9._@+-]+$/.test(v.trim()), 'Mittente non valido')
    .optional(),
  smtpPass: z.string().max(256).optional(),
  clearPassword: z.boolean().optional(),
  senderName: z.string().max(80).optional(),
  recipientUserIds: z.array(z.string().min(1).max(80)).max(50).optional(),
  sendHour: z.number().int().min(0).max(23).optional(),
  includeMaintenance: z.boolean().optional(),
  maintenanceDaysAhead: z.number().int().min(1).max(180).optional(),
  includeWarranties: z.boolean().optional(),
  warrantyDaysAhead: z.number().int().min(1).max(365).optional(),
  includeVehicles: z.boolean().optional(),
  vehicleDaysAhead: z.number().int().min(1).max(365).optional(),
  includeContracts: z.boolean().optional(),
  contractDaysAhead: z.number().int().min(1).max(365).optional(),
});

interface AuthenticatedRequest extends Request {
  authUser?: StoredUser;
  authToken?: string;
}

const PORT = Number(process.env.PORT || 3000);
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(process.cwd(), 'data'));
const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
const DB_PATH = path.join(DATA_DIR, 'db.json');

const ALLOWED_MIME_TO_EXT: Record<string, string> = {
  'application/pdf': '.pdf',
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
};

const MAX_UPLOAD_BYTES = 25 * 1024 * 1024; // 25 MB

function ensureDataDirs(): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

function resolveSafeUploadPath(fileName: string): string | null {
  if (!fileName || fileName.includes('\0')) return null;
  const base = path.basename(fileName);
  if (base !== fileName) return null;
  const resolved = path.resolve(UPLOADS_DIR, base);
  if (!resolved.startsWith(UPLOADS_DIR + path.sep)) return null;
  return resolved;
}

function isSafeClientUrl(value: string | undefined): boolean {
  if (!value) return true;
  if (value.startsWith('/api/files/') || value.startsWith('/src/assets/')) return true;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function loadDatabase(): DimoraDatabase {
  ensureDataDirs();
  if (!fs.existsSync(DB_PATH)) {
    const seed = createSeedDatabase();
    saveDatabase(seed);
    return seed;
  }
  const raw = fs.readFileSync(DB_PATH, 'utf-8');
  const parsed = JSON.parse(raw) as DimoraDatabase;
  if (!Array.isArray(parsed.storageContainers)) {
    parsed.storageContainers = [];
  }
  if (!Array.isArray(parsed.vehicles)) {
    parsed.vehicles = [];
  }
  if (!Array.isArray(parsed.systems)) {
    parsed.systems = [];
  }
  if (!Array.isArray(parsed.contracts)) {
    parsed.contracts = [];
  }
  return parsed;
}

function saveDatabase(db: DimoraDatabase): void {
  ensureDataDirs();
  const tmpPath = `${DB_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(db, null, 2), 'utf-8');
  fs.renameSync(tmpPath, DB_PATH);
}

function getStorageStats(): StorageStats {
  ensureDataDirs();
  const dbSizeBytes = fs.existsSync(DB_PATH) ? fs.statSync(DB_PATH).size : 0;
  let uploadsCount = 0;
  let uploadsSizeBytes = 0;
  for (const entry of fs.readdirSync(UPLOADS_DIR)) {
    const full = path.join(UPLOADS_DIR, entry);
    try {
      const stat = fs.statSync(full);
      if (stat.isFile()) {
        uploadsCount += 1;
        uploadsSizeBytes += stat.size;
      }
    } catch {
      // skip vanished files
    }
  }
  const vaultPath = path.join(DATA_DIR, 'vault.json');
  const vaultExists = fs.existsSync(vaultPath);
  const vaultSizeBytes = vaultExists ? fs.statSync(vaultPath).size : 0;
  return {
    dataDir: DATA_DIR,
    dbSizeBytes,
    uploadsCount,
    uploadsSizeBytes,
    vaultExists,
    vaultSizeBytes,
  };
}

function newId(prefix: string): string {
  return `${prefix}-${crypto.randomBytes(6).toString('hex')}`;
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'inventario';
}

function todayLocalISO(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addMonthsClampedISO(dateStr: string, months: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr);
  if (!match) return todayLocalISO();
  const year = Number(match[1]);
  const monthIdx = Number(match[2]) - 1;
  const day = Number(match[3]);
  const totalMonths = year * 12 + monthIdx + months;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonthIdx = ((totalMonths % 12) + 12) % 12;
  const daysInTargetMonth = new Date(Date.UTC(targetYear, targetMonthIdx + 1, 0)).getUTCDate();
  const clampedDay = Math.min(day, daysInTargetMonth);
  return `${targetYear}-${String(targetMonthIdx + 1).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;
}

function advanceDateByFrequency(dateStr: string, frequency: MaintenanceFrequency): string {
  switch (frequency) {
    case 'mensile':
      return addMonthsClampedISO(dateStr, 1);
    case 'trimestrale':
      return addMonthsClampedISO(dateStr, 3);
    case 'semestrale':
      return addMonthsClampedISO(dateStr, 6);
    case 'annuale':
      return addMonthsClampedISO(dateStr, 12);
    case 'biennale':
      return addMonthsClampedISO(dateStr, 24);
    case 'una-tantum':
    default:
      return /^\d{4}-\d{2}-\d{2}/.test(dateStr) ? dateStr.slice(0, 10) : todayLocalISO();
  }
}

// Validation schemas
const safeUrlSchema = z.string().max(1000).refine(isSafeClientUrl, { message: 'URL non valido' });

const customFieldSchema = z.object({
  id: z.string().min(1).max(80),
  key: z.string().min(1).max(60).regex(/^[a-zA-Z0-9_]+$/),
  label: z.string().min(1).max(80),
  type: z.enum(['text', 'number', 'date', 'select', 'boolean', 'url']),
  unit: z.string().max(20).optional(),
  options: z.array(z.string().max(80)).max(50).optional(),
  required: z.boolean().optional(),
  showInTable: z.boolean().optional(),
});

const roomInputSchema = z.object({
  floorPlanId: z.string().min(1).max(80),
  name: z.string().min(1).max(120),
  type: z.string().min(1).max(80),
  areaSqm: z.number().nonnegative().max(10000).optional(),
  floor: z.string().min(1).max(60),
  pinX: z.number().min(0).max(100).nullable().optional(),
  pinY: z.number().min(0).max(100).nullable().optional(),
  notes: z.string().max(1000).optional(),
});

const collectionInputSchema = z.object({
  name: z.string().min(1).max(120),
  description: z.string().max(500).default(''),
  icon: z.string().min(1).max(40).default('Package'),
  coverImageUrl: safeUrlSchema.optional(),
  fields: z.array(customFieldSchema).max(30),
});

const storageContainerInputSchema = z.object({
  name: z.string().min(1).max(120),
  type: z.enum([
    'Armadio',
    'Libreria',
    'Scaffale',
    'Mensola',
    'Cassettiera',
    'Box / Scatola',
    'Credenza',
    'Ripostiglio',
    'Altro',
  ]),
  roomId: z.string().max(80).optional(),
  parentContainerId: z.string().max(80).optional(),
  imageUrl: safeUrlSchema.optional(),
  dimensions: z.string().max(120).optional(),
  notes: z.string().max(1000).optional(),
});

const itemInputSchema = z.object({
  collectionId: z.string().min(1).max(80),
  name: z.string().min(1).max(180),
  roomId: z.string().max(80).optional(),
  storageContainerId: z.string().max(80).optional(),
  storagePosition: z.string().max(120).optional(),
  quantity: z.number().int().nonnegative().max(1000000).default(1),
  valueEur: z.number().nonnegative().max(10000000).optional(),
  purchaseDate: z.string().max(20).optional(),
  notes: z.string().max(2000).optional(),
  imageUrl: safeUrlSchema.nullable().optional(),
  documentIds: z.array(z.string().max(80)).max(30).optional(),
  fields: z.record(z.string(), z.union([z.string().max(500), z.number(), z.boolean()])).default({}),
});

const assetInputSchema = z.object({
  name: z.string().min(1).max(180),
  category: z.enum(['Elettrodomestico', 'Impianto', 'Climatizzazione', 'Elettronica', 'Laboratorio', 'Esterno']),
  brand: z.string().min(1).max(100),
  model: z.string().min(1).max(120),
  serialNumber: z.string().max(120).optional(),
  roomId: z.string().max(80).optional(),
  purchaseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  warrantyMonths: z.number().int().min(0).max(600),
  purchasePriceEur: z.number().nonnegative().max(10000000).optional(),
  vendor: z.string().max(160).optional(),
  maintainerId: z.string().max(80).optional(),
  documentIds: z.array(z.string().max(80)).max(30).optional(),
  notes: z.string().max(2000).optional(),
});

const taskInputSchema = z.object({
  title: z.string().min(1).max(180),
  description: z.string().max(1000).optional(),
  maintenanceType: z.enum(['ordinaria', 'straordinaria']).optional(),
  frequency: z.enum(['una-tantum', 'mensile', 'trimestrale', 'semestrale', 'annuale', 'biennale']),
  nextDueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  lastCompletedDate: z.string().max(20).optional(),
  systemId: z.string().max(80).nullable().optional(),
  assetId: z.string().max(80).nullable().optional(),
  roomId: z.string().max(80).nullable().optional(),
  maintainerId: z.string().max(80).nullable().optional(),
  estimatedCostEur: z.number().nonnegative().max(1000000).optional(),
  priority: z.enum(['bassa', 'media', 'alta']).default('media'),
});

const maintainerInputSchema = z.object({
  companyName: z.string().min(1).max(160),
  contactName: z.string().max(120).optional(),
  specialty: z.string().min(1).max(100),
  phone: z.string().max(60).optional(),
  email: z.string().max(160).optional(),
  address: z.string().max(240).optional(),
  vatNumber: z.string().max(40).optional(),
  callOutNotes: z.string().max(300).optional(),
  notes: z.string().max(1500).optional(),
});

const settingsInputSchema = z.object({
  houseName: z.string().min(1).max(120),
  address: z.string().max(240).default(''),
  ownerName: z.string().max(240).default(''),
  ownerIds: z.array(z.string().max(80)).max(20).optional(),
  warningDaysAhead: z.number().int().min(7).max(365),
  currency: z.string().min(1).max(10).default('EUR'),
  heroImageUrl: safeUrlSchema.optional(),
});

const authSetupSchema = z.object({
  name: z.string().min(1).max(100),
  lastName: z.string().max(100).optional(),
  email: z.string().email().max(160),
  password: z.string().min(8).max(128),
});

const authLoginSchema = z.object({
  email: z.string().email().max(160),
  password: z.string().min(1).max(128),
});

const authForgotPasswordSchema = z.object({
  email: z.string().email().max(160),
});

const authResetPasswordSchema = z.object({
  token: z.string().trim().regex(/^[a-f0-9]{64}$/i, 'Codice di reset non valido'),
  newPassword: z.string().min(8).max(128),
});

const userCreateSchema = z.object({
  name: z.string().min(1).max(100),
  lastName: z.string().max(100).optional(),
  email: z.string().email().max(160),
  password: z.string().min(8).max(128),
  role: z.enum(['admin', 'member']).default('member'),
});

const userUpdateSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  lastName: z.string().max(100).optional(),
  email: z.string().email().max(160).optional(),
  role: z.enum(['admin', 'member']).optional(),
  password: z.string().min(8).max(128).optional(),
});

const vehicleFuelSchema = z.enum([
  'Benzina',
  'Diesel',
  'Ibrida',
  'Ibrida plug-in',
  'Elettrica',
  'GPL',
  'Metano',
  'Altro',
]);

const vehicleDeadlineCategorySchema = z.enum([
  'Tagliando',
  'Revisione',
  'Assicurazione',
  'Bollo',
  'Pneumatici',
  'Cinghia / Distribuzione',
  'Batteria',
  'Altro',
]);

const vehicleDeadlineInputSchema = z.object({
  category: vehicleDeadlineCategorySchema,
  title: z.string().min(1).max(160),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal('')),
  dueKm: z.number().int().nonnegative().max(2000000).optional(),
  frequencyMonths: z.number().int().min(0).max(120).optional(),
  lastDoneDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal('')),
  costEur: z.number().nonnegative().max(1000000).optional(),
  provider: z.string().max(160).optional(),
  policyNumber: z.string().max(100).optional(),
  notes: z.string().max(1500).optional(),
});

const vehicleLogInputSchema = z.object({
  category: vehicleDeadlineCategorySchema,
  title: z.string().min(1).max(160),
  completedDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  odometerKm: z.number().int().nonnegative().max(2000000).optional(),
  costEur: z.number().nonnegative().max(1000000).optional(),
  provider: z.string().max(160).optional(),
  notes: z.string().max(1500).optional(),
});

const vehicleInputSchema = z.object({
  name: z.string().max(120).optional(),
  brand: z.string().min(1).max(80),
  model: z.string().min(1).max(100),
  plate: z.string().min(1).max(24),
  year: z.number().int().min(1900).max(2100).optional(),
  fuel: vehicleFuelSchema.optional(),
  color: z.string().max(60).optional(),
  vin: z.string().max(60).optional(),
  odometerKm: z.number().int().nonnegative().max(2000000).optional(),
  purchaseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal('')),
  ownerUserId: z.string().max(80).optional(),
  ownerName: z.string().max(140).optional(),
  notes: z.string().max(2000).optional(),
  initialInsuranceExpiryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal('')),
  initialInsuranceProvider: z.string().max(160).optional(),
  initialInsurancePolicyNumber: z.string().max(100).optional(),
  initialRevisionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal('')),
  initialServiceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal('')),
  initialTaxDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal('')),
});

const homeSystemTypeSchema = z.enum([
  'Elettrico',
  'Idraulico',
  'Pavimento radiante',
  'Fotovoltaico',
  'Riscaldamento / Clima',
  'Rete e domotica',
  'Sicurezza / Allarme',
  'Altro',
]);

const homeSystemMapRowInputSchema = z.object({
  code: z.string().max(40).optional(),
  label: z.string().min(1).max(160),
  roomId: z.string().max(80).optional(),
  zone: z.string().max(120).optional(),
  spec: z.string().max(180).optional(),
  notes: z.string().max(1000).optional(),
});

const homeSystemInputSchema = z.object({
  name: z.string().min(1).max(140),
  type: homeSystemTypeSchema,
  summary: z.string().max(600).optional(),
  installDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal('')),
  installerId: z.string().max(80).optional(),
  roomIds: z.array(z.string().max(80)).max(40).optional(),
  assetIds: z.array(z.string().max(80)).max(60).optional(),
  documentIds: z.array(z.string().max(80)).max(60).optional(),
  emergencyInfo: z.string().max(2000).optional(),
  keySpecs: z.record(z.string().max(80), z.string().max(300)).optional(),
  notes: z.string().max(3000).optional(),
});

const contractCategorySchema = z.enum([
  'Luce',
  'Gas',
  'Acqua',
  'Internet / Fibra',
  'Assicurazione casa',
  'Mutuo / Finanziamento',
  'Tasse',
  'Condominio',
  'Abbonamento casa',
  'Altro',
]);

const contractFrequencySchema = z.enum([
  'mensile',
  'bimestrale',
  'trimestrale',
  'semestrale',
  'annuale',
  'una-tantum',
]);

const contractStatusSchema = z.enum(['attivo', 'sospeso', 'cessato']);

const contractPortalUrlSchema = z
  .string()
  .max(500)
  .refine((v) => {
    if (!v) return true;
    try {
      const parsed = new URL(v);
      return parsed.protocol === 'https:' || parsed.protocol === 'http:';
    } catch {
      return false;
    }
  }, 'URL portale non valido (usa https:// o http://)');

const contractInputSchema = z.object({
  name: z.string().min(1).max(140),
  category: contractCategorySchema,
  provider: z.string().min(1).max(140),
  planName: z.string().max(140).optional(),
  contractCode: z.string().max(120).optional(),
  meterCode: z.string().max(120).optional(),
  ownerUserId: z.string().max(80).optional(),
  ownerName: z.string().max(120).optional(),
  status: contractStatusSchema.optional(),
  amountEur: z.number().nonnegative().max(1000000).optional(),
  frequency: contractFrequencySchema,
  paymentMethod: z.string().max(120).optional(),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal('')),
  nextDueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal('')),
  renewalDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal('')),
  noticeDays: z.number().int().min(0).max(365).optional(),
  supportPhone: z.string().max(60).optional(),
  supportEmail: z.string().email().max(160).optional().or(z.literal('')),
  portalUrl: contractPortalUrlSchema.optional().or(z.literal('')),
  documentIds: z.array(z.string().max(80)).max(60).optional(),
  notes: z.string().max(3000).optional(),
});

const contractPaymentInputSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  amountEur: z.number().nonnegative().max(1000000),
  reference: z.string().max(120).optional(),
  notes: z.string().max(1000).optional(),
  advanceNextDueDate: z.boolean().optional(),
});

const backupDatabaseSchema = z.object({
  version: z.number().int().min(1),
  settings: settingsInputSchema,
  floorPlans: z.array(z.any()),
  rooms: z.array(z.any()),
  storageContainers: z.array(z.any()).optional(),
  collections: z.array(z.any()),
  items: z.array(z.any()),
  assets: z.array(z.any()),
  maintenanceTasks: z.array(z.any()),
  maintenanceLogs: z.array(z.any()),
  maintainers: z.array(z.any()),
  documents: z.array(z.any()),
  vehicles: z.array(z.any()).optional(),
  systems: z.array(z.any()).optional(),
  contracts: z.array(z.any()).optional(),
});

const backupUsersSchema = z
  .array(
    z.object({
      id: z.string().min(1).max(80),
      name: z.string().min(1).max(100),
      lastName: z.string().max(100).optional(),
      email: z.string().email().max(160),
      role: z.enum(['admin', 'member']),
      passwordHash: z.string().regex(/^scrypt\$[a-f0-9]+\$[a-f0-9]+$/i),
      createdAt: z.string().min(1).max(80),
    }),
  )
  .min(1);

const uploadBackup = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_BACKUP_UPLOAD_BYTES },
  fileFilter: (_req, file, cb) => {
    const lower = (file.originalname || '').toLowerCase();
    const okExt = lower.endsWith('.tar.gz') || lower.endsWith('.tgz') || lower.endsWith('.gz');
    if (!okExt) {
      cb(new Error('Carica un file archivio completo (.tar.gz) esportato da Home Deck.'));
      return;
    }
    cb(null, true);
  },
});

// Configure multer disk storage with UUID names & MIME allowlist
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    ensureDataDirs();
    cb(null, UPLOADS_DIR);
  },
  filename: (_req, file, cb) => {
    const ext = ALLOWED_MIME_TO_EXT[file.mimetype] || '.bin';
    cb(null, `${crypto.randomUUID()}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: MAX_UPLOAD_BYTES },
  fileFilter: (_req, file, cb) => {
    if (!Object.prototype.hasOwnProperty.call(ALLOWED_MIME_TO_EXT, file.mimetype)) {
      cb(new Error('Formato file non supportato. Carica PDF, JPG, PNG, WebP o GIF.'));
      return;
    }
    cb(null, true);
  },
});

const IMAGE_ONLY_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

const uploadImage = multer({
  storage,
  limits: { fileSize: 15 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (!IMAGE_ONLY_MIMES.has(file.mimetype)) {
      cb(new Error('Formato immagine non supportato. Carica JPG, PNG, WebP o GIF.'));
      return;
    }
    cb(null, true);
  },
});

function sanitizeDisplayFilename(name: string): string {
  return path.basename(name).replace(/[\r\n"]/g, '_').slice(0, 140) || 'documento';
}

function extractUploadedFileName(url?: string): string | null {
  if (!url || !url.startsWith('/api/files/')) return null;
  try {
    return decodeURIComponent(url.replace('/api/files/', '').split('?')[0]);
  } catch {
    return null;
  }
}

// Helper for checking floor plan, hero, and collection cover references cleanly
function isFileStillReferenced(db: DimoraDatabase, fileName: string): boolean {
  const targetUrl = `/api/files/${encodeURIComponent(fileName)}`;
  if (db.documents.some((d) => d.fileName === fileName)) return true;
  if (db.floorPlans.some((p) => p.isUploadedFile && p.imageUrl === targetUrl)) return true;
  if (db.collections.some((c) => c.coverImageUrl === targetUrl)) return true;
  if (db.items.some((i) => i.imageUrl === targetUrl)) return true;
  if (db.storageContainers.some((s) => s.imageUrl === targetUrl)) return true;
  if (db.vehicles.some((v) => v.imageUrl === targetUrl)) return true;
  if (db.systems.some((sys) => (sys.photos || []).some((p) => p.imageUrl === targetUrl))) return true;
  if (db.settings.heroImageUrl === targetUrl) return true;
  return false;
}

function cleanupOrphanFile(db: DimoraDatabase, fileName: string): void {
  if (!fileName || isFileStillReferenced(db, fileName)) return;
  const safePath = resolveSafeUploadPath(fileName);
  if (safePath && fs.existsSync(safePath)) {
    fs.unlinkSync(safePath);
  }
}

async function startServer() {
  ensureDataDirs();
  let db = loadDatabase();
  const authStore = new AuthStore(DATA_DIR);
  const notificationStore = new NotificationStore(DATA_DIR);
  const vaultStore = new VaultStore(DATA_DIR);

  function formatUserFullName(user?: { name: string; lastName?: string }): string {
    if (!user) return '';
    return [user.name, user.lastName].filter(Boolean).join(' ').trim();
  }

  function syncOwnerNamesFromIds(): void {
    if (Array.isArray(db.settings.ownerIds)) {
      const validIds = db.settings.ownerIds.filter((id) => Boolean(authStore.findById(id)));
      db.settings.ownerIds = validIds;
      if (validIds.length > 0) {
        db.settings.ownerName = validIds
          .map((id) => formatUserFullName(authStore.findById(id)))
          .filter(Boolean)
          .join(', ');
      }
    }
    if (Array.isArray(db.vehicles)) {
      db.vehicles = db.vehicles.map((v) => {
        if (!v.ownerUserId) return v;
        const found = authStore.findById(v.ownerUserId);
        if (!found) return { ...v, ownerUserId: undefined };
        return { ...v, ownerName: formatUserFullName(found) };
      });
    }
    if (Array.isArray(db.contracts)) {
      db.contracts = db.contracts.map((c) => {
        if (!c.ownerUserId) return c;
        const found = authStore.findById(c.ownerUserId);
        if (!found) return { ...c, ownerUserId: undefined };
        return { ...c, ownerName: formatUserFullName(found) };
      });
    }
  }

  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(express.json({ limit: '10mb' }));

  // Basic security headers for all responses
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // Public Healthcheck for Docker & TrueNAS SCALE (minimal output, no internal paths)
  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      app: 'home-deck',
      timestamp: new Date().toISOString(),
    });
  });

  // Build a safe public base URL for password reset links (prevents Origin / Host injection)
  function resolveSafeBaseUrl(req: Request): string {
    const envUrl = String(process.env.APP_URL || '').trim();
    if (envUrl && envUrl !== 'MY_APP_URL') {
      try {
        const parsed = new URL(envUrl);
        if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
          return parsed.origin;
        }
      } catch {
        // fallback below
      }
    }
    const rawHost = String(req.headers['x-forwarded-host'] || req.headers.host || '')
      .split(',')[0]
      .trim()
      .toLowerCase();
    const validHost = /^(\[[a-f0-9:]+\]|[a-z0-9.-]+)(:\d{1,5})?$/.test(rawHost);
    const protoHeader = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
    const proto = protoHeader === 'https' || req.secure ? 'https' : 'http';
    if (validHost) {
      return `${proto}://${rawHost}`;
    }
    return `http://localhost:${PORT}`;
  }

  // Public Auth Status & First-Run Setup / Login / Logout
  app.get('/api/auth/status', (req, res) => {
    const needsSetup = authStore.needsSetup();
    const { token } = extractSessionToken(req);
    const user = token ? authStore.resolveSessionUser(token) : null;
    res.json({
      needsSetup,
      authenticated: Boolean(user),
      user: user ? authStore.toPublic(user) : null,
      passwordResetEnabled: notificationStore.isSmtpConfigured(),
    });
  });

  app.post('/api/auth/setup', (req, res) => {
    if (!authStore.needsSetup()) {
      res.status(403).json({ error: 'La configurazione iniziale è già stata completata' });
      return;
    }
    const parsed = authSetupSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Inserisci nome, email valida e password di almeno 8 caratteri' });
      return;
    }
    try {
      const user = authStore.createUser({
        name: parsed.data.name,
        lastName: parsed.data.lastName,
        email: parsed.data.email,
        password: parsed.data.password,
        role: 'admin',
      });
      // Automatically set the first admin as house owner
      db.settings.ownerIds = [user.id];
      db.settings.ownerName = formatUserFullName(user);
      saveDatabase(db);

      const token = authStore.createSession(user.id);
      setAuthCookie(req, res, token);
      res.status(201).json({ token, user: authStore.toPublic(user) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Errore creazione account' });
    }
  });

  function applyFullBackupBuffer(gzBuffer: Buffer): {
    restoredUploads: number;
    restoredUsers: boolean;
    restoredNotifications: boolean;
    restoredVault: boolean;
  } {
    const extracted = extractAndValidateBackupArchive(gzBuffer);

    let parsedDbJson: unknown;
    try {
      parsedDbJson = JSON.parse(extracted.dbRaw.toString('utf-8'));
    } catch {
      throw new Error('File db.json nel backup non leggibile.');
    }
    const dbParsed = backupDatabaseSchema.safeParse(parsedDbJson);
    if (!dbParsed.success) {
      throw new Error('Struttura db.json nel backup non valida o incompatibile.');
    }

    let validatedUsers: StoredUser[] | null = null;
    if (extracted.usersRaw) {
      let parsedUsersJson: unknown;
      try {
        parsedUsersJson = JSON.parse(extracted.usersRaw.toString('utf-8'));
      } catch {
        throw new Error('File users.json nel backup non leggibile.');
      }
      const usersParsed = backupUsersSchema.safeParse(parsedUsersJson);
      if (!usersParsed.success) {
        throw new Error('File users.json nel backup non valido.');
      }
      validatedUsers = usersParsed.data;
    }

    let validatedNotifications: Partial<StoredNotificationConfig> | null = null;
    if (extracted.notificationsRaw) {
      try {
        const parsedNotif = JSON.parse(extracted.notificationsRaw.toString('utf-8'));
        const notifParsed = notificationInputSchema
          .extend({
            lastDigestDate: z.string().max(20).optional(),
            lastSentAt: z.string().max(60).optional(),
            lastSentStatus: z.enum(['ok', 'error']).optional(),
            lastSentMessage: z.string().max(300).optional(),
          })
          .safeParse(parsedNotif);
        if (notifParsed.success) {
          validatedNotifications = notifParsed.data;
        }
      } catch {
        throw new Error('File notifications.json nel backup non leggibile.');
      }
    }

    let validatedVault: StoredVaultFile | null = null;
    if (extracted.vaultRaw) {
      try {
        const parsedVault = JSON.parse(extracted.vaultRaw.toString('utf-8'));
        if (!isValidStoredVaultFile(parsedVault)) {
          throw new Error('File vault.json nel backup non valido o corrotto.');
        }
        validatedVault = parsedVault;
      } catch (err) {
        throw new Error(
          err instanceof Error && err.message.includes('vault.json')
            ? err.message
            : 'File vault.json nel backup non leggibile.',
        );
      }
    }

    // Write uploads into a staging directory inside DATA_DIR, then swap cleanly
    ensureDataDirs();
    const stagingDir = path.join(DATA_DIR, `.uploads-restore-${crypto.randomBytes(6).toString('hex')}`);
    const previousDir = path.join(DATA_DIR, `.uploads-prev-${crypto.randomBytes(6).toString('hex')}`);
    fs.mkdirSync(stagingDir, { recursive: true });
    try {
      for (const file of extracted.uploads) {
        const safeName = path.basename(file.fileName);
        if (safeName !== file.fileName) {
          throw new Error('Nome allegato non sicuro nel backup.');
        }
        const dest = path.resolve(stagingDir, safeName);
        if (!dest.startsWith(stagingDir + path.sep)) {
          throw new Error('Percorso allegato non consentito nel backup.');
        }
        fs.writeFileSync(dest, file.data, { mode: 0o644 });
      }

      if (fs.existsSync(UPLOADS_DIR)) {
        fs.renameSync(UPLOADS_DIR, previousDir);
      }
      try {
        fs.renameSync(stagingDir, UPLOADS_DIR);
      } catch (err) {
        if (fs.existsSync(previousDir) && !fs.existsSync(UPLOADS_DIR)) {
          fs.renameSync(previousDir, UPLOADS_DIR);
        }
        throw err;
      }
      if (fs.existsSync(previousDir)) {
        fs.rmSync(previousDir, { recursive: true, force: true });
      }
    } catch (err) {
      if (fs.existsSync(stagingDir)) {
        fs.rmSync(stagingDir, { recursive: true, force: true });
      }
      throw err;
    }

    if (validatedUsers) {
      authStore.replaceUsersFromBackup(validatedUsers);
    }
    if (validatedNotifications) {
      notificationStore.replaceConfigFromBackup(validatedNotifications);
    }
    if (validatedVault) {
      vaultStore.replaceFromBackup(validatedVault);
    }

    db = {
      ...(dbParsed.data as DimoraDatabase),
      storageContainers: Array.isArray(dbParsed.data.storageContainers)
        ? dbParsed.data.storageContainers
        : [],
      vehicles: Array.isArray(dbParsed.data.vehicles) ? dbParsed.data.vehicles : [],
      systems: Array.isArray(dbParsed.data.systems) ? dbParsed.data.systems : [],
      contracts: Array.isArray(dbParsed.data.contracts) ? dbParsed.data.contracts : [],
    };
    syncOwnerNamesFromIds();
    saveDatabase(db);

    return {
      restoredUploads: extracted.uploads.length,
      restoredUsers: Boolean(validatedUsers),
      restoredNotifications: Boolean(validatedNotifications),
      restoredVault: Boolean(validatedVault),
    };
  }

  // Initial clean-install restore (ONLY allowed before the first admin account is created)
  app.post('/api/backup/restore-initial', uploadBackup.single('file'), (req, res) => {
    const ipKey = req.ip || 'unknown';
    if (authStore.isPasswordResetRateLimited(ipKey)) {
      res.status(429).json({ error: 'Troppi tentativi ravvicinati. Riprova tra qualche minuto.' });
      return;
    }
    if (!authStore.needsSetup()) {
      res.status(403).json({
        error: 'Il ripristino iniziale è disponibile solo su un’installazione pulita. Accedi come amministratore per ripristinare da Docker e backup.',
      });
      return;
    }
    if (!req.file || !req.file.buffer) {
      res.status(400).json({ error: 'Seleziona un file di backup completo (.tar.gz).' });
      return;
    }
    authStore.recordPasswordResetRequest(ipKey);
    try {
      const result = applyFullBackupBuffer(req.file.buffer);
      clearAuthCookie(req, res);
      res.json({
        ok: true,
        hasUsers: !authStore.needsSetup(),
        ...result,
        message: !authStore.needsSetup()
          ? 'Backup completo ripristinato. Ora puoi accedere con le tue solite credenziali.'
          : 'Dati e file ripristinati. Ora crea il primo account amministratore per completare.',
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Ripristino del backup non riuscito.',
      });
    }
  });

  app.post('/api/auth/login', (req, res) => {
    const ipKey = req.ip || 'unknown';
    if (authStore.isRateLimited(ipKey)) {
      res.status(429).json({ error: 'Troppi tentativi falliti. Riprova tra qualche minuto.' });
      return;
    }
    const parsed = authLoginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Inserisci email e password valide' });
      return;
    }
    const user = authStore.findByEmail(parsed.data.email);
    if (!user || !authStore.verifyPassword(parsed.data.password, user.passwordHash)) {
      authStore.recordLoginFailure(ipKey);
      res.status(401).json({ error: 'Email o password non corretti' });
      return;
    }
    authStore.clearLoginFailures(ipKey);
    const token = authStore.createSession(user.id);
    setAuthCookie(req, res, token);
    res.json({ token, user: authStore.toPublic(user) });
  });

  app.post('/api/auth/logout', (req, res) => {
    const { token } = extractSessionToken(req);
    if (token) {
      vaultStore.lockSession(token);
      authStore.revokeSession(token);
    }
    clearAuthCookie(req, res);
    res.json({ ok: true });
  });

  app.post('/api/auth/forgot-password', (req, res) => {
    const ipKey = req.ip || 'unknown';
    if (authStore.isPasswordResetRateLimited(ipKey)) {
      res.status(429).json({
        error: 'Troppe richieste ravvicinate. Riprova tra qualche minuto.',
      });
      return;
    }
    if (!notificationStore.isSmtpConfigured()) {
      res.status(503).json({
        error: 'Invio email non configurato. Chiedi a un amministratore di impostare le notifiche SMTP o reimpostare la password dalle Impostazioni.',
      });
      return;
    }
    const parsed = authForgotPasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Inserisci un indirizzo email valido.' });
      return;
    }

    authStore.recordPasswordResetRequest(ipKey);
    const genericMessage =
      'Se l’indirizzo email è associato a un account, riceverai a breve un’email con il link e il codice per reimpostare la password.';

    const user = authStore.findByEmail(parsed.data.email);
    if (user && authStore.canRequestResetForUser(user.id)) {
      const rawToken = authStore.createPasswordResetToken(user.id);
      const baseUrl = resolveSafeBaseUrl(req);
      const resetUrl = `${baseUrl}/?resetToken=${encodeURIComponent(rawToken)}`;
      const expiresMinutes = authStore.getPasswordResetTtlMinutes();
      const houseName = db.settings.houseName || 'Home Deck';
      const userName = formatUserFullName(user) || user.name;

      void notificationStore
        .sendPasswordResetEmail({
          toEmail: user.email,
          userName,
          houseName,
          resetUrl,
          rawToken,
          expiresMinutes,
        })
        .catch((err) => {
          // Never log the raw token or reset URL
          console.error(
            'Home Deck password reset email error:',
            err instanceof Error ? err.message : 'SMTP error',
          );
        });
    }

    res.json({ ok: true, message: genericMessage });
  });

  app.post('/api/auth/reset-password', (req, res) => {
    const ipKey = req.ip || 'unknown';
    if (authStore.isRateLimited(ipKey)) {
      res.status(429).json({
        error: 'Troppi tentativi falliti. Riprova tra qualche minuto.',
      });
      return;
    }
    const parsed = authResetPasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      authStore.recordLoginFailure(ipKey);
      res.status(400).json({
        error: 'Inserisci un codice di reset valido e una nuova password di almeno 8 caratteri.',
      });
      return;
    }
    const user = authStore.consumePasswordResetToken(parsed.data.token);
    if (!user) {
      authStore.recordLoginFailure(ipKey);
      res.status(400).json({
        error: 'Link o codice di reset non valido o scaduto. Richiedine uno nuovo.',
      });
      return;
    }
    try {
      authStore.updateUser(user.id, { password: parsed.data.newPassword });
      authStore.clearLoginFailures(ipKey);
      clearAuthCookie(req, res);
      res.json({
        ok: true,
        message: 'Password aggiornata con successo. Ora puoi accedere con la nuova password.',
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Errore durante l’aggiornamento della password.',
      });
    }
  });

  // Require authenticated session for every remaining /api/* route
  app.use('/api', (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    const { token, source } = extractSessionToken(req);
    if (!token) {
      res.status(401).json({ error: 'Accesso richiesto' });
      return;
    }
    if (source === 'cookie' && !isCookieCsrfSafe(req)) {
      res.status(403).json({ error: 'Richiesta non autorizzata' });
      return;
    }
    const user = authStore.resolveSessionUser(token);
    if (!user) {
      res.status(401).json({ error: 'Sessione scaduta o non valida' });
      return;
    }
    req.authUser = user;
    req.authToken = token;
    next();
  });

  function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
    if (!req.authUser || req.authUser.role !== 'admin') {
      res.status(403).json({ error: 'Operazione riservata agli amministratori' });
      return;
    }
    next();
  }

  // Current User Profile & Password
  app.put('/api/auth/profile', (req: AuthenticatedRequest, res) => {
    const parsed = z
      .object({
        name: z.string().min(1).max(100),
        lastName: z.string().max(100).optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Inserisci un nome valido' });
      return;
    }
    try {
      const updated = authStore.updateUser(req.authUser!.id, {
        name: parsed.data.name,
        lastName: parsed.data.lastName,
      });
      syncOwnerNamesFromIds();
      saveDatabase(db);
      res.json({ user: authStore.toPublic(updated) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Errore aggiornamento profilo' });
    }
  });

  app.post('/api/auth/change-password', (req: AuthenticatedRequest, res) => {
    const parsed = z
      .object({
        currentPassword: z.string().min(1).max(128),
        newPassword: z.string().min(8).max(128),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'La nuova password deve avere almeno 8 caratteri' });
      return;
    }
    const user = authStore.findById(req.authUser!.id);
    if (!user || !authStore.verifyPassword(parsed.data.currentPassword, user.passwordHash)) {
      res.status(400).json({ error: 'Password attuale non corretta' });
      return;
    }
    try {
      authStore.updateUser(user.id, { password: parsed.data.newPassword });
      vaultStore.lockUserSessions(user.id);
      // Issue a fresh token for the current device so the user stays signed in
      const nextToken = authStore.createSession(user.id);
      setAuthCookie(req, res, nextToken);
      res.json({ ok: true, token: nextToken });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Errore cambio password' });
    }
  });

  // Household Users Management
  app.get('/api/users', (_req, res) => {
    res.json({ users: authStore.listPublicUsers() });
  });

  app.post('/api/users', requireAdmin, (req, res) => {
    const parsed = userCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Compila nome, email valida e password di almeno 8 caratteri' });
      return;
    }
    try {
      const created = authStore.createUser(parsed.data);
      res.status(201).json({ user: authStore.toPublic(created) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Errore creazione utente' });
    }
  });

  app.put('/api/users/:id', requireAdmin, (req, res) => {
    const parsed = userUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Dati utente non validi (password min. 8 caratteri)' });
      return;
    }
    try {
      const updated = authStore.updateUser(req.params.id, parsed.data);
      syncOwnerNamesFromIds();
      saveDatabase(db);
      res.json({ user: authStore.toPublic(updated) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Errore aggiornamento utente' });
    }
  });

  app.delete('/api/users/:id', requireAdmin, (req: AuthenticatedRequest, res) => {
    if (req.params.id === req.authUser?.id) {
      res.status(400).json({ error: 'Non puoi eliminare il tuo account mentre sei connesso' });
      return;
    }
    try {
      authStore.deleteUser(req.params.id);
      notificationStore.removeDeletedUser(req.params.id);
      let dbChanged = false;
      if (Array.isArray(db.settings.ownerIds)) {
        db.settings.ownerIds = db.settings.ownerIds.filter((id) => id !== req.params.id);
        syncOwnerNamesFromIds();
        dbChanged = true;
      }
      if (db.vehicles.some((v) => v.ownerUserId === req.params.id)) {
        db.vehicles = db.vehicles.map((v) =>
          v.ownerUserId === req.params.id ? { ...v, ownerUserId: undefined } : v,
        );
        dbChanged = true;
      }
      if (db.contracts.some((c) => c.ownerUserId === req.params.id)) {
        db.contracts = db.contracts.map((c) =>
          c.ownerUserId === req.params.id ? { ...c, ownerUserId: undefined } : c,
        );
        dbChanged = true;
      }
      if (dbChanged) saveDatabase(db);
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Errore eliminazione utente' });
    }
  });

  // Bootstrap endpoint (authenticated)
  app.get('/api/bootstrap', (_req, res) => {
    res.json({
      db,
      storage: getStorageStats(),
      users: authStore.listPublicUsers(),
    });
  });

  // Settings (Admin only)
  app.put('/api/settings', requireAdmin, (req, res) => {
    const parsed = settingsInputSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Dati impostazioni non validi' });
      return;
    }
    const nextOwnerIds = parsed.data.ownerIds
      ? Array.from(new Set(parsed.data.ownerIds)).filter((id) => Boolean(authStore.findById(id)))
      : db.settings.ownerIds;

    db.settings = {
      ...db.settings,
      ...parsed.data,
      ownerIds: nextOwnerIds,
      heroImageUrl: parsed.data.heroImageUrl !== undefined ? parsed.data.heroImageUrl : db.settings.heroImageUrl,
    };
    if (nextOwnerIds && nextOwnerIds.length > 0) {
      syncOwnerNamesFromIds();
    } else if (parsed.data.ownerIds && parsed.data.ownerIds.length === 0) {
      db.settings.ownerName = '';
    }
    saveDatabase(db);
    res.json(db.settings);
  });

  app.post('/api/settings/hero-image', requireAdmin, uploadImage.single('image'), (req, res) => {
    if (!req.file) {
      res.status(400).json({ error: 'Seleziona un file immagine (JPG, PNG, WebP o GIF)' });
      return;
    }
    const prevFile = extractUploadedFileName(db.settings.heroImageUrl);
    db.settings.heroImageUrl = `/api/files/${encodeURIComponent(req.file.filename)}`;
    if (prevFile) cleanupOrphanFile(db, prevFile);
    saveDatabase(db);
    res.json({ settings: db.settings, storage: getStorageStats() });
  });

  app.delete('/api/settings/hero-image', requireAdmin, (_req, res) => {
    const prevFile = extractUploadedFileName(db.settings.heroImageUrl);
    delete db.settings.heroImageUrl;
    if (prevFile) cleanupOrphanFile(db, prevFile);
    saveDatabase(db);
    res.json({ settings: db.settings, storage: getStorageStats() });
  });

  // Email Notifications (Admin only; credentials stored separately in DATA_DIR/notifications.json with 0o600)
  app.get('/api/notifications', requireAdmin, (_req, res) => {
    const config = notificationStore.getRaw();
    const preview = buildDigestDetails(db, config).summary;
    res.json({ config: notificationStore.toPublic(), preview });
  });

  app.put('/api/notifications', requireAdmin, (req, res) => {
    const parsed = notificationInputSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Configurazione notifiche non valida' });
      return;
    }
    const validRecipientIds = parsed.data.recipientUserIds
      ? parsed.data.recipientUserIds.filter((id) => Boolean(authStore.findById(id)))
      : undefined;
    const updated = notificationStore.update({
      ...parsed.data,
      recipientUserIds: validRecipientIds,
    });
    const preview = buildDigestDetails(db, updated).summary;
    res.json({ config: notificationStore.toPublic(), preview });
  });

  app.post('/api/notifications/test', requireAdmin, async (req: AuthenticatedRequest, res) => {
    const toEmail = req.authUser?.email;
    if (!toEmail) {
      res.status(400).json({ error: 'Nessun indirizzo email associato al tuo account' });
      return;
    }
    try {
      const result = await notificationStore.sendTestEmail(toEmail, db.settings.houseName);
      res.json({ ok: true, sentTo: result.sentTo });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invio email di prova fallito' });
    }
  });

  app.post('/api/notifications/send-now', requireAdmin, async (_req, res) => {
    try {
      const result = await notificationStore.sendDigestNow(db, authStore, { isScheduled: false });
      res.json({ ok: true, ...result });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invio riepilogo fallito' });
    }
  });

  // Safe uploaded file serving
  app.get('/api/files/:filename', (req, res) => {
    const safePath = resolveSafeUploadPath(req.params.filename);
    if (!safePath || !fs.existsSync(safePath)) {
      res.status(404).json({ error: 'File non trovato' });
      return;
    }
    const ext = path.extname(safePath).toLowerCase();
    const contentTypeMap: Record<string, string> = {
      '.pdf': 'application/pdf',
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.png': 'image/png',
      '.webp': 'image/webp',
      '.gif': 'image/gif',
    };
    const mime = contentTypeMap[ext] || 'application/octet-stream';
    const doc = db.documents.find((d) => d.fileName === req.params.filename);
    const displayName = sanitizeDisplayFilename(doc?.originalName || req.params.filename);
    const forceDownload = req.query.download === '1';

    res.setHeader('Content-Type', mime);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader(
      'Content-Disposition',
      `${forceDownload ? 'attachment' : 'inline'}; filename="${displayName}"`,
    );
    res.sendFile(safePath);
  });

  // Floor plans
  app.post('/api/floor-plans', upload.single('image'), (req, res) => {
    const name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
    const level = typeof req.body.level === 'string' ? req.body.level.trim() : '';
    const notes = typeof req.body.notes === 'string' ? req.body.notes.trim() : '';
    if (!name || !level) {
      if (req.file) {
        const p = resolveSafeUploadPath(req.file.filename);
        if (p && fs.existsSync(p)) fs.unlinkSync(p);
      }
      res.status(400).json({ error: 'Nome e piano sono obbligatori' });
      return;
    }
    if (!req.file) {
      res.status(400).json({ error: 'Carica un file immagine della planimetria (PNG, JPG, WebP o PDF)' });
      return;
    }
    const fp = {
      id: newId('fp'),
      name: name.slice(0, 120),
      level: level.slice(0, 60),
      imageUrl: `/api/files/${encodeURIComponent(req.file.filename)}`,
      isUploadedFile: true,
      notes: notes.slice(0, 1000),
      createdAt: new Date().toISOString(),
    };
    db.floorPlans.push(fp);

    // Also register in documents archive so user finds it immediately
    db.documents.unshift({
      id: newId('doc'),
      title: `Planimetria — ${fp.name}`,
      category: 'Planimetria',
      fileName: req.file.filename,
      originalName: sanitizeDisplayFilename(req.file.originalname),
      mimeType: req.file.mimetype,
      sizeBytes: req.file.size,
      url: fp.imageUrl,
      uploadedAt: fp.createdAt,
      notes: fp.notes || undefined,
    });

    saveDatabase(db);
    res.status(201).json({ floorPlan: fp, storage: getStorageStats() });
  });

  function removeAutoFloorPlanDocIfUnused(fileName: string | null): void {
    if (!fileName) return;
    db.documents = db.documents.filter((doc) => {
      if (doc.fileName !== fileName || doc.category !== 'Planimetria') return true;
      const isLinked =
        db.assets.some((a) => a.documentIds?.includes(doc.id)) ||
        db.items.some((i) => i.documentIds?.includes(doc.id)) ||
        db.systems.some((sys) => sys.documentIds?.includes(doc.id)) ||
        db.contracts.some((c) => c.documentIds?.includes(doc.id));
      return isLinked;
    });
  }

  app.post('/api/floor-plans/:id/image', upload.single('image'), (req, res) => {
    const fp = db.floorPlans.find((f) => f.id === req.params.id);
    if (!fp) {
      if (req.file) {
        const p = resolveSafeUploadPath(req.file.filename);
        if (p && fs.existsSync(p)) fs.unlinkSync(p);
      }
      res.status(404).json({ error: 'Planimetria non trovata' });
      return;
    }
    if (!req.file) {
      res.status(400).json({ error: 'Seleziona un file immagine o PDF' });
      return;
    }
    const prevFile = fp.isUploadedFile ? extractUploadedFileName(fp.imageUrl) : null;
    fp.imageUrl = `/api/files/${encodeURIComponent(req.file.filename)}`;
    fp.isUploadedFile = true;
    removeAutoFloorPlanDocIfUnused(prevFile);
    db.documents.unshift({
      id: newId('doc'),
      title: `Planimetria — ${fp.name}`,
      category: 'Planimetria',
      fileName: req.file.filename,
      originalName: sanitizeDisplayFilename(req.file.originalname),
      mimeType: req.file.mimetype,
      sizeBytes: req.file.size,
      url: fp.imageUrl,
      uploadedAt: new Date().toISOString(),
    });
    if (prevFile) {
      cleanupOrphanFile(db, prevFile);
    }
    saveDatabase(db);
    res.json({ floorPlan: fp, storage: getStorageStats() });
  });

  function clearRoomReferences(roomIds: Set<string>): void {
    if (roomIds.size === 0) return;
    db.storageContainers = db.storageContainers.map((s) =>
      s.roomId && roomIds.has(s.roomId) ? { ...s, roomId: undefined } : s,
    );
    db.items = db.items.map((i) => (i.roomId && roomIds.has(i.roomId) ? { ...i, roomId: undefined } : i));
    db.assets = db.assets.map((a) => (a.roomId && roomIds.has(a.roomId) ? { ...a, roomId: undefined } : a));
    db.maintenanceTasks = db.maintenanceTasks.map((t) =>
      t.roomId && roomIds.has(t.roomId) ? { ...t, roomId: undefined } : t,
    );
    db.documents = db.documents.map((d) =>
      d.roomId && roomIds.has(d.roomId) ? { ...d, roomId: undefined } : d,
    );
    db.systems = db.systems.map((sys) => ({
      ...sys,
      roomIds: sys.roomIds?.filter((id) => !roomIds.has(id)),
      mapRows: (sys.mapRows || []).map((row) =>
        row.roomId && roomIds.has(row.roomId) ? { ...row, roomId: undefined } : row,
      ),
      photos: (sys.photos || []).map((p) =>
        p.roomId && roomIds.has(p.roomId) ? { ...p, roomId: undefined } : p,
      ),
    }));
    for (const rid of roomIds) {
      vaultStore.clearRoomReferences(rid);
    }
  }

  app.delete('/api/floor-plans/:id', (req, res) => {
    const idx = db.floorPlans.findIndex((f) => f.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Planimetria non trovata' });
      return;
    }
    const moveRoomsTo = typeof req.query.moveRoomsTo === 'string' ? req.query.moveRoomsTo.trim() : '';
    const targetPlan =
      moveRoomsTo && moveRoomsTo !== req.params.id
        ? db.floorPlans.find((f) => f.id === moveRoomsTo)
        : undefined;
    if (moveRoomsTo && !targetPlan) {
      res.status(400).json({ error: 'Planimetria di destinazione non valida' });
      return;
    }

    const [removed] = db.floorPlans.splice(idx, 1);
    if (targetPlan) {
      db.rooms = db.rooms.map((r) =>
        r.floorPlanId === removed.id
          ? { ...r, floorPlanId: targetPlan.id, pinX: null, pinY: null }
          : r,
      );
    } else {
      const removedRoomIds = new Set(db.rooms.filter((r) => r.floorPlanId === removed.id).map((r) => r.id));
      db.rooms = db.rooms.filter((r) => r.floorPlanId !== removed.id);
      clearRoomReferences(removedRoomIds);
    }

    const fileName = removed.isUploadedFile ? extractUploadedFileName(removed.imageUrl) : null;
    if (fileName) {
      removeAutoFloorPlanDocIfUnused(fileName);
      cleanupOrphanFile(db, fileName);
    }
    saveDatabase(db);
    res.json({ ok: true, storage: getStorageStats() });
  });

  // Rooms
  app.post('/api/rooms', (req, res) => {
    const parsed = roomInputSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Dati stanza non validi' });
      return;
    }
    const room = {
      id: newId('room'),
      ...parsed.data,
      pinX: parsed.data.pinX ?? null,
      pinY: parsed.data.pinY ?? null,
    };
    db.rooms.push(room);
    saveDatabase(db);
    res.status(201).json(room);
  });

  app.put('/api/rooms/:id', (req, res) => {
    const idx = db.rooms.findIndex((r) => r.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Stanza non trovata' });
      return;
    }
    const parsed = roomInputSchema.partial().safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Dati aggiornamento stanza non validi' });
      return;
    }
    db.rooms[idx] = { ...db.rooms[idx], ...parsed.data };
    saveDatabase(db);
    res.json(db.rooms[idx]);
  });

  app.delete('/api/rooms/:id', (req, res) => {
    const roomId = req.params.id;
    db.rooms = db.rooms.filter((r) => r.id !== roomId);
    clearRoomReferences(new Set([roomId]));
    saveDatabase(db);
    res.json({ ok: true });
  });

  // Helper to detect circular container nesting
  function wouldCreateContainerCycle(containerId: string, candidateParentId?: string): boolean {
    let curr = candidateParentId;
    const seen = new Set<string>([containerId]);
    while (curr) {
      if (seen.has(curr)) return true;
      seen.add(curr);
      const next = db.storageContainers.find((c) => c.id === curr);
      curr = next?.parentContainerId;
    }
    return false;
  }

  // Storage Containers (armadi, librerie, mensole, scaffali, box)
  app.post('/api/storage-containers', (req, res) => {
    const parsed = storageContainerInputSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Dati contenitore non validi' });
      return;
    }
    const container = {
      id: newId('cnt'),
      ...parsed.data,
      roomId: parsed.data.roomId || undefined,
      parentContainerId: parsed.data.parentContainerId || undefined,
      createdAt: new Date().toISOString(),
    };
    db.storageContainers.push(container);
    saveDatabase(db);
    res.status(201).json(container);
  });

  app.put('/api/storage-containers/:id', (req, res) => {
    const idx = db.storageContainers.findIndex((s) => s.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Contenitore non trovato' });
      return;
    }
    const parsed = storageContainerInputSchema.partial().safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Dati aggiornamento contenitore non validi' });
      return;
    }
    if (
      parsed.data.parentContainerId &&
      wouldCreateContainerCycle(req.params.id, parsed.data.parentContainerId)
    ) {
      res.status(400).json({ error: 'Un contenitore non può essere inserito dentro se stesso' });
      return;
    }
    const current = db.storageContainers[idx];
    db.storageContainers[idx] = {
      ...current,
      ...parsed.data,
      roomId: parsed.data.roomId !== undefined ? parsed.data.roomId || undefined : current.roomId,
      parentContainerId:
        parsed.data.parentContainerId !== undefined
          ? parsed.data.parentContainerId || undefined
          : current.parentContainerId,
      imageUrl: parsed.data.imageUrl !== undefined ? parsed.data.imageUrl : current.imageUrl,
    };
    saveDatabase(db);
    res.json(db.storageContainers[idx]);
  });

  app.post('/api/storage-containers/:id/image', uploadImage.single('image'), (req, res) => {
    const container = db.storageContainers.find((s) => s.id === req.params.id);
    if (!container) {
      if (req.file) {
        const p = resolveSafeUploadPath(req.file.filename);
        if (p && fs.existsSync(p)) fs.unlinkSync(p);
      }
      res.status(404).json({ error: 'Contenitore non trovato' });
      return;
    }
    if (!req.file) {
      res.status(400).json({ error: 'Seleziona un file immagine (JPG, PNG, WebP o GIF)' });
      return;
    }
    const prevFile = extractUploadedFileName(container.imageUrl);
    container.imageUrl = `/api/files/${encodeURIComponent(req.file.filename)}`;
    if (prevFile) cleanupOrphanFile(db, prevFile);
    saveDatabase(db);
    res.json({ container, storage: getStorageStats() });
  });

  app.delete('/api/storage-containers/:id/image', (req, res) => {
    const container = db.storageContainers.find((s) => s.id === req.params.id);
    if (!container) {
      res.status(404).json({ error: 'Contenitore non trovato' });
      return;
    }
    const prevFile = extractUploadedFileName(container.imageUrl);
    delete container.imageUrl;
    if (prevFile) cleanupOrphanFile(db, prevFile);
    saveDatabase(db);
    res.json({ container, storage: getStorageStats() });
  });

  app.delete('/api/storage-containers/:id', (req, res) => {
    const id = req.params.id;
    const removed = db.storageContainers.find((s) => s.id === id);
    db.storageContainers = db.storageContainers
      .filter((s) => s.id !== id)
      .map((s) => (s.parentContainerId === id ? { ...s, parentContainerId: undefined } : s));
    db.items = db.items.map((i) =>
      i.storageContainerId === id
        ? { ...i, storageContainerId: undefined, storagePosition: undefined }
        : i,
    );
    const prevFile = extractUploadedFileName(removed?.imageUrl);
    if (prevFile) cleanupOrphanFile(db, prevFile);
    saveDatabase(db);
    res.json({ ok: true, storage: getStorageStats() });
  });

  // Custom Collections
  app.post('/api/collections', (req, res) => {
    const parsed = collectionInputSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Schema inventario non valido' });
      return;
    }
    const col = {
      id: newId('col'),
      name: parsed.data.name,
      slug: slugify(parsed.data.name),
      description: parsed.data.description,
      icon: parsed.data.icon,
      coverImageUrl: parsed.data.coverImageUrl,
      fields: parsed.data.fields,
      createdAt: new Date().toISOString(),
    };
    db.collections.push(col);
    saveDatabase(db);
    res.status(201).json(col);
  });

  app.put('/api/collections/:id', (req, res) => {
    const idx = db.collections.findIndex((c) => c.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Inventario non trovato' });
      return;
    }
    const parsed = collectionInputSchema.partial().safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Dati inventario non validi' });
      return;
    }
    db.collections[idx] = {
      ...db.collections[idx],
      ...parsed.data,
      slug: parsed.data.name ? slugify(parsed.data.name) : db.collections[idx].slug,
    };
    saveDatabase(db);
    res.json(db.collections[idx]);
  });

  app.post('/api/collections/:id/cover', uploadImage.single('image'), (req, res) => {
    const col = db.collections.find((c) => c.id === req.params.id);
    if (!col) {
      if (req.file) {
        const p = resolveSafeUploadPath(req.file.filename);
        if (p && fs.existsSync(p)) fs.unlinkSync(p);
      }
      res.status(404).json({ error: 'Inventario non trovato' });
      return;
    }
    if (!req.file) {
      res.status(400).json({ error: 'Seleziona un file immagine (JPG, PNG, WebP o GIF)' });
      return;
    }
    const prevFile = extractUploadedFileName(col.coverImageUrl);
    col.coverImageUrl = `/api/files/${encodeURIComponent(req.file.filename)}`;
    if (prevFile) cleanupOrphanFile(db, prevFile);
    saveDatabase(db);
    res.json({ collection: col, storage: getStorageStats() });
  });

  app.delete('/api/collections/:id/cover', (req, res) => {
    const col = db.collections.find((c) => c.id === req.params.id);
    if (!col) {
      res.status(404).json({ error: 'Inventario non trovato' });
      return;
    }
    const prevFile = extractUploadedFileName(col.coverImageUrl);
    delete col.coverImageUrl;
    if (prevFile) cleanupOrphanFile(db, prevFile);
    saveDatabase(db);
    res.json({ collection: col, storage: getStorageStats() });
  });

  app.delete('/api/collections/:id', (req, res) => {
    const colId = req.params.id;
    const removed = db.collections.find((c) => c.id === colId);
    const removedItems = db.items.filter((i) => i.collectionId === colId);
    const removedItemIds = new Set(removedItems.map((i) => i.id));
    db.collections = db.collections.filter((c) => c.id !== colId);
    db.items = db.items.filter((i) => i.collectionId !== colId);
    if (removedItemIds.size > 0) {
      db.documents = db.documents.map((d) =>
        d.itemId && removedItemIds.has(d.itemId) ? { ...d, itemId: undefined } : d,
      );
    }
    const prevFile = extractUploadedFileName(removed?.coverImageUrl);
    if (prevFile) cleanupOrphanFile(db, prevFile);
    for (const item of removedItems) {
      const itemImg = extractUploadedFileName(item.imageUrl);
      if (itemImg) cleanupOrphanFile(db, itemImg);
    }
    saveDatabase(db);
    res.json({ ok: true, storage: getStorageStats() });
  });

  // Inventory Items
  app.post('/api/items', (req, res) => {
    const parsed = itemInputSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Dati elemento non validi' });
      return;
    }
    const now = new Date().toISOString();
    const { imageUrl, ...rest } = parsed.data;
    const item = {
      id: newId('item'),
      ...rest,
      imageUrl: imageUrl || undefined,
      createdAt: now,
      updatedAt: now,
    };
    db.items.unshift(item);
    saveDatabase(db);
    res.status(201).json(item);
  });

  app.put('/api/items/:id', (req, res) => {
    const idx = db.items.findIndex((i) => i.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Elemento non trovato' });
      return;
    }
    const parsed = itemInputSchema.partial().safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Dati aggiornamento elemento non validi' });
      return;
    }
    const prev = db.items[idx];
    const prevImg = extractUploadedFileName(prev.imageUrl);
    const { imageUrl, ...rest } = parsed.data;
    db.items[idx] = {
      ...prev,
      ...rest,
      imageUrl: imageUrl === null ? undefined : imageUrl !== undefined ? imageUrl || undefined : prev.imageUrl,
      updatedAt: new Date().toISOString(),
    };
    if (prevImg && db.items[idx].imageUrl !== prev.imageUrl) {
      cleanupOrphanFile(db, prevImg);
    }
    saveDatabase(db);
    res.json(db.items[idx]);
  });

  app.post('/api/items/:id/image', uploadImage.single('image'), (req, res) => {
    const item = db.items.find((i) => i.id === req.params.id);
    if (!item) {
      if (req.file) fs.unlinkSync(req.file.path);
      res.status(404).json({ error: 'Elemento non trovato' });
      return;
    }
    if (!req.file) {
      res.status(400).json({ error: 'Seleziona un’immagine valida (JPG, PNG, WebP o GIF).' });
      return;
    }
    const prevFile = extractUploadedFileName(item.imageUrl);
    item.imageUrl = `/api/files/${encodeURIComponent(req.file.filename)}`;
    item.updatedAt = new Date().toISOString();
    if (prevFile) cleanupOrphanFile(db, prevFile);
    saveDatabase(db);
    res.json(item);
  });

  app.delete('/api/items/:id/image', (req, res) => {
    const item = db.items.find((i) => i.id === req.params.id);
    if (!item) {
      res.status(404).json({ error: 'Elemento non trovato' });
      return;
    }
    const prevFile = extractUploadedFileName(item.imageUrl);
    delete item.imageUrl;
    item.updatedAt = new Date().toISOString();
    if (prevFile) cleanupOrphanFile(db, prevFile);
    saveDatabase(db);
    res.json(item);
  });

  app.delete('/api/items/:id', (req, res) => {
    const itemId = req.params.id;
    const removed = db.items.find((i) => i.id === itemId);
    db.items = db.items.filter((i) => i.id !== itemId);
    db.documents = db.documents.map((d) => (d.itemId === itemId ? { ...d, itemId: undefined } : d));
    const prevImg = extractUploadedFileName(removed?.imageUrl);
    if (prevImg) cleanupOrphanFile(db, prevImg);
    saveDatabase(db);
    res.json({ ok: true });
  });

  // Keyless barcode & catalog lookup (Open Library + MusicBrainz + Cover Art Archive)
  app.get('/api/lookup/barcode/:code', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const ipKey = req.ip || 'unknown';
    if (isLookupRateLimited(ipKey)) {
      res.status(429).json({ error: 'Troppe ricerche ravvicinate. Attendi qualche secondo.' });
      return;
    }
    const kindRaw = typeof req.query.kind === 'string' ? req.query.kind : 'auto';
    const kind = kindRaw === 'book' || kindRaw === 'music' ? kindRaw : 'auto';
    recordLookupRequest(ipKey);
    try {
      const result = await lookupByBarcode(req.params.code, kind);
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Codice a barre non valido.' });
    }
  });

  app.get('/api/lookup/search', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const ipKey = req.ip || 'unknown';
    if (isLookupRateLimited(ipKey)) {
      res.status(429).json({ error: 'Troppe ricerche ravvicinate. Attendi qualche secondo.' });
      return;
    }
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    const kind = req.query.kind === 'music' ? 'music' : 'book';
    recordLookupRequest(ipKey);
    try {
      const results = await searchCatalogByText(q, kind);
      res.json({ results });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Parametri ricerca non validi.' });
    }
  });

  app.post('/api/lookup/save-cover', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const ipKey = req.ip || 'unknown';
    if (isLookupRateLimited(ipKey)) {
      res.status(429).json({ error: 'Troppe richieste ravvicinate. Attendi qualche secondo.' });
      return;
    }
    const parsed = z.object({ coverUrl: z.string().url().max(600) }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'URL copertina non valido.' });
      return;
    }
    recordLookupRequest(ipKey);
    try {
      const imageUrl = await downloadAndSaveCoverImage(parsed.data.coverUrl, UPLOADS_DIR);
      res.json({ imageUrl });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Impossibile salvare la copertina.' });
    }
  });

  // Assets & Warranties
  app.post('/api/assets', (req, res) => {
    const parsed = assetInputSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Dati impianto o elettrodomestico non validi' });
      return;
    }
    const asset = {
      id: newId('ast'),
      ...parsed.data,
      createdAt: new Date().toISOString(),
    };
    db.assets.unshift(asset);
    if (asset.documentIds && asset.documentIds.length > 0) {
      db.documents = db.documents.map((d) =>
        asset.documentIds!.includes(d.id) && !d.assetId ? { ...d, assetId: asset.id } : d,
      );
    }
    saveDatabase(db);
    res.status(201).json(asset);
  });

  app.put('/api/assets/:id', (req, res) => {
    const idx = db.assets.findIndex((a) => a.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Bene non trovato' });
      return;
    }
    const parsed = assetInputSchema.partial().safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Dati aggiornamento non validi' });
      return;
    }
    const prevAsset = db.assets[idx];
    const nextAsset = { ...prevAsset, ...parsed.data };
    db.assets[idx] = nextAsset;

    if (parsed.data.documentIds !== undefined) {
      const nextSet = new Set(parsed.data.documentIds);
      db.documents = db.documents.map((d) => {
        if (nextSet.has(d.id)) {
          return { ...d, assetId: nextAsset.id };
        }
        if (d.assetId === nextAsset.id) {
          return { ...d, assetId: undefined };
        }
        return d;
      });
    }

    saveDatabase(db);
    res.json(db.assets[idx]);
  });

  app.delete('/api/assets/:id', (req, res) => {
    const id = req.params.id;
    db.assets = db.assets.filter((a) => a.id !== id);
    db.maintenanceTasks = db.maintenanceTasks.map((t) => (t.assetId === id ? { ...t, assetId: undefined } : t));
    db.documents = db.documents.map((d) => (d.assetId === id ? { ...d, assetId: undefined } : d));
    db.systems = db.systems.map((sys) => ({
      ...sys,
      assetIds: sys.assetIds?.filter((aId) => aId !== id),
    }));
    saveDatabase(db);
    res.json({ ok: true });
  });

  // Maintenance Tasks
  app.post('/api/maintenance', (req, res) => {
    const parsed = taskInputSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Dati manutenzione non validi' });
      return;
    }
    const d = parsed.data;
    const task = {
      id: newId('tsk'),
      title: d.title,
      description: d.description,
      maintenanceType: d.maintenanceType || 'ordinaria',
      frequency: d.frequency,
      nextDueDate: d.nextDueDate,
      lastCompletedDate: d.lastCompletedDate,
      systemId: d.systemId || undefined,
      assetId: d.assetId || undefined,
      roomId: d.roomId || undefined,
      maintainerId: d.maintainerId || undefined,
      estimatedCostEur: d.estimatedCostEur,
      priority: d.priority,
      createdAt: new Date().toISOString(),
    };
    db.maintenanceTasks.push(task);
    saveDatabase(db);
    res.status(201).json(task);
  });

  app.put('/api/maintenance/:id', (req, res) => {
    const idx = db.maintenanceTasks.findIndex((t) => t.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Attività non trovata' });
      return;
    }
    const parsed = taskInputSchema.partial().safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Dati aggiornamento attività non validi' });
      return;
    }
    const curr = db.maintenanceTasks[idx];
    const d = parsed.data;
    db.maintenanceTasks[idx] = {
      ...curr,
      ...d,
      maintenanceType: d.maintenanceType ?? curr.maintenanceType ?? 'ordinaria',
      systemId: d.systemId === null ? undefined : d.systemId !== undefined ? d.systemId || undefined : curr.systemId,
      assetId: d.assetId === null ? undefined : d.assetId !== undefined ? d.assetId || undefined : curr.assetId,
      roomId: d.roomId === null ? undefined : d.roomId !== undefined ? d.roomId || undefined : curr.roomId,
      maintainerId:
        d.maintainerId === null ? undefined : d.maintainerId !== undefined ? d.maintainerId || undefined : curr.maintainerId,
    };
    saveDatabase(db);
    res.json(db.maintenanceTasks[idx]);
  });

  app.post('/api/maintenance/:id/complete', (req, res) => {
    const idx = db.maintenanceTasks.findIndex((t) => t.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Attività non trovata' });
      return;
    }
    const bodySchema = z.object({
      completedDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      costEur: z.number().nonnegative().max(1000000).optional(),
      maintainerName: z.string().max(160).optional(),
      notes: z.string().max(1000).optional(),
    });
    const parsed = bodySchema.safeParse(req.body || {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Dati completamento non validi' });
      return;
    }
    const task = db.maintenanceTasks[idx];
    const completedDate = parsed.data.completedDate || todayLocalISO();
    const maintainer = db.maintainers.find((m) => m.id === task.maintainerId);
    const log = {
      id: newId('log'),
      taskId: task.id,
      taskTitle: task.title,
      maintenanceType: task.maintenanceType || 'ordinaria',
      systemId: task.systemId,
      completedDate,
      costEur: parsed.data.costEur ?? task.estimatedCostEur,
      maintainerName: parsed.data.maintainerName || maintainer?.companyName || 'Fai da te',
      notes: parsed.data.notes,
    };
    db.maintenanceLogs.unshift(log);

    task.lastCompletedDate = completedDate;
    if (task.frequency !== 'una-tantum') {
      task.nextDueDate = advanceDateByFrequency(completedDate, task.frequency);
    }
    saveDatabase(db);
    res.json({ task, log });
  });

  app.delete('/api/maintenance/:id', (req, res) => {
    db.maintenanceTasks = db.maintenanceTasks.filter((t) => t.id !== req.params.id);
    saveDatabase(db);
    res.json({ ok: true });
  });

  // Maintainers Directory
  app.post('/api/maintainers', (req, res) => {
    const parsed = maintainerInputSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Dati manutentore non validi' });
      return;
    }
    const m = {
      id: newId('mnt'),
      ...parsed.data,
      createdAt: new Date().toISOString(),
    };
    db.maintainers.push(m);
    saveDatabase(db);
    res.status(201).json(m);
  });

  app.put('/api/maintainers/:id', (req, res) => {
    const idx = db.maintainers.findIndex((m) => m.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Manutentore non trovato' });
      return;
    }
    const parsed = maintainerInputSchema.partial().safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Dati aggiornamento non validi' });
      return;
    }
    db.maintainers[idx] = { ...db.maintainers[idx], ...parsed.data };
    saveDatabase(db);
    res.json(db.maintainers[idx]);
  });

  app.delete('/api/maintainers/:id', (req, res) => {
    const id = req.params.id;
    db.maintainers = db.maintainers.filter((m) => m.id !== id);
    db.assets = db.assets.map((a) => (a.maintainerId === id ? { ...a, maintainerId: undefined } : a));
    db.maintenanceTasks = db.maintenanceTasks.map((t) => (t.maintainerId === id ? { ...t, maintainerId: undefined } : t));
    db.systems = db.systems.map((sys) => (sys.installerId === id ? { ...sys, installerId: undefined } : sys));
    saveDatabase(db);
    res.json({ ok: true });
  });

  // Documents & Manuals Vault (real file upload to DATA_DIR/uploads)
  app.post('/api/documents', upload.single('file'), (req, res) => {
    if (!req.file) {
      res.status(400).json({ error: 'Seleziona un file PDF o immagine da caricare' });
      return;
    }
    const allowedCategories = [
      'Manuale istruzioni',
      'Garanzia e ricevuta',
      'Impianto e certificazione',
      'Casa e catasto',
      'Planimetria',
      'Contratto e assicurazione',
    ];
    const title = typeof req.body.title === 'string' && req.body.title.trim()
      ? req.body.title.trim().slice(0, 180)
      : sanitizeDisplayFilename(req.file.originalname);
    const category = allowedCategories.includes(req.body.category)
      ? req.body.category
      : 'Manuale istruzioni';
    const roomId = typeof req.body.roomId === 'string' && req.body.roomId ? req.body.roomId : undefined;
    const assetId = typeof req.body.assetId === 'string' && req.body.assetId ? req.body.assetId : undefined;
    const itemId = typeof req.body.itemId === 'string' && req.body.itemId ? req.body.itemId : undefined;
    const notes = typeof req.body.notes === 'string' && req.body.notes.trim() ? req.body.notes.trim().slice(0, 1000) : undefined;

    const doc = {
      id: newId('doc'),
      title,
      category,
      fileName: req.file.filename,
      originalName: sanitizeDisplayFilename(req.file.originalname),
      mimeType: req.file.mimetype,
      sizeBytes: req.file.size,
      url: `/api/files/${encodeURIComponent(req.file.filename)}`,
      roomId,
      assetId,
      itemId,
      uploadedAt: new Date().toISOString(),
      notes,
    };
    db.documents.unshift(doc);
    if (assetId) {
      const asset = db.assets.find((a) => a.id === assetId);
      if (asset) {
        asset.documentIds = Array.from(new Set([...(asset.documentIds || []), doc.id]));
      }
    }
    if (itemId) {
      const item = db.items.find((i) => i.id === itemId);
      if (item) {
        item.documentIds = Array.from(new Set([...(item.documentIds || []), doc.id]));
      }
    }
    saveDatabase(db);
    res.status(201).json({ document: doc, storage: getStorageStats() });
  });

  app.delete('/api/documents/:id', (req, res) => {
    const idx = db.documents.findIndex((d) => d.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Documento non trovato' });
      return;
    }
    const [removed] = db.documents.splice(idx, 1);
    db.assets = db.assets.map((a) => ({
      ...a,
      documentIds: a.documentIds?.filter((id) => id !== removed.id),
    }));
    db.items = db.items.map((i) => ({
      ...i,
      documentIds: i.documentIds?.filter((id) => id !== removed.id),
    }));
    db.systems = db.systems.map((sys) => ({
      ...sys,
      documentIds: sys.documentIds?.filter((id) => id !== removed.id),
    }));
    db.contracts = db.contracts.map((c) => ({
      ...c,
      documentIds: c.documentIds?.filter((id) => id !== removed.id),
    }));
    cleanupOrphanFile(db, removed.fileName);
    saveDatabase(db);
    res.json({ ok: true, storage: getStorageStats() });
  });

  // Vehicles (automobili, proprietario, foto, scadenze tagliandi/revisioni/assicurazione, storico)
  function addMonthsToISODate(dateStr: string, months: number): string {
    return addMonthsClampedISO(dateStr, months);
  }

  app.post('/api/vehicles', (req, res) => {
    const parsed = vehicleInputSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Compila marca, modello e targa validi' });
      return;
    }
    const now = new Date().toISOString();
    const d = parsed.data;
    const ownerUser = d.ownerUserId ? authStore.findById(d.ownerUserId) : undefined;
    const ownerName = ownerUser ? formatUserFullName(ownerUser) : d.ownerName?.trim() || undefined;
    const displayName = d.name?.trim() || `${d.brand.trim()} ${d.model.trim()}`.trim();

    const deadlines: DimoraDatabase['vehicles'][number]['deadlines'] = [];
    if (d.initialInsuranceExpiryDate) {
      deadlines.push({
        id: newId('vdl'),
        category: 'Assicurazione',
        title: 'Polizza RCA',
        dueDate: d.initialInsuranceExpiryDate,
        frequencyMonths: 12,
        provider: d.initialInsuranceProvider?.trim() || undefined,
        policyNumber: d.initialInsurancePolicyNumber?.trim() || undefined,
      });
    }
    if (d.initialRevisionDate) {
      deadlines.push({
        id: newId('vdl'),
        category: 'Revisione',
        title: 'Revisione periodica',
        dueDate: d.initialRevisionDate,
        frequencyMonths: 24,
      });
    }
    if (d.initialServiceDate) {
      deadlines.push({
        id: newId('vdl'),
        category: 'Tagliando',
        title: 'Tagliando ordinario',
        dueDate: d.initialServiceDate,
        frequencyMonths: 12,
      });
    }
    if (d.initialTaxDate) {
      deadlines.push({
        id: newId('vdl'),
        category: 'Bollo',
        title: 'Bollo auto',
        dueDate: d.initialTaxDate,
        frequencyMonths: 12,
      });
    }

    const vehicle = {
      id: newId('veh'),
      name: displayName,
      brand: d.brand.trim(),
      model: d.model.trim(),
      plate: d.plate.trim().toUpperCase(),
      year: d.year,
      fuel: d.fuel,
      color: d.color?.trim() || undefined,
      vin: d.vin?.trim().toUpperCase() || undefined,
      odometerKm: d.odometerKm,
      purchaseDate: d.purchaseDate || undefined,
      ownerUserId: ownerUser ? ownerUser.id : undefined,
      ownerName,
      notes: d.notes?.trim() || undefined,
      deadlines,
      logs: [],
      createdAt: now,
      updatedAt: now,
    };
    db.vehicles.push(vehicle);
    saveDatabase(db);
    res.status(201).json(vehicle);
  });

  app.put('/api/vehicles/:id', (req, res) => {
    const idx = db.vehicles.findIndex((v) => v.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Veicolo non trovato' });
      return;
    }
    const parsed = vehicleInputSchema
      .omit({
        initialInsuranceExpiryDate: true,
        initialInsuranceProvider: true,
        initialInsurancePolicyNumber: true,
        initialRevisionDate: true,
        initialServiceDate: true,
        initialTaxDate: true,
      })
      .partial()
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Dati aggiornamento veicolo non validi' });
      return;
    }
    const current = db.vehicles[idx];
    const p = parsed.data;

    let ownerUserId = current.ownerUserId;
    let ownerName = current.ownerName;
    if (p.ownerUserId !== undefined) {
      if (p.ownerUserId) {
        const found = authStore.findById(p.ownerUserId);
        ownerUserId = found ? found.id : undefined;
        ownerName = found ? formatUserFullName(found) : p.ownerName?.trim() || undefined;
      } else {
        ownerUserId = undefined;
        ownerName = p.ownerName !== undefined ? p.ownerName.trim() || undefined : undefined;
      }
    } else if (p.ownerName !== undefined) {
      ownerName = p.ownerName.trim() || undefined;
    }

    const brand = p.brand !== undefined ? p.brand.trim() : current.brand;
    const model = p.model !== undefined ? p.model.trim() : current.model;

    db.vehicles[idx] = {
      ...current,
      name: p.name !== undefined ? p.name.trim() || `${brand} ${model}`.trim() : current.name,
      brand,
      model,
      plate: p.plate !== undefined ? p.plate.trim().toUpperCase() : current.plate,
      year: p.year !== undefined ? p.year : current.year,
      fuel: p.fuel !== undefined ? p.fuel : current.fuel,
      color: p.color !== undefined ? p.color.trim() || undefined : current.color,
      vin: p.vin !== undefined ? p.vin.trim().toUpperCase() || undefined : current.vin,
      odometerKm: p.odometerKm !== undefined ? p.odometerKm : current.odometerKm,
      purchaseDate: p.purchaseDate !== undefined ? p.purchaseDate || undefined : current.purchaseDate,
      ownerUserId,
      ownerName,
      notes: p.notes !== undefined ? p.notes.trim() || undefined : current.notes,
      updatedAt: new Date().toISOString(),
    };
    saveDatabase(db);
    res.json(db.vehicles[idx]);
  });

  app.delete('/api/vehicles/:id', (req, res) => {
    const idx = db.vehicles.findIndex((v) => v.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Veicolo non trovato' });
      return;
    }
    const [removed] = db.vehicles.splice(idx, 1);
    const prevFile = extractUploadedFileName(removed.imageUrl);
    if (prevFile) cleanupOrphanFile(db, prevFile);
    saveDatabase(db);
    res.json({ ok: true, storage: getStorageStats() });
  });

  app.post('/api/vehicles/:id/image', uploadImage.single('image'), (req, res) => {
    const vehicle = db.vehicles.find((v) => v.id === req.params.id);
    if (!vehicle) {
      if (req.file) {
        const p = resolveSafeUploadPath(req.file.filename);
        if (p && fs.existsSync(p)) fs.unlinkSync(p);
      }
      res.status(404).json({ error: 'Veicolo non trovato' });
      return;
    }
    if (!req.file) {
      res.status(400).json({ error: 'Seleziona un file immagine (JPG, PNG, WebP o GIF)' });
      return;
    }
    const prevFile = extractUploadedFileName(vehicle.imageUrl);
    vehicle.imageUrl = `/api/files/${encodeURIComponent(req.file.filename)}`;
    vehicle.updatedAt = new Date().toISOString();
    if (prevFile) cleanupOrphanFile(db, prevFile);
    saveDatabase(db);
    res.json({ vehicle, storage: getStorageStats() });
  });

  app.delete('/api/vehicles/:id/image', (req, res) => {
    const vehicle = db.vehicles.find((v) => v.id === req.params.id);
    if (!vehicle) {
      res.status(404).json({ error: 'Veicolo non trovato' });
      return;
    }
    const prevFile = extractUploadedFileName(vehicle.imageUrl);
    delete vehicle.imageUrl;
    vehicle.updatedAt = new Date().toISOString();
    if (prevFile) cleanupOrphanFile(db, prevFile);
    saveDatabase(db);
    res.json({ vehicle, storage: getStorageStats() });
  });

  app.post('/api/vehicles/:id/deadlines', (req, res) => {
    const vehicle = db.vehicles.find((v) => v.id === req.params.id);
    if (!vehicle) {
      res.status(404).json({ error: 'Veicolo non trovato' });
      return;
    }
    const parsed = vehicleDeadlineInputSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Dati scadenza non validi' });
      return;
    }
    const p = parsed.data;
    const deadline = {
      id: newId('vdl'),
      category: p.category,
      title: p.title.trim(),
      dueDate: p.dueDate || undefined,
      dueKm: p.dueKm,
      frequencyMonths: p.frequencyMonths && p.frequencyMonths > 0 ? p.frequencyMonths : undefined,
      lastDoneDate: p.lastDoneDate || undefined,
      costEur: p.costEur,
      provider: p.provider?.trim() || undefined,
      policyNumber: p.policyNumber?.trim() || undefined,
      notes: p.notes?.trim() || undefined,
    };
    vehicle.deadlines.push(deadline);
    vehicle.updatedAt = new Date().toISOString();
    saveDatabase(db);
    res.status(201).json({ vehicle, deadline });
  });

  app.put('/api/vehicles/:id/deadlines/:deadlineId', (req, res) => {
    const vehicle = db.vehicles.find((v) => v.id === req.params.id);
    if (!vehicle) {
      res.status(404).json({ error: 'Veicolo non trovato' });
      return;
    }
    const dIdx = vehicle.deadlines.findIndex((dl) => dl.id === req.params.deadlineId);
    if (dIdx === -1) {
      res.status(404).json({ error: 'Scadenza non trovata' });
      return;
    }
    const parsed = vehicleDeadlineInputSchema.partial().safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Dati aggiornamento scadenza non validi' });
      return;
    }
    const curr = vehicle.deadlines[dIdx];
    const p = parsed.data;
    vehicle.deadlines[dIdx] = {
      ...curr,
      category: p.category ?? curr.category,
      title: p.title !== undefined ? p.title.trim() : curr.title,
      dueDate: p.dueDate !== undefined ? p.dueDate || undefined : curr.dueDate,
      dueKm: p.dueKm !== undefined ? p.dueKm : curr.dueKm,
      frequencyMonths:
        p.frequencyMonths !== undefined
          ? p.frequencyMonths > 0
            ? p.frequencyMonths
            : undefined
          : curr.frequencyMonths,
      lastDoneDate: p.lastDoneDate !== undefined ? p.lastDoneDate || undefined : curr.lastDoneDate,
      costEur: p.costEur !== undefined ? p.costEur : curr.costEur,
      provider: p.provider !== undefined ? p.provider.trim() || undefined : curr.provider,
      policyNumber: p.policyNumber !== undefined ? p.policyNumber.trim() || undefined : curr.policyNumber,
      notes: p.notes !== undefined ? p.notes.trim() || undefined : curr.notes,
    };
    vehicle.updatedAt = new Date().toISOString();
    saveDatabase(db);
    res.json({ vehicle, deadline: vehicle.deadlines[dIdx] });
  });

  app.delete('/api/vehicles/:id/deadlines/:deadlineId', (req, res) => {
    const vehicle = db.vehicles.find((v) => v.id === req.params.id);
    if (!vehicle) {
      res.status(404).json({ error: 'Veicolo non trovato' });
      return;
    }
    vehicle.deadlines = vehicle.deadlines.filter((dl) => dl.id !== req.params.deadlineId);
    vehicle.updatedAt = new Date().toISOString();
    saveDatabase(db);
    res.json({ vehicle });
  });

  app.post('/api/vehicles/:id/deadlines/:deadlineId/complete', (req, res) => {
    const vehicle = db.vehicles.find((v) => v.id === req.params.id);
    if (!vehicle) {
      res.status(404).json({ error: 'Veicolo non trovato' });
      return;
    }
    const deadline = vehicle.deadlines.find((dl) => dl.id === req.params.deadlineId);
    if (!deadline) {
      res.status(404).json({ error: 'Scadenza non trovata' });
      return;
    }
    const parsed = z
      .object({
        completedDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        odometerKm: z.number().int().nonnegative().max(2000000).optional(),
        costEur: z.number().nonnegative().max(1000000).optional(),
        provider: z.string().max(160).optional(),
        notes: z.string().max(1500).optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Dati completamento non validi' });
      return;
    }
    const completedDate = parsed.data.completedDate || todayLocalISO();
    const log = {
      id: newId('vlog'),
      deadlineId: deadline.id,
      category: deadline.category,
      title: deadline.title,
      completedDate,
      odometerKm: parsed.data.odometerKm ?? vehicle.odometerKm,
      costEur: parsed.data.costEur ?? deadline.costEur,
      provider: parsed.data.provider?.trim() || deadline.provider || undefined,
      notes: parsed.data.notes?.trim() || undefined,
    };
    vehicle.logs.unshift(log);

    if (parsed.data.odometerKm !== undefined && (vehicle.odometerKm === undefined || parsed.data.odometerKm > vehicle.odometerKm)) {
      vehicle.odometerKm = parsed.data.odometerKm;
    }
    if (parsed.data.costEur !== undefined) {
      deadline.costEur = parsed.data.costEur;
    }
    if (parsed.data.provider?.trim()) {
      deadline.provider = parsed.data.provider.trim();
    }

    deadline.lastDoneDate = completedDate;
    if (deadline.frequencyMonths && deadline.frequencyMonths > 0) {
      const baseDate = deadline.dueDate && deadline.dueDate > completedDate ? deadline.dueDate : completedDate;
      deadline.dueDate = addMonthsToISODate(baseDate, deadline.frequencyMonths);
    }
    vehicle.updatedAt = new Date().toISOString();
    saveDatabase(db);
    res.json({ vehicle, log });
  });

  app.post('/api/vehicles/:id/logs', (req, res) => {
    const vehicle = db.vehicles.find((v) => v.id === req.params.id);
    if (!vehicle) {
      res.status(404).json({ error: 'Veicolo non trovato' });
      return;
    }
    const parsed = vehicleLogInputSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Dati intervento non validi' });
      return;
    }
    const p = parsed.data;
    const log = {
      id: newId('vlog'),
      category: p.category,
      title: p.title.trim(),
      completedDate: p.completedDate,
      odometerKm: p.odometerKm,
      costEur: p.costEur,
      provider: p.provider?.trim() || undefined,
      notes: p.notes?.trim() || undefined,
    };
    vehicle.logs.unshift(log);
    if (p.odometerKm !== undefined && (vehicle.odometerKm === undefined || p.odometerKm > vehicle.odometerKm)) {
      vehicle.odometerKm = p.odometerKm;
    }
    vehicle.updatedAt = new Date().toISOString();
    saveDatabase(db);
    res.status(201).json({ vehicle, log });
  });

  app.delete('/api/vehicles/:id/logs/:logId', (req, res) => {
    const vehicle = db.vehicles.find((v) => v.id === req.params.id);
    if (!vehicle) {
      res.status(404).json({ error: 'Veicolo non trovato' });
      return;
    }
    vehicle.logs = vehicle.logs.filter((l) => l.id !== req.params.logId);
    vehicle.updatedAt = new Date().toISOString();
    saveDatabase(db);
    res.json({ vehicle });
  });

  // Home Systems (Impianti: elettrico, idraulico, radiante, fotovoltaico, rete, ecc.)
  app.post('/api/systems', (req, res) => {
    const parsed = homeSystemInputSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Compila nome e tipologia dell’impianto' });
      return;
    }
    const now = new Date().toISOString();
    const p = parsed.data;
    const system = {
      id: newId('sys'),
      name: p.name.trim(),
      type: p.type,
      summary: p.summary?.trim() || undefined,
      installDate: p.installDate || undefined,
      installerId: p.installerId || undefined,
      roomIds: p.roomIds ? Array.from(new Set(p.roomIds.filter(Boolean))) : [],
      assetIds: p.assetIds ? Array.from(new Set(p.assetIds.filter(Boolean))) : [],
      documentIds: p.documentIds ? Array.from(new Set(p.documentIds.filter(Boolean))) : [],
      emergencyInfo: p.emergencyInfo?.trim() || undefined,
      keySpecs: p.keySpecs || {},
      mapRows: [],
      photos: [],
      notes: p.notes?.trim() || undefined,
      createdAt: now,
      updatedAt: now,
    };
    db.systems.push(system);
    saveDatabase(db);
    res.status(201).json(system);
  });

  app.put('/api/systems/:id', (req, res) => {
    const idx = db.systems.findIndex((s) => s.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Impianto non trovato' });
      return;
    }
    const parsed = homeSystemInputSchema.partial().safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Dati aggiornamento impianto non validi' });
      return;
    }
    const curr = db.systems[idx];
    const p = parsed.data;
    db.systems[idx] = {
      ...curr,
      name: p.name !== undefined ? p.name.trim() : curr.name,
      type: p.type ?? curr.type,
      summary: p.summary !== undefined ? p.summary.trim() || undefined : curr.summary,
      installDate: p.installDate !== undefined ? p.installDate || undefined : curr.installDate,
      installerId: p.installerId !== undefined ? p.installerId || undefined : curr.installerId,
      roomIds: p.roomIds !== undefined ? Array.from(new Set(p.roomIds.filter(Boolean))) : curr.roomIds,
      assetIds: p.assetIds !== undefined ? Array.from(new Set(p.assetIds.filter(Boolean))) : curr.assetIds,
      documentIds:
        p.documentIds !== undefined ? Array.from(new Set(p.documentIds.filter(Boolean))) : curr.documentIds,
      emergencyInfo: p.emergencyInfo !== undefined ? p.emergencyInfo.trim() || undefined : curr.emergencyInfo,
      keySpecs: p.keySpecs !== undefined ? p.keySpecs : curr.keySpecs,
      notes: p.notes !== undefined ? p.notes.trim() || undefined : curr.notes,
      updatedAt: new Date().toISOString(),
    };
    saveDatabase(db);
    res.json(db.systems[idx]);
  });

  app.delete('/api/systems/:id', (req, res) => {
    const idx = db.systems.findIndex((s) => s.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Impianto non trovato' });
      return;
    }
    const [removed] = db.systems.splice(idx, 1);
    for (const photo of removed.photos || []) {
      const fileName = extractUploadedFileName(photo.imageUrl);
      if (fileName) cleanupOrphanFile(db, fileName);
    }
    db.maintenanceTasks = db.maintenanceTasks.map((t) =>
      t.systemId === removed.id ? { ...t, systemId: undefined } : t,
    );
    db.maintenanceLogs = db.maintenanceLogs.map((l) =>
      l.systemId === removed.id ? { ...l, systemId: undefined } : l,
    );
    vaultStore.clearSystemReferences(removed.id);
    saveDatabase(db);
    res.json({ ok: true, storage: getStorageStats() });
  });

  // Encrypted Device Accounts Vault (Master Password, Admin only, never stored in db.json)
  const vaultCategorySchema = z.enum([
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

  const vaultHostSchema = z
    .string()
    .max(300)
    .refine((v) => {
      const t = v.trim();
      if (!t) return true;
      if (/^javascript:/i.test(t) || /^data:/i.test(t)) return false;
      return true;
    }, 'Indirizzo non valido');

  const vaultEntryCreateSchema = z.object({
    title: z.string().min(1).max(140),
    category: vaultCategorySchema,
    systemId: z.string().max(80).optional().or(z.literal('')),
    roomId: z.string().max(80).optional().or(z.literal('')),
    hostOrUrl: vaultHostSchema.optional().or(z.literal('')),
    username: z.string().max(200).optional().or(z.literal('')),
    ssid: z.string().max(100).optional().or(z.literal('')),
    wifiSecurity: z.enum(['WPA', 'WEP', 'nopass']).optional(),
    password: z.string().max(500).optional(),
    pin: z.string().max(100).optional(),
    secretNotes: z.string().max(4000).optional(),
  });

  const vaultEntryUpdateSchema = z.object({
    title: z.string().min(1).max(140).optional(),
    category: vaultCategorySchema.optional(),
    systemId: z.string().max(80).nullable().optional(),
    roomId: z.string().max(80).nullable().optional(),
    hostOrUrl: vaultHostSchema.nullable().optional(),
    username: z.string().max(200).nullable().optional(),
    ssid: z.string().max(100).nullable().optional(),
    wifiSecurity: z.enum(['WPA', 'WEP', 'nopass']).optional(),
    password: z.string().max(500).optional(),
    clearPassword: z.boolean().optional(),
    pin: z.string().max(100).optional(),
    clearPin: z.boolean().optional(),
    secretNotes: z.string().max(4000).optional(),
    clearSecretNotes: z.boolean().optional(),
  });

  app.get('/api/vault/status', requireAdmin, (req: AuthenticatedRequest, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const initialized = vaultStore.isInitialized();
    const expiresAt = initialized ? vaultStore.getUnlockExpiry(req.authToken!, req.authUser!.id) : null;
    const entries = vaultStore.listPublicEntries();
    res.json({
      initialized,
      unlocked: Boolean(expiresAt),
      expiresAt,
      entryCount: entries.length,
      entries,
    });
  });

  app.post('/api/vault/setup', requireAdmin, (req: AuthenticatedRequest, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const parsed = z.object({ masterPassword: z.string().min(10).max(256) }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'La Master Password deve avere almeno 10 caratteri.' });
      return;
    }
    try {
      const expiresAt = vaultStore.initialize(parsed.data.masterPassword, req.authToken!, req.authUser!.id);
      res.status(201).json({ ok: true, unlocked: true, expiresAt });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Errore inizializzazione cassaforte' });
    }
  });

  app.post('/api/vault/unlock', requireAdmin, (req: AuthenticatedRequest, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const ipKey = req.ip || 'unknown';
    if (vaultStore.isUnlockRateLimited(ipKey)) {
      res.status(429).json({ error: 'Troppi tentativi errati. Riprova tra qualche minuto.' });
      return;
    }
    const parsed = z.object({ masterPassword: z.string().min(1).max(256) }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Inserisci la Master Password.' });
      return;
    }
    try {
      const expiresAt = vaultStore.unlock(parsed.data.masterPassword, req.authToken!, req.authUser!.id);
      vaultStore.clearUnlockFailures(ipKey);
      res.json({ ok: true, unlocked: true, expiresAt });
    } catch (err) {
      vaultStore.recordUnlockFailure(ipKey);
      res.status(401).json({ error: err instanceof Error ? err.message : 'Master Password non corretta.' });
    }
  });

  app.post('/api/vault/lock', requireAdmin, (req: AuthenticatedRequest, res) => {
    res.setHeader('Cache-Control', 'no-store');
    vaultStore.lockSession(req.authToken!);
    res.json({ ok: true, unlocked: false, expiresAt: null });
  });

  app.post('/api/vault/change-master-password', requireAdmin, (req: AuthenticatedRequest, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const ipKey = req.ip || 'unknown';
    if (vaultStore.isUnlockRateLimited(ipKey)) {
      res.status(429).json({ error: 'Troppi tentativi errati. Riprova tra qualche minuto.' });
      return;
    }
    const parsed = z
      .object({
        currentPassword: z.string().min(1).max(256),
        newPassword: z.string().min(10).max(256),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'La nuova Master Password deve avere almeno 10 caratteri.' });
      return;
    }
    try {
      const expiresAt = vaultStore.changeMasterPassword(
        parsed.data.currentPassword,
        parsed.data.newPassword,
        req.authToken!,
        req.authUser!.id,
      );
      vaultStore.clearUnlockFailures(ipKey);
      res.json({ ok: true, expiresAt });
    } catch (err) {
      vaultStore.recordUnlockFailure(ipKey);
      res.status(400).json({ error: err instanceof Error ? err.message : 'Errore cambio Master Password.' });
    }
  });

  app.post('/api/vault/entries', requireAdmin, (req: AuthenticatedRequest, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const parsed = vaultEntryCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Controlla i dati inseriti (titolo e categoria obbligatori).' });
      return;
    }
    const systemId = parsed.data.systemId || undefined;
    if (systemId && !db.systems.some((s) => s.id === systemId)) {
      res.status(400).json({ error: 'Impianto collegato non trovato.' });
      return;
    }
    const roomId = parsed.data.roomId || undefined;
    if (roomId && !db.rooms.some((r) => r.id === roomId)) {
      res.status(400).json({ error: 'Stanza collegata non trovata.' });
      return;
    }
    try {
      const entry = vaultStore.createEntry(req.authToken!, req.authUser!.id, {
        ...parsed.data,
        systemId,
        roomId,
      });
      res.status(201).json({ entry });
    } catch (err) {
      res.status(423).json({ error: err instanceof Error ? err.message : 'Cassaforte bloccata.' });
    }
  });

  app.put('/api/vault/entries/:id', requireAdmin, (req: AuthenticatedRequest, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const parsed = vaultEntryUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Dati account non validi.' });
      return;
    }
    const systemId =
      parsed.data.systemId === undefined
        ? undefined
        : parsed.data.systemId === null || parsed.data.systemId === ''
          ? null
          : parsed.data.systemId;
    if (systemId && !db.systems.some((s) => s.id === systemId)) {
      res.status(400).json({ error: 'Impianto collegato non trovato.' });
      return;
    }
    const roomId =
      parsed.data.roomId === undefined
        ? undefined
        : parsed.data.roomId === null || parsed.data.roomId === ''
          ? null
          : parsed.data.roomId;
    if (roomId && !db.rooms.some((r) => r.id === roomId)) {
      res.status(400).json({ error: 'Stanza collegata non trovata.' });
      return;
    }
    try {
      const entry = vaultStore.updateEntry(req.authToken!, req.authUser!.id, req.params.id, {
        ...parsed.data,
        systemId,
        roomId,
      });
      res.json({ entry });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Errore aggiornamento voce.';
      res.status(/bloccata|Sblocca/i.test(msg) ? 423 : 404).json({ error: msg });
    }
  });

  app.post('/api/vault/entries/:id/reveal', requireAdmin, (req: AuthenticatedRequest, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const result = vaultStore.revealEntry(req.authToken!, req.authUser!.id, req.params.id);
      res.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Impossibile decifrare la voce.';
      res.status(/bloccata|Sblocca/i.test(msg) ? 423 : 404).json({ error: msg });
    }
  });

  app.delete('/api/vault/entries/:id', requireAdmin, (req: AuthenticatedRequest, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      vaultStore.deleteEntry(req.authToken!, req.authUser!.id, req.params.id);
      res.json({ ok: true });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Impossibile eliminare la voce.';
      res.status(/bloccata|Sblocca/i.test(msg) ? 423 : 404).json({ error: msg });
    }
  });

  app.post('/api/systems/:id/map-rows', (req, res) => {
    const system = db.systems.find((s) => s.id === req.params.id);
    if (!system) {
      res.status(404).json({ error: 'Impianto non trovato' });
      return;
    }
    const parsed = homeSystemMapRowInputSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Compila la descrizione della riga tecnica' });
      return;
    }
    const p = parsed.data;
    const row = {
      id: newId('srow'),
      code: p.code?.trim() || undefined,
      label: p.label.trim(),
      roomId: p.roomId || undefined,
      zone: p.zone?.trim() || undefined,
      spec: p.spec?.trim() || undefined,
      notes: p.notes?.trim() || undefined,
    };
    system.mapRows.push(row);
    system.updatedAt = new Date().toISOString();
    saveDatabase(db);
    res.status(201).json({ system, row });
  });

  app.put('/api/systems/:id/map-rows/:rowId', (req, res) => {
    const system = db.systems.find((s) => s.id === req.params.id);
    if (!system) {
      res.status(404).json({ error: 'Impianto non trovato' });
      return;
    }
    const rIdx = system.mapRows.findIndex((r) => r.id === req.params.rowId);
    if (rIdx === -1) {
      res.status(404).json({ error: 'Riga non trovata' });
      return;
    }
    const parsed = homeSystemMapRowInputSchema.partial().safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Dati aggiornamento riga non validi' });
      return;
    }
    const curr = system.mapRows[rIdx];
    const p = parsed.data;
    system.mapRows[rIdx] = {
      ...curr,
      code: p.code !== undefined ? p.code.trim() || undefined : curr.code,
      label: p.label !== undefined ? p.label.trim() : curr.label,
      roomId: p.roomId !== undefined ? p.roomId || undefined : curr.roomId,
      zone: p.zone !== undefined ? p.zone.trim() || undefined : curr.zone,
      spec: p.spec !== undefined ? p.spec.trim() || undefined : curr.spec,
      notes: p.notes !== undefined ? p.notes.trim() || undefined : curr.notes,
    };
    system.updatedAt = new Date().toISOString();
    saveDatabase(db);
    res.json({ system, row: system.mapRows[rIdx] });
  });

  app.delete('/api/systems/:id/map-rows/:rowId', (req, res) => {
    const system = db.systems.find((s) => s.id === req.params.id);
    if (!system) {
      res.status(404).json({ error: 'Impianto non trovato' });
      return;
    }
    system.mapRows = system.mapRows.filter((r) => r.id !== req.params.rowId);
    system.updatedAt = new Date().toISOString();
    saveDatabase(db);
    res.json({ system });
  });

  app.post('/api/systems/:id/photos', uploadImage.single('image'), (req, res) => {
    const system = db.systems.find((s) => s.id === req.params.id);
    if (!system) {
      if (req.file) {
        const p = resolveSafeUploadPath(req.file.filename);
        if (p && fs.existsSync(p)) fs.unlinkSync(p);
      }
      res.status(404).json({ error: 'Impianto non trovato' });
      return;
    }
    if (!req.file) {
      res.status(400).json({ error: 'Seleziona un file immagine (JPG, PNG, WebP o GIF)' });
      return;
    }
    const title =
      typeof req.body.title === 'string' && req.body.title.trim()
        ? req.body.title.trim().slice(0, 140)
        : sanitizeDisplayFilename(req.file.originalname);
    const roomId =
      typeof req.body.roomId === 'string' && req.body.roomId.trim()
        ? req.body.roomId.trim().slice(0, 80)
        : undefined;
    const takenDate =
      typeof req.body.takenDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.body.takenDate)
        ? req.body.takenDate
        : undefined;
    const notes =
      typeof req.body.notes === 'string' && req.body.notes.trim()
        ? req.body.notes.trim().slice(0, 1000)
        : undefined;

    const photo = {
      id: newId('sphoto'),
      title,
      imageUrl: `/api/files/${encodeURIComponent(req.file.filename)}`,
      roomId,
      takenDate,
      notes,
    };
    system.photos.unshift(photo);
    system.updatedAt = new Date().toISOString();
    saveDatabase(db);
    res.status(201).json({ system, photo, storage: getStorageStats() });
  });

  app.delete('/api/systems/:id/photos/:photoId', (req, res) => {
    const system = db.systems.find((s) => s.id === req.params.id);
    if (!system) {
      res.status(404).json({ error: 'Impianto non trovato' });
      return;
    }
    const target = system.photos.find((p) => p.id === req.params.photoId);
    if (!target) {
      res.status(404).json({ error: 'Foto non trovata' });
      return;
    }
    system.photos = system.photos.filter((p) => p.id !== req.params.photoId);
    const fileName = extractUploadedFileName(target.imageUrl);
    if (fileName) cleanupOrphanFile(db, fileName);
    system.updatedAt = new Date().toISOString();
    saveDatabase(db);
    res.json({ system, storage: getStorageStats() });
  });

  // Contracts & Utilities (Contratti, utenze, tasse, mutuo, assicurazione casa)
  const CONTRACT_FREQ_MONTHS: Record<string, number> = {
    mensile: 1,
    bimestrale: 2,
    trimestrale: 3,
    semestrale: 6,
    annuale: 12,
  };

  app.post('/api/contracts', (req, res) => {
    const parsed = contractInputSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Compila i dati obbligatori del contratto (nome, categoria, fornitore, frequenza)' });
      return;
    }
    const d = parsed.data;
    const now = new Date().toISOString();
    const ownerUser = d.ownerUserId ? authStore.findById(d.ownerUserId) : undefined;
    const ownerName = ownerUser ? formatUserFullName(ownerUser) : d.ownerName?.trim() || undefined;
    const validDocIds = Array.isArray(d.documentIds)
      ? d.documentIds.filter((id) => db.documents.some((doc) => doc.id === id))
      : [];

    const contract: DimoraDatabase['contracts'][number] = {
      id: `ctr-${crypto.randomUUID().slice(0, 8)}`,
      name: d.name.trim(),
      category: d.category,
      provider: d.provider.trim(),
      planName: d.planName?.trim() || undefined,
      contractCode: d.contractCode?.trim() || undefined,
      meterCode: d.meterCode?.trim() || undefined,
      ownerUserId: ownerUser?.id,
      ownerName,
      status: d.status || 'attivo',
      amountEur: d.amountEur,
      frequency: d.frequency,
      paymentMethod: d.paymentMethod?.trim() || undefined,
      startDate: d.startDate || undefined,
      nextDueDate: d.nextDueDate || undefined,
      renewalDate: d.renewalDate || undefined,
      noticeDays: d.noticeDays,
      supportPhone: d.supportPhone?.trim() || undefined,
      supportEmail: d.supportEmail?.trim() || undefined,
      portalUrl: d.portalUrl?.trim() || undefined,
      documentIds: validDocIds,
      payments: [],
      notes: d.notes?.trim() || undefined,
      createdAt: now,
      updatedAt: now,
    };
    db.contracts.push(contract);
    saveDatabase(db);
    res.status(201).json(contract);
  });

  app.put('/api/contracts/:id', (req, res) => {
    const contract = db.contracts.find((c) => c.id === req.params.id);
    if (!contract) {
      res.status(404).json({ error: 'Contratto non trovato' });
      return;
    }
    const parsed = contractInputSchema.partial().safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Dati contratto non validi' });
      return;
    }
    const d = parsed.data;
    if (d.name !== undefined) contract.name = d.name.trim();
    if (d.category !== undefined) contract.category = d.category;
    if (d.provider !== undefined) contract.provider = d.provider.trim();
    if (d.planName !== undefined) contract.planName = d.planName.trim() || undefined;
    if (d.contractCode !== undefined) contract.contractCode = d.contractCode.trim() || undefined;
    if (d.meterCode !== undefined) contract.meterCode = d.meterCode.trim() || undefined;
    if (d.ownerUserId !== undefined) {
      if (d.ownerUserId) {
        const ownerUser = authStore.findById(d.ownerUserId);
        if (ownerUser) {
          contract.ownerUserId = ownerUser.id;
          contract.ownerName = formatUserFullName(ownerUser);
        }
      } else {
        contract.ownerUserId = undefined;
        if (d.ownerName !== undefined) contract.ownerName = d.ownerName.trim() || undefined;
      }
    } else if (d.ownerName !== undefined && !contract.ownerUserId) {
      contract.ownerName = d.ownerName.trim() || undefined;
    }
    if (d.status !== undefined) contract.status = d.status;
    if (d.amountEur !== undefined) contract.amountEur = d.amountEur;
    if (d.frequency !== undefined) contract.frequency = d.frequency;
    if (d.paymentMethod !== undefined) contract.paymentMethod = d.paymentMethod.trim() || undefined;
    if (d.startDate !== undefined) contract.startDate = d.startDate || undefined;
    if (d.nextDueDate !== undefined) contract.nextDueDate = d.nextDueDate || undefined;
    if (d.renewalDate !== undefined) contract.renewalDate = d.renewalDate || undefined;
    if (d.noticeDays !== undefined) contract.noticeDays = d.noticeDays;
    if (d.supportPhone !== undefined) contract.supportPhone = d.supportPhone.trim() || undefined;
    if (d.supportEmail !== undefined) contract.supportEmail = d.supportEmail.trim() || undefined;
    if (d.portalUrl !== undefined) contract.portalUrl = d.portalUrl.trim() || undefined;
    if (d.documentIds !== undefined) {
      contract.documentIds = d.documentIds.filter((id) => db.documents.some((doc) => doc.id === id));
    }
    if (d.notes !== undefined) contract.notes = d.notes.trim() || undefined;
    contract.updatedAt = new Date().toISOString();
    saveDatabase(db);
    res.json(contract);
  });

  app.delete('/api/contracts/:id', (req, res) => {
    const idx = db.contracts.findIndex((c) => c.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Contratto non trovato' });
      return;
    }
    db.contracts.splice(idx, 1);
    saveDatabase(db);
    res.json({ ok: true });
  });

  app.post('/api/contracts/:id/payments', (req, res) => {
    const contract = db.contracts.find((c) => c.id === req.params.id);
    if (!contract) {
      res.status(404).json({ error: 'Contratto non trovato' });
      return;
    }
    const parsed = contractPaymentInputSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Inserisci data e importo validi' });
      return;
    }
    const d = parsed.data;
    const payment: DimoraDatabase['contracts'][number]['payments'][number] = {
      id: `pay-${crypto.randomUUID().slice(0, 8)}`,
      date: d.date,
      amountEur: d.amountEur,
      reference: d.reference?.trim() || undefined,
      notes: d.notes?.trim() || undefined,
    };
    if (!Array.isArray(contract.payments)) contract.payments = [];
    contract.payments.unshift(payment);
    contract.payments.sort((a, b) => b.date.localeCompare(a.date));

    if (d.advanceNextDueDate && contract.frequency !== 'una-tantum') {
      const months = CONTRACT_FREQ_MONTHS[contract.frequency];
      if (months) {
        const baseDate = contract.nextDueDate || d.date;
        contract.nextDueDate = addMonthsToISODate(baseDate, months);
      }
    }
    contract.updatedAt = new Date().toISOString();
    saveDatabase(db);
    res.status(201).json({ contract, payment });
  });

  app.delete('/api/contracts/:id/payments/:paymentId', (req, res) => {
    const contract = db.contracts.find((c) => c.id === req.params.id);
    if (!contract) {
      res.status(404).json({ error: 'Contratto non trovato' });
      return;
    }
    const before = (contract.payments || []).length;
    contract.payments = (contract.payments || []).filter((p) => p.id !== req.params.paymentId);
    if (contract.payments.length === before) {
      res.status(404).json({ error: 'Pagamento non trovato' });
      return;
    }
    contract.updatedAt = new Date().toISOString();
    saveDatabase(db);
    res.json({ contract });
  });

  // Backup export & import (Admin only)
  app.get('/api/backup/export', requireAdmin, (_req, res) => {
    const dateStamp = todayLocalISO();
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Disposition', `attachment; filename="home-deck-backup-${dateStamp}.json"`);
    res.send(JSON.stringify(db, null, 2));
  });

  app.get('/api/backup/export-full', requireAdmin, (_req, res) => {
    try {
      const dateStamp = todayLocalISO();
      const { buffer } = createFullBackupArchive({
        dataDir: DATA_DIR,
        uploadsDir: UPLOADS_DIR,
        db,
      });
      res.setHeader('Content-Type', 'application/gzip');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Content-Disposition', `attachment; filename="home-deck-backup-completo-${dateStamp}.tar.gz"`);
      res.setHeader('Content-Length', String(buffer.length));
      res.send(buffer);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Impossibile creare il backup completo.',
      });
    }
  });

  app.post('/api/backup/import', requireAdmin, (req, res) => {
    const parsed = backupDatabaseSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'File di backup non valido o struttura incompatibile' });
      return;
    }
    db = {
      ...(parsed.data as DimoraDatabase),
      storageContainers: Array.isArray(parsed.data.storageContainers)
        ? parsed.data.storageContainers
        : [],
      vehicles: Array.isArray(parsed.data.vehicles) ? parsed.data.vehicles : [],
      systems: Array.isArray(parsed.data.systems) ? parsed.data.systems : [],
      contracts: Array.isArray(parsed.data.contracts) ? parsed.data.contracts : [],
    };
    syncOwnerNamesFromIds();
    saveDatabase(db);
    res.json({ db, storage: getStorageStats() });
  });

  app.post('/api/backup/import-full', requireAdmin, uploadBackup.single('file'), (req: AuthenticatedRequest, res) => {
    if (!req.file || !req.file.buffer) {
      res.status(400).json({ error: 'Seleziona un archivio di backup completo (.tar.gz).' });
      return;
    }
    const previousEmail = req.authUser?.email.toLowerCase();
    try {
      const result = applyFullBackupBuffer(req.file.buffer);
      let nextToken: string | undefined;
      let reloginRequired = false;

      if (result.restoredUsers) {
        const matchingAdmin = previousEmail ? authStore.findByEmail(previousEmail) : undefined;
        if (matchingAdmin && matchingAdmin.role === 'admin') {
          nextToken = authStore.createSession(matchingAdmin.id);
          setAuthCookie(req, res, nextToken);
        } else {
          clearAuthCookie(req, res);
          reloginRequired = true;
        }
      }

      res.json({
        ok: true,
        ...result,
        reloginRequired,
        token: nextToken,
        storage: getStorageStats(),
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Ripristino del backup completo non riuscito.',
      });
    }
  });

  // Error handler (including multer upload errors)
  app.use((err: Error, req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) {
      next(err);
      return;
    }
    const status = err instanceof multer.MulterError ? 400 : 400;
    const isBackupRoute = req.path.startsWith('/api/backup/');
    const message =
      err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE'
        ? isBackupRoute
          ? 'Archivio di backup troppo grande (massimo 200 MB)'
          : 'File troppo grande (massimo 25 MB)'
        : err.message || 'Errore richiesta';
    res.status(status).json({ error: message });
  });

  // Mount Vite dev middleware in dev, or static dist in production Docker
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) {
        next();
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Home Deck server listening on http://0.0.0.0:${PORT} (DATA_DIR=${DATA_DIR})`);
    notificationStore.startScheduler(() => db, authStore);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Home Deck server:', err);
  process.exit(1);
});
