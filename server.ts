import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import multer from 'multer';
import { z } from 'zod';
import { createServer as createViteServer } from 'vite';
import { createSeedDatabase } from './server/seed.ts';
import type { DimoraDatabase, MaintenanceFrequency, StorageStats } from './src/types.ts';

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
  return JSON.parse(raw) as DimoraDatabase;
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
  return {
    dataDir: DATA_DIR,
    dbSizeBytes,
    uploadsCount,
    uploadsSizeBytes,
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

function advanceDateByFrequency(dateStr: string, frequency: MaintenanceFrequency): string {
  const base = new Date(`${dateStr}T12:00:00Z`);
  if (Number.isNaN(base.getTime())) {
    return new Date().toISOString().slice(0, 10);
  }
  const d = new Date(base);
  switch (frequency) {
    case 'mensile':
      d.setUTCMonth(d.getUTCMonth() + 1);
      break;
    case 'trimestrale':
      d.setUTCMonth(d.getUTCMonth() + 3);
      break;
    case 'semestrale':
      d.setUTCMonth(d.getUTCMonth() + 6);
      break;
    case 'annuale':
      d.setUTCFullYear(d.getUTCFullYear() + 1);
      break;
    case 'biennale':
      d.setUTCFullYear(d.getUTCFullYear() + 2);
      break;
    case 'una-tantum':
    default:
      break;
  }
  return d.toISOString().slice(0, 10);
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

const itemInputSchema = z.object({
  collectionId: z.string().min(1).max(80),
  name: z.string().min(1).max(180),
  roomId: z.string().max(80).optional(),
  quantity: z.number().int().nonnegative().max(1000000).default(1),
  valueEur: z.number().nonnegative().max(10000000).optional(),
  purchaseDate: z.string().max(20).optional(),
  notes: z.string().max(2000).optional(),
  imageUrl: safeUrlSchema.optional(),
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
  frequency: z.enum(['una-tantum', 'mensile', 'trimestrale', 'semestrale', 'annuale', 'biennale']),
  nextDueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  lastCompletedDate: z.string().max(20).optional(),
  assetId: z.string().max(80).optional(),
  roomId: z.string().max(80).optional(),
  maintainerId: z.string().max(80).optional(),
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
  ownerName: z.string().max(120).default(''),
  warningDaysAhead: z.number().int().min(7).max(365),
  currency: z.string().min(1).max(10).default('EUR'),
});

const backupDatabaseSchema = z.object({
  version: z.number().int().min(1),
  settings: settingsInputSchema,
  floorPlans: z.array(z.any()),
  rooms: z.array(z.any()),
  collections: z.array(z.any()),
  items: z.array(z.any()),
  assets: z.array(z.any()),
  maintenanceTasks: z.array(z.any()),
  maintenanceLogs: z.array(z.any()),
  maintainers: z.array(z.any()),
  documents: z.array(z.any()),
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

function sanitizeDisplayFilename(name: string): string {
  return path.basename(name).replace(/[\r\n"]/g, '_').slice(0, 140) || 'documento';
}

// Helper for checking floor plan reference cleanly
function isFileUsedByFloorPlan(db: DimoraDatabase, fileName: string): boolean {
  return db.floorPlans.some((p) => p.isUploadedFile && p.imageUrl === `/api/files/${encodeURIComponent(fileName)}`);
}

function cleanupOrphanFile(db: DimoraDatabase, fileName: string): void {
  if (!fileName) return;
  const usedInDocs = db.documents.some((d) => d.fileName === fileName);
  if (usedInDocs || isFileUsedByFloorPlan(db, fileName)) return;
  const safePath = resolveSafeUploadPath(fileName);
  if (safePath && fs.existsSync(safePath)) {
    fs.unlinkSync(safePath);
  }
}

async function startServer() {
  ensureDataDirs();
  let db = loadDatabase();

  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '10mb' }));

  // Basic security headers for all responses
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // Healthcheck for Docker & TrueNAS SCALE
  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      app: 'home-deck',
      dataDir: DATA_DIR,
      timestamp: new Date().toISOString(),
    });
  });

  // Bootstrap endpoint
  app.get('/api/bootstrap', (_req, res) => {
    res.json({
      db,
      storage: getStorageStats(),
    });
  });

  // Settings
  app.put('/api/settings', (req, res) => {
    const parsed = settingsInputSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Dati impostazioni non validi' });
      return;
    }
    db.settings = parsed.data;
    saveDatabase(db);
    res.json(db.settings);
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
    fp.imageUrl = `/api/files/${encodeURIComponent(req.file.filename)}`;
    fp.isUploadedFile = true;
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
    saveDatabase(db);
    res.json({ floorPlan: fp, storage: getStorageStats() });
  });

  app.delete('/api/floor-plans/:id', (req, res) => {
    const idx = db.floorPlans.findIndex((f) => f.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Planimetria non trovata' });
      return;
    }
    const [removed] = db.floorPlans.splice(idx, 1);
    db.rooms = db.rooms.filter((r) => r.floorPlanId !== removed.id);
    if (removed.isUploadedFile && removed.imageUrl.startsWith('/api/files/')) {
      const fn = decodeURIComponent(removed.imageUrl.replace('/api/files/', ''));
      cleanupOrphanFile(db, fn);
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
    // Clear dangling references safely
    db.items = db.items.map((i) => (i.roomId === roomId ? { ...i, roomId: undefined } : i));
    db.assets = db.assets.map((a) => (a.roomId === roomId ? { ...a, roomId: undefined } : a));
    db.maintenanceTasks = db.maintenanceTasks.map((t) => (t.roomId === roomId ? { ...t, roomId: undefined } : t));
    db.documents = db.documents.map((d) => (d.roomId === roomId ? { ...d, roomId: undefined } : d));
    saveDatabase(db);
    res.json({ ok: true });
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

  app.delete('/api/collections/:id', (req, res) => {
    const colId = req.params.id;
    db.collections = db.collections.filter((c) => c.id !== colId);
    db.items = db.items.filter((i) => i.collectionId !== colId);
    saveDatabase(db);
    res.json({ ok: true });
  });

  // Inventory Items
  app.post('/api/items', (req, res) => {
    const parsed = itemInputSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Dati elemento non validi' });
      return;
    }
    const now = new Date().toISOString();
    const item = {
      id: newId('item'),
      ...parsed.data,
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
    db.items[idx] = {
      ...db.items[idx],
      ...parsed.data,
      updatedAt: new Date().toISOString(),
    };
    saveDatabase(db);
    res.json(db.items[idx]);
  });

  app.delete('/api/items/:id', (req, res) => {
    db.items = db.items.filter((i) => i.id !== req.params.id);
    saveDatabase(db);
    res.json({ ok: true });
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
    const task = {
      id: newId('tsk'),
      ...parsed.data,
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
    db.maintenanceTasks[idx] = { ...db.maintenanceTasks[idx], ...parsed.data };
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
    const completedDate = parsed.data.completedDate || new Date().toISOString().slice(0, 10);
    const maintainer = db.maintainers.find((m) => m.id === task.maintainerId);
    const log = {
      id: newId('log'),
      taskId: task.id,
      taskTitle: task.title,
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
    cleanupOrphanFile(db, removed.fileName);
    saveDatabase(db);
    res.json({ ok: true, storage: getStorageStats() });
  });

  // Backup export & import
  app.get('/api/backup/export', (_req, res) => {
    const dateStamp = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="home-deck-backup-${dateStamp}.json"`);
    res.send(JSON.stringify(db, null, 2));
  });

  app.post('/api/backup/import', (req, res) => {
    const parsed = backupDatabaseSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'File di backup non valido o struttura incompatibile' });
      return;
    }
    db = parsed.data as DimoraDatabase;
    saveDatabase(db);
    res.json({ db, storage: getStorageStats() });
  });

  // Error handler (including multer upload errors)
  app.use((err: Error, _req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) {
      next(err);
      return;
    }
    const status = err instanceof multer.MulterError ? 400 : 400;
    const message =
      err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE'
        ? 'File troppo grande (massimo 25 MB)'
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
  });
}

startServer().catch((err) => {
  console.error('Failed to start Home Deck server:', err);
  process.exit(1);
});
