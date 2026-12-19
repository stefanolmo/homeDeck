import type { AssetWarranty, CustomCollection, InventoryItem, MaintenanceFrequency, MaintenanceTask, Room } from '../types';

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

export function todayISO(): string {
  return new Date().toISOString().slice(0, 10);
}

export function daysUntil(dateStr: string): number {
  const today = new Date(`${todayISO()}T12:00:00`);
  const target = new Date(`${dateStr.slice(0, 10)}T12:00:00`);
  return Math.round((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
}

export function getWarrantyExpiryDate(asset: AssetWarranty): string {
  const base = new Date(`${asset.purchaseDate}T12:00:00Z`);
  if (Number.isNaN(base.getTime())) return asset.purchaseDate;
  base.setUTCMonth(base.getUTCMonth() + asset.warrantyMonths);
  return base.toISOString().slice(0, 10);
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
