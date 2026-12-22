import type { AssetWarranty, CustomCollection, InventoryItem, MaintenanceFrequency, MaintenanceTask, MaintenanceType, Room } from '../types';

export function formatDateIT(dateStr?: string): string {
  if (!dateStr) return '—';
  const normalized = dateStr.length === 10 ? `${dateStr}T12:00:00` : dateStr;
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return dateStr;
  return new Intl.DateTimeFormat('it-IT', { day: '2-digit', month: 'short', year: 'numeric' }).format(d);
}

export function formatCurrency(value?: number, currency = 'EUR'): string {
  if (value === undefined || value === null || Number.isNaN(value)) return '—';
  return new Intl.NumberFormat('it-IT', {
    style: 'currency',
    currency,
    minimumFractionDigits: value % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(value);
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function todayISO(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function daysUntil(dateStr: string): number {
  const today = new Date(`${todayISO()}T12:00:00`);
  const target = new Date(`${dateStr.slice(0, 10)}T12:00:00`);
  return Math.round((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
}

export function getWarrantyExpiryDate(asset: AssetWarranty): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(asset.purchaseDate);
  if (!match) return asset.purchaseDate;
  const year = Number(match[1]);
  const monthIdx = Number(match[2]) - 1;
  const day = Number(match[3]);
  const totalMonths = year * 12 + monthIdx + asset.warrantyMonths;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonthIdx = ((totalMonths % 12) + 12) % 12;
  const daysInTargetMonth = new Date(Date.UTC(targetYear, targetMonthIdx + 1, 0)).getUTCDate();
  const clampedDay = Math.min(day, daysInTargetMonth);
  return `${targetYear}-${String(targetMonthIdx + 1).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;
}

export type WarrantyStatus = 'attiva' | 'scadenza' | 'scaduta';

export function getWarrantyInfo(asset: AssetWarranty, warningDays = 45): {
  expiryDate: string;
  daysLeft: number;
  status: WarrantyStatus;
  label: string;
} {
  const expiryDate = getWarrantyExpiryDate(asset);
  const daysLeft = daysUntil(expiryDate);
  if (daysLeft < 0) {
    return { expiryDate, daysLeft, status: 'scaduta', label: 'Scaduta' };
  }
  if (daysLeft <= warningDays) {
    return { expiryDate, daysLeft, status: 'scadenza', label: 'In scadenza' };
  }
  return { expiryDate, daysLeft, status: 'attiva', label: 'Attiva' };
}

export type TaskStatus = 'scaduta' | 'scadenza' | 'programmata' | 'completata';

export function getTaskInfo(task: MaintenanceTask, warningDays = 30): {
  daysLeft: number;
  status: TaskStatus;
  label: string;
} {
  if (task.frequency === 'una-tantum' && task.lastCompletedDate) {
    return { daysLeft: 999, status: 'completata', label: 'Completata' };
  }
  const daysLeft = daysUntil(task.nextDueDate);
  if (daysLeft < 0) {
    return { daysLeft, status: 'scaduta', label: 'Scaduta' };
  }
  if (daysLeft <= warningDays) {
    return { daysLeft, status: 'scadenza', label: 'In scadenza' };
  }
  return { daysLeft, status: 'programmata', label: 'Programmata' };
}

export const FREQUENCY_LABELS: Record<MaintenanceFrequency, string> = {
  'una-tantum': 'Una tantum',
  mensile: 'Mensile',
  trimestrale: 'Trimestrale',
  semestrale: 'Semestrale',
  annuale: 'Annuale',
  biennale: 'Biennale',
};

export const MAINTENANCE_TYPE_LABELS: Record<MaintenanceType, string> = {
  ordinaria: 'Ordinaria',
  straordinaria: 'Straordinaria',
};

export function isSafeHref(url?: string): boolean {
  if (!url) return false;
  if (url.startsWith('/api/files/') || url.startsWith('/src/assets/')) return true;
  try {
    const u = new URL(url);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

export function exportCollectionToCSV(
  collection: CustomCollection,
  items: InventoryItem[],
  rooms: Room[],
): void {
  const roomMap = new Map(rooms.map((r) => [r.id, r.name]));
  const headers = [
    'Nome',
    'Stanza',
    'Quantità',
    'Valore EUR',
    'Data acquisto',
    ...collection.fields.map((f) => (f.unit ? `${f.label} (${f.unit})` : f.label)),
    'Note',
  ];

  const escapeCell = (val: unknown): string => {
    const s = val === undefined || val === null ? '' : String(val);
    return `"${s.replace(/"/g, '""')}"`;
  };

  const rows = items.map((item) => [
    item.name,
    item.roomId ? roomMap.get(item.roomId) || '' : '',
    item.quantity,
    item.valueEur ?? '',
    item.purchaseDate ?? '',
    ...collection.fields.map((f) => {
      const v = item.fields[f.key];
      if (f.type === 'boolean') return v ? 'Sì' : 'No';
      return v ?? '';
    }),
    item.notes ?? '',
  ]);

  const csv = [headers.map(escapeCell).join(';'), ...rows.map((r) => r.map(escapeCell).join(';'))].join('\n');
  const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `home-deck-${collection.slug}-${todayISO()}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
